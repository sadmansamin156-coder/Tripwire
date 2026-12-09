// Tripwire – detect/siteCheck.ts
// [Ember, 1 Dec 2026] The site check (Sir's order, 1 Dec 2026): signs that the shop
// itself may not be what it claims, read from the address and the page on this device.
// Nothing is fetched and nothing leaves the browser.
//   - the address: a name borrowed from a well-known brand, a look-alike spelling,
//     look-alike letters from another alphabet, an ending popular with short-lived shops,
//     a page that is not encrypted;
//   - the page: no returns, shipping, privacy, terms or contact page; a free email
//     account as the only contact; discounts of 70 % or more;
//   - a "since 1998" claim, kept so the domain's real age (when the shopper turns that
//     lookup on) can be set beside it.
// Every note states what was seen. None says the site is a scam: Tripwire cannot know.
// Site notes never change the Trust Score, which measures pressure tricks.
import { moneyIn } from './pricing.js';
import { buttonValue, hiddenByMarkup } from '../visibility.js';

/** The public records looked up for a site (registered, first seen), kept for this browsing session. */
export const AGE_PREFIX = 'tripwire_age_';

export type SafetyLevel = 'warning' | 'caution' | 'info' | 'ok';

export interface SafetyNote {
  id: string;
  level: SafetyLevel;
  /** One-line fact, e.g. "Uses the name Nike, but isn't nike.com". */
  title: string;
  /** What it means for the shopper. */
  line: string;
  /** Places on the page the note is about (may be empty). */
  els: Element[];
}

// ── Addresses ────────────────────────────────────────────────────────────────

/** Two-part endings, so "shop.co.uk" counts as one name, not "co.uk". */
const TWO_PART = new Set([
  'co.uk',
  'org.uk',
  'me.uk',
  'ac.uk',
  'gov.uk',
  'ltd.uk',
  'plc.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.nz',
  'org.nz',
  'co.jp',
  'ne.jp',
  'or.jp',
  'com.br',
  'com.mx',
  'com.ar',
  'com.co',
  'com.tr',
  'com.sg',
  'com.my',
  'com.ph',
  'com.hk',
  'com.tw',
  'com.cn',
  'com.vn',
  'com.pk',
  'com.bd',
  'com.ng',
  'com.eg',
  'com.sa',
  'co.in',
  'net.in',
  'org.in',
  'co.za',
  'co.kr',
  'co.id',
  'co.il',
  'co.th',
]);

/** "shop.example.co.uk" → { label: "example", suffix: "co.uk", domain: "example.co.uk" }. */
export function splitHost(host: string): { label: string; suffix: string; domain: string } {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.');
  const two = parts.slice(-2).join('.');
  const n = TWO_PART.has(two) && parts.length > 2 ? 2 : 1;
  const suffix = parts.slice(-n).join('.');
  const label = parts[parts.length - n - 1] ?? '';
  return { label, suffix, domain: label ? `${label}.${suffix}` : suffix };
}

export function isLocalHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.test') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.startsWith('[')
  );
}

/** Endings that cost little and are popular with short-lived shops. Legitimate shops
 *  use them too, so on its own this is only a caution. */
const RISKY_TLD = new Set([
  'xyz',
  'top',
  'shop',
  'icu',
  'cfd',
  'sbs',
  'bond',
  'cyou',
  'buzz',
  'rest',
  'click',
  'monster',
  'quest',
  'lol',
  'cam',
  'gq',
  'ml',
  'tk',
  'cf',
  'ga',
  'work',
  'zip',
  'mov',
  'beauty',
  'hair',
  'skin',
  'makeup',
  'mom',
  'boats',
  'autos',
  'yachts',
  'motorcycles',
]);

/** Brands copied most often by fake shops and phishing pages, with their own sites. */
interface Brand {
  name: string;
  token: string;
  site: string;
  /** Other names the brand owns, e.g. Steam's "steamcommunity". */
  also?: string[];
  /** [Ember, 8 Dec 2026] A streaming service: the streaming check can say "this is its
   *  own address", and notices a page that wears its name elsewhere. */
  stream?: true;
}

