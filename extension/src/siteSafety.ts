// Tripwire – siteSafety.ts
// [Ember, 1 Dec 2026] The site and payment check, put together for the content script:
// the address, the page, the payment, the product's price history and (only when the
// shopper turns it on) the domain's age, as one list of notes, warnings first. Plus the
// links that let the shopper look the site up elsewhere, opened only by their click.
import {
  AGE_PREFIX,
  ageNote,
  checkAddress,
  checkPage,
  isLocalHost,
  looksLikeShop,
  streamAddress,
  ownSite,
  sortNotes,
  splitHost,
  type SafetyNote,
} from './detect/siteCheck.js';
import { checkPayment } from './detect/payment.js';
import { findTrackers } from './detect/trackers.js';
import { findNotices } from './detect/notices.js';
import {
  linkNotes,
  looksLikeStream,
  advertNote,
  streamCost,
  streamFrauds,
  streamNote,
  type StreamCost,
} from './detect/stream.js';
import type { ExtensionMessage } from './types.js';

export type SafetyKind = 'site' | 'pay' | 'price';

export interface KindedNote extends SafetyNote {
  kind: SafetyKind;
}

export interface Safety {
  notes: KindedNote[];
  /** The year the page says the business began, for the domain-age check. */
  since: number | null;
  isShop: boolean;
  /** [Ember, 8 Dec 2026] A page there to be watched: its player (null on a catalogue)
   *  and what it asks of the visitor. Null on any other page, or with the check off. */
  stream: { player: Element | null; cost: StreamCost } | null;
}

export function kindOf(id: string): SafetyKind {
  if (id.startsWith('pay-')) return 'pay';
  if (id.startsWith('price-')) return 'price';
  return 'site';
}

export function withKinds(notes: SafetyNote[]): KindedNote[] {
  return sortNotes(notes).map((n) => ({ ...n, kind: kindOf(n.id) }));
}

/** Everything that can be read now, on this device. `off` holds the checks the shopper
 *  switched off ("site", "payment"). */
export function checkSafety(
  doc: Document,
  where: { host: string; protocol: string; href: string },
  addresses: string[],
  off: Set<string>,
  now: number = Date.now(),
): Safety {
  const isShop = looksLikeShop(doc, where.href);
  const notes: SafetyNote[] = [];
  let since: number | null = null;
  // [Ember, 8 Dec 2026] A shop is never a streaming page: a watch shop with a product
  // video has both the word and the player.
  // Live test: Netflix's and Disney+'s front pages have no player and few links, and
  // went unrecognised. A known service's own address is a streaming page whatever it shows.
  const found =
    off.has('stream') || isShop
      ? null
      : (looksLikeStream(doc, where.href) ??
        (ownSite(where.host)?.stream ? { player: null } : null));
  let stream: Safety['stream'] = null;
  if (found) {
    const { cost, price } = streamCost(doc, found.player !== null);
    stream = { player: found.player, cost };
    const note = streamNote(cost, price);
    if (note) notes.push(note);
    const address = streamAddress(doc, where.host);
    if (address) notes.push(address);
    notes.push(...streamFrauds(doc, cost), ...linkNotes(doc, found.player, where.host));
    // Adverts that open from script alone cannot be seen before the click. What can be
    // seen is that the page loads a service whose business is opening them.
    const forced = findTrackers(addresses, where.host).filter((t) => t.forced);
    if (forced.length > 0)
      notes.push({
        id: 'site-popunder',
        level: 'caution',
        title: `Adverts here can open by themselves: ${forced.map((t) => t.company).join(', ')}`,
        line: 'This page loads an advert service that opens new windows on a click. Close them; do not install or allow anything they ask.',
        els: [],
      });
    else if (cost !== 'paid' && address?.id === 'site-unknown') {
      const ads = advertNote(doc, found.player, where.host);
      if (ads) notes.push(ads);
    }
  }
  if (!off.has('site')) {
    notes.push(...checkAddress(where.host, where.protocol));
    const page = checkPage(doc, where.host, where.href, new Date(now).getFullYear());
    notes.push(...page.notes);
    since = page.since;
    // [Ember, 8 Dec 2026] The shop's own caution notices, so the buyer is led to them.
    if (isShop) notes.push(...findNotices(doc));
  }
  if (!off.has('payment')) {
    notes.push(...checkPayment(doc, where, addresses, isShop).notes);
  }
  // An unencrypted page with card boxes says so once, as the payment warning.
  const ids = new Set(notes.map((n) => n.id));
  const deduped = ids.has('pay-http') ? notes.filter((n) => n.id !== 'site-http') : notes;
  return { notes: withKinds(deduped), since, isShop, stream };
}

export interface LookupLink {
  label: string;
  href: string;
}

/** Where the shopper can look the site up: reviews, scam checkers, discussion, the
 *  domain record, and the product photo. Opened only when they click; nothing is sent
 *  until then. */
export function lookupLinks(host: string, doc: Document, isShop: boolean): LookupLink[] {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (!h || isLocalHost(h)) return [];
  const domain = splitHost(h).domain;
  const q = encodeURIComponent(domain);
  const links: LookupLink[] = [
    { label: 'Trustpilot', href: `https://www.trustpilot.com/review/${q}` },
    { label: 'ScamAdviser', href: `https://www.scamadviser.com/check-website/${q}` },
    {
      label: 'Reddit',
      href: `https://www.reddit.com/search/?q=${encodeURIComponent(`"${domain}"`)}`,
    },
    { label: 'Domain record', href: `https://lookup.icann.org/en/lookup?name=${q}` },
  ];
  const photo = isShop ? productPhoto(doc) : null;
  if (photo) {
    links.push({
      label: 'Search this photo',
      href: `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(photo)}`,
    });
  }
  return links;
}

/** The largest photo on a product page, if it is a public web address. */
function productPhoto(doc: Document): string | null {
  let best: { src: string; area: number } | null = null;
  for (const img of Array.from(doc.images)) {
    const src = img.currentSrc || img.src;
    if (!src.startsWith('https://')) continue;
    const r = img.getBoundingClientRect();
    const area = r.width * r.height;
    if (r.width < 200 || r.height < 200) continue;
    if (!best || area > best.area) best = { src, area };
  }
  return best?.src ?? null;
}

const time = (v: unknown): number | null => (typeof v === 'number' ? v : null);

/** The public records as a note: when the address was registered and when the site was
 *  first seen on the web. Looked up when the buyer asked (the toolbar click), or on an
 *  automatic scan when the switch is on. [Ember, 8 Dec 2026] The answer is kept for this
 *  browsing session only (the session store, in memory), so the registry is asked once
 *  per site and nothing about it is written to disk. Null when not asked for, local,
 *  or unknown. */
export async function domainAgeNote(
  host: string,
  since: number | null,
  asked: boolean,
  now: number = Date.now(),
): Promise<KindedNote | null> {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (isLocalHost(h)) return null;
  const domain = splitHost(h).domain;
  const key = `${AGE_PREFIX}${domain}`;
  try {
    if (!asked && (await chrome.storage.local.get('domainAge')).domainAge !== true) return null;
    const stored = await chrome.storage.session.get(key);
    interface Dates {
      created?: unknown;
      firstSeen?: unknown;
    }
    let dates = stored[key] as Dates | undefined;
    if (!dates) {
      // The worker answers the two dates, or "unknown" when nothing could be reached.
      const reply: unknown = await chrome.runtime.sendMessage({
        type: 'DOMAIN_AGE',
        domain,
      } satisfies ExtensionMessage);
      if (typeof reply !== 'object' || reply === null) return null;
      dates = reply;
      await chrome.storage.session.set({
        [key]: { created: time(dates.created), firstSeen: time(dates.firstSeen) },
      });
    }
    const past = (t: number | null): number | null => (t !== null && t <= now ? t : null);
    const note = ageNote(past(time(dates.created)), now, since, past(time(dates.firstSeen)));
    return note && { ...note, kind: 'site' };
  } catch {
    return null;
  }
}