const BRANDS: Brand[] = [
  { name: 'Amazon', token: 'amazon', site: 'amazon.com' },
  { name: 'Apple', token: 'apple', site: 'apple.com', also: ['icloud'] },
  { name: 'PayPal', token: 'paypal', site: 'paypal.com' },
  { name: 'Nike', token: 'nike', site: 'nike.com' },
  { name: 'Adidas', token: 'adidas', site: 'adidas.com' },
  { name: 'Walmart', token: 'walmart', site: 'walmart.com' },
  { name: 'Best Buy', token: 'bestbuy', site: 'bestbuy.com' },
  { name: 'eBay', token: 'ebay', site: 'ebay.com' },
  { name: 'Etsy', token: 'etsy', site: 'etsy.com' },
  { name: 'IKEA', token: 'ikea', site: 'ikea.com' },
  { name: 'Zara', token: 'zara', site: 'zara.com' },
  { name: 'Shein', token: 'shein', site: 'shein.com' },
  { name: 'Temu', token: 'temu', site: 'temu.com' },
  { name: 'AliExpress', token: 'aliexpress', site: 'aliexpress.com' },
  { name: 'Netflix', token: 'netflix', site: 'netflix.com', stream: true },
  // [Ember, 8 Dec 2026] The streaming services, for Sir's "real domain or not". Each
  // address was asked directly on 8 Dec 2026 and answered as that service (Crunchyroll's
  // answered with a bot check; funimation.com forwards to it). Tokens are the whole
  // address name, never a common word: "peacock", "pluto", "plex" and "max" belong to
  // many honest sites, so those four are known by their exact address only.
  { name: 'Crunchyroll', token: 'crunchyroll', site: 'crunchyroll.com', stream: true },
  { name: 'Funimation', token: 'funimation', site: 'funimation.com', stream: true },
  { name: 'Disney+', token: 'disneyplus', site: 'disneyplus.com', stream: true },
  { name: 'Prime Video', token: 'primevideo', site: 'primevideo.com', stream: true },
  { name: 'Hulu', token: 'hulu', site: 'hulu.com', stream: true },
  { name: 'HBO Max', token: 'hbomax', site: 'hbomax.com', stream: true },
  { name: 'HIDIVE', token: 'hidive', site: 'hidive.com', stream: true },
  { name: 'Paramount+', token: 'paramountplus', site: 'paramountplus.com', stream: true },
  { name: 'Peacock', token: 'peacocktv', site: 'peacocktv.com', stream: true },
  { name: 'Tubi', token: 'tubitv', site: 'tubitv.com', stream: true },
  { name: 'Pluto TV', token: 'plutotv', site: 'pluto.tv', stream: true },
  { name: 'Plex', token: 'plextv', site: 'plex.tv', stream: true },
  { name: 'YouTube', token: 'youtube', site: 'youtube.com', stream: true },
  { name: 'Twitch', token: 'twitch', site: 'twitch.tv', stream: true },
  { name: 'Vimeo', token: 'vimeo', site: 'vimeo.com', stream: true },
  { name: 'Spotify', token: 'spotify', site: 'spotify.com' },
  { name: 'Microsoft', token: 'microsoft', site: 'microsoft.com' },
  { name: 'Google', token: 'google', site: 'google.com' },
  { name: 'Facebook', token: 'facebook', site: 'facebook.com' },
  { name: 'Instagram', token: 'instagram', site: 'instagram.com' },
  { name: 'Samsung', token: 'samsung', site: 'samsung.com' },
  { name: 'Lenovo', token: 'lenovo', site: 'lenovo.com' },
  { name: 'Costco', token: 'costco', site: 'costco.com' },
  { name: 'Home Depot', token: 'homedepot', site: 'homedepot.com' },
  { name: "Macy's", token: 'macys', site: 'macys.com' },
  { name: 'Nordstrom', token: 'nordstrom', site: 'nordstrom.com' },
  { name: 'Sephora', token: 'sephora', site: 'sephora.com' },
  { name: 'Lululemon', token: 'lululemon', site: 'lululemon.com' },
  { name: 'New Balance', token: 'newbalance', site: 'newbalance.com' },
  { name: 'Puma', token: 'puma', site: 'puma.com' },
  { name: 'Reebok', token: 'reebok', site: 'reebok.com' },
  { name: 'Converse', token: 'converse', site: 'converse.com' },
  { name: 'Crocs', token: 'crocs', site: 'crocs.com' },
  { name: 'Ray-Ban', token: 'rayban', site: 'ray-ban.com', also: ['ray-ban'] },
  { name: 'Oakley', token: 'oakley', site: 'oakley.com' },
  { name: 'Pandora', token: 'pandora', site: 'pandora.net' },
  { name: 'Rolex', token: 'rolex', site: 'rolex.com' },
  { name: 'Gucci', token: 'gucci', site: 'gucci.com' },
  { name: 'Prada', token: 'prada', site: 'prada.com' },
  { name: 'Louis Vuitton', token: 'louisvuitton', site: 'louisvuitton.com' },
  { name: 'Chanel', token: 'chanel', site: 'chanel.com' },
  { name: 'Dior', token: 'dior', site: 'dior.com' },
  { name: 'Uniqlo', token: 'uniqlo', site: 'uniqlo.com' },
  { name: 'ASOS', token: 'asos', site: 'asos.com' },
  { name: 'Argos', token: 'argos', site: 'argos.co.uk' },
  { name: 'Tesco', token: 'tesco', site: 'tesco.com' },
  { name: 'John Lewis', token: 'johnlewis', site: 'johnlewis.com' },
  { name: 'Currys', token: 'currys', site: 'currys.co.uk' },
  { name: 'FedEx', token: 'fedex', site: 'fedex.com' },
  { name: 'DHL', token: 'dhl', site: 'dhl.com' },
  { name: 'USPS', token: 'usps', site: 'usps.com' },
  { name: 'Royal Mail', token: 'royalmail', site: 'royalmail.com' },
  { name: 'Chase', token: 'chase', site: 'chase.com' },
  { name: 'Wells Fargo', token: 'wellsfargo', site: 'wellsfargo.com' },
  { name: 'Bank of America', token: 'bankofamerica', site: 'bankofamerica.com' },
  { name: 'HSBC', token: 'hsbc', site: 'hsbc.com' },
  { name: 'Barclays', token: 'barclays', site: 'barclays.co.uk' },
  { name: 'Coinbase', token: 'coinbase', site: 'coinbase.com' },
  { name: 'Binance', token: 'binance', site: 'binance.com' },
  {
    name: 'Steam',
    token: 'steam',
    site: 'steampowered.com',
    also: ['steampowered', 'steamcommunity'],
  },
  { name: 'PlayStation', token: 'playstation', site: 'playstation.com' },
  { name: 'Xbox', token: 'xbox', site: 'xbox.com' },
  { name: 'Nintendo', token: 'nintendo', site: 'nintendo.com' },
  { name: 'Booking.com', token: 'booking', site: 'booking.com' },
  { name: 'Airbnb', token: 'airbnb', site: 'airbnb.com' },
  { name: 'Ticketmaster', token: 'ticketmaster', site: 'ticketmaster.com' },
  { name: 'Dyson', token: 'dyson', site: 'dyson.com' },
  { name: 'LEGO', token: 'lego', site: 'lego.com' },
  { name: 'Yeti', token: 'yeti', site: 'yeti.com' },
  { name: 'Hoka', token: 'hoka', site: 'hoka.com' },
  { name: 'Skechers', token: 'skechers', site: 'skechers.com' },
  { name: 'The North Face', token: 'thenorthface', site: 'thenorthface.com' },
  // [Ember, 8 Dec 2026] Sir: "add more and also for e-commerce". Each address below was
  // asked directly on 8 Dec 2026 and answered from its own site (some with a bot check).
  // Left out because they did not: crackle.com (no answer), thebay.com (forwards to
  // Canadian Tire), fitbit.com (forwards to Google's store). A name that is also a common
  // word or a place ("target", "gap", "visa", "patagonia", "dell", "next") is known by
  // its exact address only, so an honest site with that word in its name is left alone.
  // Streaming services:
  { name: 'Max', token: 'maxcom', site: 'max.com', stream: true },
  { name: 'Dailymotion', token: 'dailymotion', site: 'dailymotion.com', stream: true },
  { name: 'Roku', token: 'roku', site: 'roku.com', stream: true },
  { name: 'Kanopy', token: 'kanopy', site: 'kanopy.com', stream: true },
  { name: 'Hoopla', token: 'hoopladigital', site: 'hoopladigital.com', stream: true },
  { name: 'MUBI', token: 'mubi', site: 'mubi.com', stream: true },
  {
    name: 'The Criterion Channel',
    token: 'criterionchannel',
    site: 'criterionchannel.com',
    stream: true,
  },
  { name: 'BritBox', token: 'britbox', site: 'britbox.com', stream: true },
  { name: 'Acorn TV', token: 'acorntv', site: 'acorn.tv', stream: true },
  { name: 'discovery+', token: 'discoveryplus', site: 'discoveryplus.com', stream: true },
  { name: 'ESPN', token: 'espn', site: 'espn.com', stream: true },
  { name: 'DAZN', token: 'dazn', site: 'dazn.com', stream: true },
  { name: 'Fubo', token: 'fubotv', site: 'fubo.tv', stream: true },
  { name: 'Sling TV', token: 'slingcom', site: 'sling.com', stream: true },
  { name: 'Philo', token: 'philocom', site: 'philo.com', stream: true },
  { name: 'BBC', token: 'bbccouk', site: 'bbc.co.uk', stream: true },
  { name: 'ITV', token: 'itvcom', site: 'itv.com', stream: true },
  { name: 'Channel 4', token: 'channel4', site: 'channel4.com', stream: true },
  { name: 'CBC', token: 'cbcca', site: 'cbc.ca', stream: true },
  { name: 'Crave', token: 'craveca', site: 'crave.ca', stream: true },
  { name: 'Viki', token: 'vikicom', site: 'viki.com', stream: true },
  { name: 'Bilibili', token: 'bilibili', site: 'bilibili.com', stream: true },
  { name: 'iQIYI', token: 'iqiyi', site: 'iq.com', stream: true },
  { name: 'Shudder', token: 'shuddercom', site: 'shudder.com', stream: true },
  { name: 'AMC+', token: 'amcplus', site: 'amcplus.com', stream: true },
  { name: 'Starz', token: 'starz', site: 'starz.com', stream: true },
  { name: 'MGM+', token: 'mgmplus', site: 'mgmplus.com', stream: true },
  { name: 'Curiosity Stream', token: 'curiositystream', site: 'curiositystream.com', stream: true },
  { name: 'Internet Archive', token: 'archiveorg', site: 'archive.org', stream: true },
  { name: 'Kick', token: 'kickcom', site: 'kick.com', stream: true },
  { name: 'Rumble', token: 'rumblecom', site: 'rumble.com', stream: true },
  { name: 'Hotstar', token: 'hotstar', site: 'hotstar.com', stream: true },
  { name: 'ZEE5', token: 'zee5', site: 'zee5.com', stream: true },
  { name: 'Sony LIV', token: 'sonyliv', site: 'sonyliv.com', stream: true },
  { name: 'RetroCrush', token: 'retrocrush', site: 'retrocrush.tv', stream: true },
  { name: 'WeTV', token: 'wetvvip', site: 'wetv.vip', stream: true },
  { name: 'Viu', token: 'viucom', site: 'viu.com', stream: true },
  // Shops, makers, payment and delivery names:
  { name: 'Target', token: 'targetcom', site: 'target.com' },
  { name: 'Wayfair', token: 'wayfair', site: 'wayfair.com' },
  { name: "Lowe's", token: 'lowescom', site: 'lowes.com' },
  { name: "Kohl's", token: 'kohls', site: 'kohls.com' },
  { name: 'Chewy', token: 'chewycom', site: 'chewy.com' },
  { name: 'Newegg', token: 'newegg', site: 'newegg.com' },
  { name: 'B&H', token: 'bhphotovideo', site: 'bhphotovideo.com' },
  { name: 'Shopify', token: 'shopify', site: 'shopify.com' },
  { name: 'Wish', token: 'wishcom', site: 'wish.com' },
  { name: 'Zalando', token: 'zalando', site: 'zalando.com' },
  { name: 'H&M', token: 'hmcom', site: 'hm.com' },
  { name: 'Gap', token: 'gapcom', site: 'gap.com' },
  { name: 'Old Navy', token: 'oldnavy', site: 'oldnavy.com' },
  { name: "Levi's", token: 'levicom', site: 'levi.com' },
  { name: 'Under Armour', token: 'underarmour', site: 'underarmour.com' },
  { name: 'Vans', token: 'vanscom', site: 'vans.com' },
  { name: 'Patagonia', token: 'patagoniacom', site: 'patagonia.com' },
  { name: 'Columbia', token: 'columbiacom', site: 'columbia.com' },
  { name: 'Timberland', token: 'timberland', site: 'timberland.com' },
  { name: 'Dr. Martens', token: 'drmartens', site: 'drmartens.com' },
  { name: 'Birkenstock', token: 'birkenstock', site: 'birkenstock.com' },
  { name: 'UGG', token: 'uggcom', site: 'ugg.com' },
  { name: 'Coach', token: 'coachcom', site: 'coach.com' },
  { name: 'Michael Kors', token: 'michaelkors', site: 'michaelkors.com' },
  { name: 'Tiffany & Co.', token: 'tiffanycom', site: 'tiffany.com' },
  { name: 'Cartier', token: 'cartier', site: 'cartier.com' },
  { name: 'Hermès', token: 'hermescom', site: 'hermes.com' },
  { name: 'Burberry', token: 'burberry', site: 'burberry.com' },
  { name: 'Balenciaga', token: 'balenciaga', site: 'balenciaga.com' },
  { name: 'Versace', token: 'versace', site: 'versace.com' },
  { name: 'Ralph Lauren', token: 'ralphlauren', site: 'ralphlauren.com' },
  { name: 'Calvin Klein', token: 'calvinklein', site: 'calvinklein.com' },
  { name: "Victoria's Secret", token: 'victoriassecret', site: 'victoriassecret.com' },
  { name: 'Bath & Body Works', token: 'bathandbodyworks', site: 'bathandbodyworks.com' },
  { name: 'Ulta', token: 'ulta', site: 'ulta.com' },
  { name: 'Walgreens', token: 'walgreens', site: 'walgreens.com' },
  { name: 'CVS', token: 'cvscom', site: 'cvs.com' },
  { name: 'Kroger', token: 'kroger', site: 'kroger.com' },
  { name: 'Staples', token: 'staplescom', site: 'staples.com' },
  { name: 'Office Depot', token: 'officedepot', site: 'officedepot.com' },
  { name: 'Dell', token: 'dellcom', site: 'dell.com' },
  { name: 'HP', token: 'hpcom', site: 'hp.com' },
  { name: 'ASUS', token: 'asus', site: 'asus.com' },
  { name: 'Acer', token: 'acercom', site: 'acer.com' },
  { name: 'Sony', token: 'sony', site: 'sony.com' },
  { name: 'LG', token: 'lgcom', site: 'lg.com' },
  { name: 'Canon', token: 'canoncom', site: 'canon.com' },
  { name: 'GoPro', token: 'gopro', site: 'gopro.com' },
  { name: 'Bose', token: 'bosecom', site: 'bose.com' },
  { name: 'Garmin', token: 'garmin', site: 'garmin.com' },
  { name: 'Logitech', token: 'logitech', site: 'logitech.com' },
  { name: 'Razer', token: 'razer', site: 'razer.com' },
  { name: 'Canadian Tire', token: 'canadiantire', site: 'canadiantire.ca' },
  { name: 'Shoppers Drug Mart', token: 'shoppersdrugmart', site: 'shoppersdrugmart.ca' },
  { name: 'Loblaws', token: 'loblaws', site: 'loblaws.ca' },
  { name: 'Roots', token: 'rootscom', site: 'roots.com' },
  { name: 'Aritzia', token: 'aritzia', site: 'aritzia.com' },
  { name: 'Indigo', token: 'indigoca', site: 'indigo.ca' },
  { name: 'Simons', token: 'simonsca', site: 'simons.ca' },
  { name: 'Sport Chek', token: 'sportchek', site: 'sportchek.ca' },
  { name: 'Mercado Libre', token: 'mercadolibre', site: 'mercadolibre.com' },
  { name: 'Flipkart', token: 'flipkart', site: 'flipkart.com' },
  { name: 'Rakuten', token: 'rakuten', site: 'rakuten.com' },
  { name: 'Alibaba', token: 'alibaba', site: 'alibaba.com' },
  { name: 'Otto', token: 'ottode', site: 'otto.de' },
  { name: 'MediaMarkt', token: 'mediamarkt', site: 'mediamarkt.de' },
  { name: 'Boots', token: 'bootscom', site: 'boots.com' },
  { name: 'Marks & Spencer', token: 'marksandspencer', site: 'marksandspencer.com' },
  { name: 'Next', token: 'nextcouk', site: 'next.co.uk' },
  { name: 'Decathlon', token: 'decathloncom', site: 'decathlon.com' },
  { name: 'Carrefour', token: 'carrefourcom', site: 'carrefour.com' },
  { name: 'StockX', token: 'stockx', site: 'stockx.com' },
  { name: 'GOAT', token: 'goatcom', site: 'goat.com' },
  { name: 'Farfetch', token: 'farfetch', site: 'farfetch.com' },
  { name: 'Net-a-Porter', token: 'netaporter', site: 'net-a-porter.com' },
  { name: 'Fashion Nova', token: 'fashionnova', site: 'fashionnova.com' },
  { name: 'Gymshark', token: 'gymshark', site: 'gymshark.com' },
  { name: 'Allbirds', token: 'allbirds', site: 'allbirds.com' },
  { name: 'Warby Parker', token: 'warbyparker', site: 'warbyparker.com' },
  { name: 'Glossier', token: 'glossier', site: 'glossier.com' },
  { name: 'Klarna', token: 'klarna', site: 'klarna.com' },
  { name: 'Afterpay', token: 'afterpay', site: 'afterpay.com' },
  { name: 'Stripe', token: 'stripecom', site: 'stripe.com' },
  { name: 'Visa', token: 'visacom', site: 'visa.com' },
  { name: 'Mastercard', token: 'mastercard', site: 'mastercard.com' },
  { name: 'American Express', token: 'americanexpress', site: 'americanexpress.com' },
  { name: 'UPS', token: 'upscom', site: 'ups.com' },
  { name: 'Canada Post', token: 'canadapost', site: 'canadapost-postescanada.ca' },
  { name: 'Purolator', token: 'purolator', site: 'purolator.com' },
];

/** Country and generic endings a brand plausibly owns: amazon.de is Amazon. */
const OWN_ENDINGS = new Set([
  'com',
  'net',
  'org',
  'co',
  'us',
  'ca',
  'uk',
  'co.uk',
  'ie',
  'de',
  'fr',
  'it',
  'es',
  'nl',
  'be',
  'ch',
  'at',
  'se',
  'no',
  'dk',
  'fi',
  'pl',
  'pt',
  'cz',
  'gr',
  'tr',
  'com.tr',
  'ae',
  'sa',
  'com.sa',
  'eg',
  'com.eg',
  'in',
  'co.in',
  'cn',
  'com.cn',
  'jp',
  'co.jp',
  'kr',
  'co.kr',
  'sg',
  'com.sg',
  'my',
  'com.my',
  'ph',
  'com.ph',
  'au',
  'com.au',
  'nz',
  'co.nz',
  'br',
  'com.br',
  'mx',
  'com.mx',
  'ar',
  'com.ar',
  'co.za',
  'hk',
  'com.hk',
  'tw',
  'com.tw',
]);

/** Look-alike characters folded to the letter they imitate: "amaz0n" → "amazon". */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'l')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/\$/g, 's');
}

/** Letters that differ by one edit (swap, add, drop or change one character). */
export function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff: number[] = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
    if (diff.length === 1) return true;
    // Two neighbours swapped: "amzaon".
    const [i, j] = diff;
    return diff.length === 2 && i !== undefined && j === i + 1 && a[i] === b[j] && a[j] === b[i];
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < long.length; i++) {
    if (long.slice(0, i) + long.slice(i + 1) === short) return true;
  }
  return false;
}

/** Words fake shops add to a borrowed brand name: "nike-outlet", "rayban-sale". */
const SHOP_WORDS =
  /^(outlet|outlets|sale|sales|deal|deals|store|stores|shop|shops|official|discount|discounts|online|factory|clearance|club|mall|market|us|usa|uk|au|ca|eu|direct|warehouse|offer|offers|promo|cheap|best|global|world|support|help|secure|login|verify|account|pay|billing|refund|delivery|track|tracking|parcel)$/;

function ownedBy(brand: Brand, label: string, suffix: string): boolean {
  const names = [brand.token, ...(brand.also ?? [])];
  if (`${label}.${suffix}` === brand.site) return true;
  return names.includes(label) && OWN_ENDINGS.has(suffix);
}

interface HostMatch {
  brand: Brand;
  how: 'name' | 'lookalike' | 'subdomain';
}

/** [Ember, 8 Dec 2026] The brand whose own address this is, if it is one Tripwire knows. */
export function ownSite(host: string): Brand | null {
  const { label, suffix } = splitHost(host.toLowerCase().replace(/^www\./, ''));
  return BRANDS.find((b) => ownedBy(b, label, suffix)) ?? null;
}

/** Words a page puts after a service's name when it wants to be taken for it. */
const CLAIM_TAIL =
  /^(?:\s*[-|:–—]\s*|\s+)(?:official|watch|free|online|tv|hd|movies?|anime|site|stream(?:ing)?|sign in|log ?in)\b/i;

/** [Ember, 8 Dec 2026] Sir's order: "real domain or not". On a streaming page, one of
 *  three facts about the address: it is a known service's own; the page calls itself a
 *  known service and the address is not that service's; or Tripwire does not know it.
 *  The page claims a name only in its title, its first heading or its logo: a review
 *  that mentions Netflix does not. */
export function streamAddress(doc: Document, host: string): SafetyNote | null {
  const h = host.toLowerCase().replace(/^www\./, '');
  const own = ownSite(h);
  if (own?.stream)
    return {
      id: 'site-real',
      level: 'ok',
      title: `This is ${own.name}'s own address`,
      line: `${own.site} belongs to ${own.name}.`,
      els: [],
    };
  const logo = doc.querySelector(
    'header img[alt], [class*="logo" i] img[alt], img[class*="logo" i][alt]',
  );
  const places: [string, Element | null][] = [
    [doc.title, null],
    [doc.querySelector('h1')?.textContent ?? '', doc.querySelector('h1')],
    [logo?.getAttribute('alt') ?? '', logo],
  ];
  for (const brand of BRANDS.filter((b) => b.stream && b !== own)) {
    for (const [words, el] of places) {
      const said = words.replace(/\s+/g, ' ').trim();
      if (!said.toLowerCase().startsWith(brand.name.toLowerCase())) continue;
      const rest = said.slice(brand.name.length);
      if (rest !== '' && !CLAIM_TAIL.test(rest)) continue;
      return {
        id: 'site-brand-claim',
        level: 'warning',
        title: `Says it is ${brand.name}, but this is not ${brand.site}`,
        line: `Do not sign in or pay here. The real address is ${brand.site}.`,
        els: el ? [el] : [],
      };
    }
  }
  // An address that borrows a name already carries its own warning; a page on this
  // computer has no address to know.
  if (own || isLocalHost(h) || borrowedBrand(h)) return null;
  return {
    id: 'site-unknown',
    level: 'info',
    title: 'Tripwire does not know this service',
    line: `It is not one of the ${String(BRANDS.filter((b) => b.stream).length)} services Tripwire can recognise by address. That alone says nothing against it.`,
    els: [],
  };
}

/** The brand this address borrows or imitates, if any. */
export function borrowedBrand(host: string): HostMatch | null {
  const h = host.toLowerCase().replace(/^www\./, '');
  const { label, suffix, domain } = splitHost(h);
  if (!label) return null;
  const sub = h.slice(0, Math.max(0, h.length - domain.length - 1));
  for (const brand of BRANDS) {
    if (ownedBy(brand, label, suffix)) return null; // the brand's own site
  }
  for (const brand of BRANDS) {
    // A brand's own address worn as a subdomain: "paypal.com.secure-check.top".
    if (
      sub &&
      (sub === brand.site || sub.endsWith(`.${brand.site}`) || sub.includes(`${brand.site}.`))
    )
      return { brand, how: 'subdomain' };
  }
  const segments = label.split(/[-_.]/).filter(Boolean);
  const subSegments = sub.split(/[-_.]/).filter(Boolean);
  for (const brand of BRANDS) {
    const t = brand.token;
    for (const seg of segments) {
      // The name itself, alone or with a shop word: "nike-deals", "nikeoutlet".
      if (seg === t && t.length >= 4) return { brand, how: 'name' };
      if (t.length >= 4 && seg.startsWith(t) && SHOP_WORDS.test(seg.slice(t.length)))
        return { brand, how: 'name' };
      if (t.length >= 4 && seg.endsWith(t) && SHOP_WORDS.test(seg.slice(0, -t.length)))
        return { brand, how: 'name' };
      // Look-alike spelling: "amaz0n", "paypa1", "rnacys", "amzaon".
      const f = fold(seg);
      if (f !== seg && f === t) return { brand, how: 'lookalike' };
      if (t.length >= 6 && oneEditApart(f, t)) return { brand, how: 'lookalike' };
    }
    // A brand in the subdomain on someone else's site: "apple.support-id.xyz".
    if (t.length >= 5 && subSegments.includes(t) && SHOP_WORDS.test(segments.join('')))
      return { brand, how: 'subdomain' };
  }
  return null;
}

// ── Punycode (RFC 3492), to show the letters a look-alike address really uses ──

function decodeLabel(input: string): string | null {
  const base = 36;
  const tMin = 1;
  const tMax = 26;
  const skew = 38;
  const damp = 700;
  const out: number[] = [];
  const dash = input.lastIndexOf('-');
  for (let j = 0; j < Math.max(0, dash); j++) out.push(input.charCodeAt(j));
  let n = 128;
  let i = 0;
  let bias = 72;
  const adapt = (delta: number, points: number, first: boolean): number => {
    let d = first ? Math.floor(delta / damp) : delta >> 1;
    d += Math.floor(d / points);
    let k = 0;
    while (d > ((base - tMin) * tMax) >> 1) {
      d = Math.floor(d / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * d) / (d + skew));
  };
  for (let idx = dash > 0 ? dash + 1 : 0; idx < input.length;) {
    const oldi = i;
    let w = 1;
    for (let k = base; ; k += base) {
      if (idx >= input.length) return null;
      const c = input.charCodeAt(idx++);
      const digit = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
      if (digit >= base) return null;
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    bias = adapt(i - oldi, out.length + 1, oldi === 0);
    n += Math.floor(i / (out.length + 1));
    i %= out.length + 1;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

/** "xn--pple-43d.com" → "аpple.com" (with a Cyrillic а); null when nothing is encoded. */
export function decodePunycode(host: string): string | null {
  if (!host.split('.').some((l) => l.startsWith('xn--'))) return null;
  const labels = host.split('.').map((l) => (l.startsWith('xn--') ? decodeLabel(l.slice(4)) : l));
  return labels.every((l): l is string => l !== null) ? labels.join('.') : null;
}

/** The brand an address names or imitates once its letters are read as Latin. */
function imitated(latinHost: string): Brand | null {
  const { label, suffix } = splitHost(latinHost.replace(/^www\./, ''));
  return BRANDS.find((b) => ownedBy(b, label, suffix)) ?? borrowedBrand(latinHost)?.brand ?? null;
}

/** The address alone: brand look-alikes, foreign letters, a risky ending, no encryption. */
export function checkAddress(host: string, protocol: string): SafetyNote[] {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (!h || isLocalHost(h)) return [];
  const notes: SafetyNote[] = [];
  const shown = decodePunycode(h);
  // Look-alike letters from another alphabet: compare what it shows with ASCII folded.
  if (shown) {
    const asLatin = imitated(confusablesToLatin(shown));
    notes.push({
      id: 'site-punycode',
      level: 'warning',
      title: asLatin
        ? `Imitates ${asLatin.site} with letters from another alphabet`
        : 'The address uses letters from another alphabet',
      line: `It shows as ${shown}, but the letters are not the ones they look like. Look-alike addresses are a common phishing trick.`,
      els: [],
    });
  }
  const match = borrowedBrand(h);
  if (match && !shown) {
    const { brand, how } = match;
    notes.push({
      id: 'site-brand',
      level: 'warning',
      title:
        how === 'lookalike'
          ? `Looks like ${brand.site}, but is ${splitHost(h).domain}`
          : `Uses the name ${brand.name}, but isn't ${brand.site}`,
      line:
        how === 'subdomain'
          ? `The site is ${splitHost(h).domain}; "${brand.site}" is only part of its address. ${brand.name}'s own site is ${brand.site}.`
          : `${brand.name}'s own site is ${brand.site}. Shops that borrow a brand's name are often not run by it.`,
      els: [],
    });
  }
  const { suffix } = splitHost(h);
  const ending = suffix.split('.').pop() ?? '';
  if (RISKY_TLD.has(ending)) {
    notes.push({
      id: 'site-tld',
      level: 'caution',
      title: `The address ends in .${ending}`,
      line: `Endings like .${ending} cost little and are popular with short-lived shops. Many honest shops use them too, so it is a reason to look closer, not proof.`,
      els: [],
    });
  }
  if (protocol === 'http:') {
    notes.push({
      id: 'site-http',
      level: 'caution',
      title: "This page isn't encrypted",
      line: 'Anything typed here travels in the clear. Never enter card or account details on a page whose address starts with http:.',
      els: [],
    });
  }
  return notes;
}

/** The commonest Cyrillic and Greek look-alikes, mapped to the Latin letter they copy. */
function confusablesToLatin(s: string): string {
  const map: Record<string, string> = {
    а: 'a',
    е: 'e',
    о: 'o',
    р: 'p',
    с: 'c',
    у: 'y',
    х: 'x',
    і: 'i',
    ј: 'j',
    ԁ: 'd',
    ɡ: 'g',
    ո: 'n',
    ս: 'u',
    ν: 'v',
    ο: 'o',
    α: 'a',
    ε: 'e',
    κ: 'k',
    ρ: 'p',
    τ: 't',
    ι: 'i',
    ѕ: 's',
    ӏ: 'l',
    һ: 'h',
    ԝ: 'w',
    ք: 'q',
  };
  return Array.from(s, (ch) => map[ch] ?? ch).join('');
}

// ── The page ─────────────────────────────────────────────────────────────────

const SHOP_BUTTON =
  /\b(add to (cart|bag|basket)|buy (it )?now|checkout|check out|place (your )?order|add to trolley)\b/i;

/** The page sells something: a buy button, or a checkout or cart address. */
export function looksLikeShop(doc: Document, href: string): boolean {
  if (/\b(cart|basket|bag|checkout|product|shop|store)\b/i.test(href)) return true;
  for (const el of Array.from(
    doc.querySelectorAll('button, a, input[type=submit], [role=button]'),
  )) {
    const text = buttonValue(el) || el.textContent;
    // [Ember, 6 Dec 2026] Field test: a YouTube description link, "Check out APTHCRY
    // Socks! Use code…", made YouTube a shop with no returns page. A buy button is short.
    if (text.trim().length <= 40 && SHOP_BUTTON.test(text)) return true;
  }
  return false;
}

const TRUST_PAGES: { key: string; name: string; re: RegExp }[] = [
  { key: 'returns', name: 'returns', re: /\b(returns?|refunds?|exchanges?)\b/i },
  { key: 'shipping', name: 'shipping', re: /\b(shipping|delivery|dispatch)\b/i },
  { key: 'privacy', name: 'privacy', re: /\bprivacy\b/i },
  { key: 'terms', name: 'terms', re: /\b(terms|conditions|t&cs?|legal)\b/i },
  {
    key: 'contact',
    name: 'contact',
    re: /\b(contact|customer (service|care)|support|help|about us)\b/i,
  },
];

/** Which of the usual shop pages the page links to (returns, shipping, privacy, …). */
export function trustPages(doc: Document): Set<string> {
  const found = new Set<string>();
  // [Ember, 6 Dec 2026] Field test: with a pop-up open, Everlane and Aldi mark the whole
  // page aria-hidden, footer included, and both were told "Do not enter card details
  // here". The question is whether the shop has these pages, not whether they show now.
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href') ?? '';
    const text = `${a.textContent} ${href.replace(/[-_/]/g, ' ')}`;
    for (const p of TRUST_PAGES) if (p.re.test(text)) found.add(p.key);
    if (/^mailto:|^tel:/i.test(href)) found.add('contact');
  }
  return found;
}

const FREE_MAIL = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'ymail.com',
  'hotmail.com',
  'hotmail.co.uk',
  'outlook.com',
  'live.com',
  'msn.com',
  'aol.com',
  'icloud.com',
  'me.com',
  'mail.com',
  'gmx.com',
  'gmx.net',
  'proton.me',
  'protonmail.com',
  'yandex.com',
  'yandex.ru',
  'qq.com',
  '163.com',
  '126.com',
  'zoho.com',
  'tutanota.com',
]);

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

/** Contact addresses the page shows (links and visible text; never what is typed into
 *  a form, since text nodes hold none of that). */
export function contactEmails(doc: Document): { email: string; el: Element }[] {
  const out: { email: string; el: Element }[] = [];
  const seen = new Set<string>();
  const add = (email: string, el: Element): void => {
    const e = email.toLowerCase();
    if (seen.has(e)) return;
    seen.add(e);
    out.push({ email: e, el });
  };
  for (const a of Array.from(doc.querySelectorAll('a[href^="mailto:" i]'))) {
    const addr = (a.getAttribute('href') ?? '').slice(7).split('?')[0] ?? '';
    if (addr.includes('@')) add(decodeURIComponent(addr), a);
  }
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.closest('script, style, noscript, template, textarea')) continue;
    for (const m of (n.textContent ?? '').match(EMAIL_RE) ?? []) add(m, parent);
  }
  return out;
}

/** "Since 1998", "established in 2005", "over 20 years in business" → the year claimed. */
export function claimedSince(text: string, nowYear: number): number | null {
  const year =
    /\b(?:since|established(?: in)?|est\.?|founded(?: in)?|trading since|serving (?:you |customers )?since)\s+(19[0-9]{2}|20[0-9]{2})\b/i.exec(
      text,
    );
  if (year?.[1]) {
    const y = Number(year[1]);
    return y <= nowYear ? y : null;
  }
  const span =
    /\b(?:over |more than )?(\d{1,3})\+?\s+years?\s+(?:in business|of experience|of trading|serving|trusted|in the business)\b/i.exec(
      text,
    );
  if (span?.[1]) {
    const n = Number(span[1]);
    return n > 0 && n < 200 ? nowYear - n : null;
  }
  return null;
}

/** Struck-out "was" prices beside a price at least 70 % lower. */
export function deepDiscounts(doc: Document): { el: Element; was: number; now: number }[] {
  const out: { el: Element; was: number; now: number }[] = [];
  const olds = doc.querySelectorAll(
    's, del, strike, [class*="was" i], [class*="compare" i], [class*="original" i], [class*="strike" i], [class*="old-price" i], [class*="list-price" i]',
  );
  const seen = new Set<Element>();
  for (const old of Array.from(olds)) {
    if (hiddenByMarkup(old)) continue;
    const wasMoney = moneyIn(old.textContent);
    const was = wasMoney.length === 1 ? wasMoney[0]?.value : undefined;
    if (!was || was <= 0) continue;
    // The price beside it: in the same small block, not struck out.
    const box = old.parentElement?.parentElement ?? old.parentElement;
    if (!box || seen.has(box) || box.textContent.length > 300) continue;
    let now: number | null = null;
    for (const el of Array.from(box.querySelectorAll('*'))) {
      if (el === old || old.contains(el) || el.contains(old) || el.closest('s, del, strike'))
        continue;
      const own = Array.from(el.childNodes)
        .filter((c) => c.nodeType === 3)
        .map((c) => c.textContent)
        .join(' ');
      if (/\b(save|off|you save)\b/i.test(own)) continue;
      for (const m of moneyIn(own))
        if (m.value < was && (now === null || m.value < now)) now = m.value;
    }
    if (now === null || now <= 0) continue;
    if (now / was <= 0.3) {
      seen.add(box);
      out.push({ el: box, was, now });
    }
  }
  return out;
}

export interface PageFacts {
  notes: SafetyNote[];
  /** The year the page says the business started, for the domain-age check. */
  since: number | null;
}

/** What the page itself says: missing shop pages, free email, deep discounts. */
export function checkPage(doc: Document, host: string, href: string, nowYear: number): PageFacts {
  const notes: SafetyNote[] = [];
  const shop = looksLikeShop(doc, href);
  const local = isLocalHost(host.replace(/^www\./, ''));
  const since = claimedSince(doc.body.textContent.slice(0, 200_000), nowYear);
  if (!shop) return { notes, since };

  const pages = trustPages(doc);
  const missing = TRUST_PAGES.filter((p) => !pages.has(p.key)).map((p) => p.name);
  if (missing.length >= 2) {
    notes.push({
      id: 'site-pages',
      level: missing.length >= 4 ? 'warning' : 'caution',
      title: `No ${listWords(missing)} page`,
      line: 'Real shops link to how returns, shipping and contact work, usually at the foot of the page. Tripwire found no such links here.',
      els: [],
    });
  }

  const emails = contactEmails(doc);
  if (emails.length > 0 && !local) {
    const own = splitHost(host).domain;
    const onSite = emails.some((e) => {
      const d = e.email.split('@')[1] ?? '';
      return d === own || d.endsWith(`.${own}`) || splitHost(d).label === splitHost(own).label;
    });
    const free = emails.filter((e) => FREE_MAIL.has(e.email.split('@')[1] ?? ''));
    if (!onSite && free.length === emails.length) {
      const domain = free[0]?.email.split('@')[1] ?? '';
      notes.push({
        id: 'site-email',
        level: 'caution',
        title: `The only contact address is a ${mailName(domain)} account`,
        line: `A business usually writes from its own address (like help@${own}). A free account is easy to abandon.`,
        els: free.map((e) => e.el),
      });
    }
  }

  const deep = deepDiscounts(doc);
  if (deep.length > 0) {
    const top = deep.reduce((a, b) => (b.now / b.was < a.now / a.was ? b : a));
    const off = Math.round((1 - top.now / top.was) * 100);
    notes.push({
      id: 'site-discount',
      level: 'caution',
      title:
        deep.length > 1
          ? `${String(deep.length)} prices cut by 70 % or more`
          : `A price cut by ${String(off)} %`,
      line: 'Discounts this deep on branded goods are a common sign of counterfeit or never-shipped orders. Compare the price elsewhere first.',
      els: deep.map((d) => d.el),
    });
  }
  return { notes, since };
}

function mailName(domain: string): string {
  if (/gmail|googlemail/.test(domain)) return 'Gmail';
  if (/yahoo|ymail/.test(domain)) return 'Yahoo';
  if (/hotmail|outlook|live|msn/.test(domain)) return 'Outlook';
  if (/icloud|me\.com/.test(domain)) return 'iCloud';
  if (domain.includes('proton')) return 'Proton';
  return `free ${domain}`;
}

function listWords(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1] ?? ''}`;
}

// ── Domain age (only when the shopper turns the lookup on) ───────────────────

const DAY = 86_400_000;

/** [Ember, 6 Dec 2026] The note from the public records: the address registered on
 *  `created`, the site first saved by the Internet Archive on `firstSeen` (ms, each null
 *  when its source does not say), beside any "since" claim on the page. Null when
 *  neither date is known. */
export function ageNote(
  created: number | null,
  now: number,
  since: number | null,
  firstSeen: number | null,
): SafetyNote | null {
  const earliest = Math.min(created ?? Infinity, firstSeen ?? Infinity);
  if (earliest === Infinity) return null;
  const long = (t: number): string =>
    new Date(t).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  const seen =
    firstSeen === null
      ? ''
      : ` First seen on the web ${new Date(firstSeen).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}.`;
  const registered = created === null ? '' : `It was registered on ${long(created)}.`;
  const note = (level: SafetyNote['level'], title: string, tail = ''): SafetyNote => ({
    id: 'site-age',
    level,
    title,
    line: `${registered}${seen}${tail}`.trim(),
    els: [],
  });
  const year = new Date(earliest).getUTCFullYear();
  const daysSince = (t: number): number => Math.max(0, Math.floor((now - t) / DAY));
  // An old firm on a young address is the fake shop's story. An old firm on an old
  // address (the web is younger than most "since" years) is ordinary, and is not flagged.
  if (since !== null && since < year - 2 && daysSince(earliest) < 3 * 365)
    return note(
      'warning',
      `Says 'since ${String(since)}', but the address dates from ${String(year)}`,
      ' A business can move address, but a story older than its site is worth checking.',
    );
  // The archive alone cannot show that a site is new: it may simply have come late.
  if (created === null)
    return note(
      daysSince(earliest) < 365 ? 'info' : 'ok',
      `First seen on the web in ${String(year)}`,
    );
  // The address's own age is the registry's: a lapsed name bought again is new again.
  const days = daysSince(created);
  if (days < 90)
    return note(
      'warning',
      `This address is ${days < 2 ? 'a day' : `${String(days)} days`} old`,
      ' Most fake shops are only weeks old when they take their first orders.',
    );
  if (days < 365)
    return note('caution', `This address is ${String(Math.floor(days / 30))} months old`);
  const years = Math.floor(days / 365);
  return note('ok', `Registered ${years === 1 ? 'a year' : `${String(years)} years`} ago`);
}

/** Warnings first, then cautions, information and reassurance. */
export function sortNotes(notes: SafetyNote[]): SafetyNote[] {
  const rank: Record<SafetyLevel, number> = { warning: 0, caution: 1, info: 2, ok: 3 };
  return [...notes].sort((a, b) => rank[a.level] - rank[b.level]);
}
