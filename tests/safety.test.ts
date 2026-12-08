// [Ember, 1 Dec 2026] The site check, the payment check, the five new tricks, price
// history, the domain-age lookup and their titles in the panel and report.
import { detectSneaking } from '../extension/src/detect/sneaking.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { domainToASCII } from 'node:url';
import {
  AGE_PREFIX,
  ageNote,
  borrowedBrand,
  checkAddress,
  checkPage,
  claimedSince,
  decodePunycode,
  fold,
  isLocalHost,
  oneEditApart,
  sortNotes,
  splitHost,
} from '../extension/src/detect/siteCheck.js';
import { cardFields, checkPayment, processorsIn } from '../extension/src/detect/payment.js';
import {
  detectCartAddons,
  detectDisguisedAds,
  detectForcedContinuity,
  detectTrickWording,
  negatives,
} from '../extension/src/detect/tricks.js';
import {
  addPrice,
  priceNote,
  trimBook,
  PRICE_PREFIX,
} from '../extension/src/proof/priceHistory.js';
import { domainAgeNote, kindOf, withKinds } from '../extension/src/siteSafety.js';
import { merge, proofNote, PATTERN_TITLES } from '../extension/src/merge.js';
import { applyAsymmetryProof } from '../extension/src/proof/asymmetry.js';
import {
  hasReportable,
  reportFacts,
  reportHtml,
  reportText,
  type ReportInput,
} from '../extension/src/report.js';
import { domainUrl, callDomainAge } from '../extension/src/proxyClient.js';
import { forgetHistory } from '../extension/src/proof/history.js';
import {
  DomainRequestSchema,
  firstCapture,
  lookUpDomain,
  registrationDate,
} from '../proxy/src/domainAge.js';
import type { Candidate } from '../extension/src/types.js';

const DAY = 86_400_000;

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('addresses', () => {
  it('splits two-part endings', () => {
    expect(splitHost('shop.example.co.uk')).toEqual({
      label: 'example',
      suffix: 'co.uk',
      domain: 'example.co.uk',
    });
    expect(splitHost('www.nike.com').domain).toBe('nike.com');
  });

  it('folds look-alike characters and spots one-edit typos', () => {
    expect(fold('amaz0n')).toBe('amazon');
    expect(fold('rnacys')).toBe('macys');
    expect(oneEditApart('amzaon', 'amazon')).toBe(true);
    expect(oneEditApart('amazn', 'amazon')).toBe(true);
    expect(oneEditApart('amazon', 'amazon')).toBe(false);
    expect(oneEditApart('pineapple', 'apple')).toBe(false);
  });

  it.each([
    ['nike-deals.shop', 'Nike', 'name'],
    ['amaz0n.com', 'Amazon', 'lookalike'],
    ['amzaon.com', 'Amazon', 'lookalike'],
    ['paypal.com.secure-check.top', 'PayPal', 'subdomain'],
    ['amazon.top', 'Amazon', 'name'],
  ])('flags %s as borrowing %s', (host, brand, how) => {
    const m = borrowedBrand(host);
    expect(m?.brand.name).toBe(brand);
    expect(m?.how).toBe(how);
  });

  it.each([
    'nike.com',
    'www.amazon.co.uk',
    'amazon.de',
    'pineapple.com',
    'nikon.com',
    'applebees.com',
    'steamcommunity.com',
    'example.com',
  ])('leaves %s alone', (host) => {
    expect(borrowedBrand(host)).toBeNull();
  });

  it('reads a punycode address and names what it imitates', () => {
    const ascii = domainToASCII('аpple.com'); // Cyrillic а
    expect(ascii.startsWith('xn--')).toBe(true);
    expect(decodePunycode(ascii)).toBe('аpple.com');
    const notes = checkAddress(ascii, 'https:');
    expect(notes.map((n) => n.id)).toEqual(['site-punycode']);
    expect(notes[0]?.title).toContain('apple.com');
    expect(notes[0]?.level).toBe('warning');
  });

  it('cautions on risky endings and unencrypted pages; silent on local hosts', () => {
    const notes = checkAddress('candles.top', 'http:');
    expect(notes.map((n) => [n.id, n.level])).toEqual([
      ['site-tld', 'caution'],
      ['site-http', 'caution'],
    ]);
    expect(checkAddress('nike-outlet.shop', 'https:').map((n) => n.id)).toEqual([
      'site-brand',
      'site-tld',
    ]);
    expect(checkAddress('localhost', 'http:')).toEqual([]);
    expect(checkAddress('shop.test', 'http:')).toEqual([]);
    expect(checkAddress('example.com', 'https:')).toEqual([]);
    expect(isLocalHost('127.0.0.1')).toBe(true);
  });
});

describe('the page', () => {
  const shop = (footer: string, extra = ''): string =>
    `<main><h1>Trainers</h1><p class="price"><s>$180.00</s> <span>$29.00</span></p><button>Add to cart</button>${extra}</main><footer>${footer}</footer>`;

  it('notes missing shop pages, a Gmail contact and a deep discount', () => {
    document.body.innerHTML = shop('<p>Write to us: deals.shop.help@gmail.com</p>');
    const { notes } = checkPage(document, 'nike-deals.shop', 'https://nike-deals.shop/p/1', 2026);
    const ids = notes.map((n) => n.id);
    expect(ids).toEqual(['site-pages', 'site-email', 'site-discount']);
    expect(notes[0]?.level).toBe('warning');
    expect(notes[1]?.title).toContain('Gmail');
    expect(notes[2]?.title).toBe('A price cut by 84 %');
  });

  it('is quiet on an ordinary shop with its own pages and address', () => {
    document.body.innerHTML = shop(
      '<a href="/returns">Returns</a><a href="/shipping">Delivery</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="mailto:help@candles.com">help@candles.com</a>',
    ).replace('$29.00', '$150.00');
    expect(checkPage(document, 'candles.com', 'https://candles.com/p/1', 2026).notes).toEqual([]);
  });

  it('checks nothing on a page that sells nothing', () => {
    document.body.innerHTML = '<article><p>A blog post. Email me: me@gmail.com</p></article>';
    expect(checkPage(document, 'blog.example', 'https://blog.example/post', 2026).notes).toEqual(
      [],
    );
  });

  it('reads the year a page says the business began', () => {
    expect(claimedSince('Family run since 1998.', 2026)).toBe(1998);
    expect(claimedSince('Established in 2005', 2026)).toBe(2005);
    expect(claimedSince('Over 20 years in business', 2026)).toBe(2006);
    expect(claimedSince('Since 2099', 2026)).toBeNull();
    expect(claimedSince('Free returns', 2026)).toBeNull();
  });

  // [Ember, 6 Dec 2026] Two dates now: the registry's and the archive's first capture.
  it('dates the address and catches a story older than the site', () => {
    const now = Date.UTC(2026, 11, 1);
    const young = ageNote(now - 20 * DAY, now, null, null);
    expect([young?.level, young?.title]).toEqual(['warning', 'This address is 20 days old']);
    expect(ageNote(now - 200 * DAY, now, null, null)?.level).toBe('caution');
    const old = ageNote(Date.UTC(2010, 0, 1), now, null, Date.UTC(2010, 2, 9));
    expect([old?.level, old?.title]).toEqual(['ok', 'Registered 16 years ago']);
    expect(old?.line).toBe(
      'It was registered on 1 January 2010. First seen on the web March 2010.',
    );
    const story = ageNote(Date.UTC(2025, 5, 1), now, 1998, Date.UTC(2025, 6, 1));
    expect(story?.level).toBe('warning');
    expect(story?.title).toBe("Says 'since 1998', but the address dates from 2025");
    // Two years' grace: a claim that close to the first date is ordinary.
    expect(ageNote(Date.UTC(2025, 5, 1), now, 2023, null)?.title).toBe('Registered a year ago');
    // The earlier of the two dates is the one the claim is held against.
    expect(ageNote(Date.UTC(2025, 5, 1), now, 1998, Date.UTC(1999, 0, 1))?.title).toBe(
      'Registered a year ago',
    );
    // An old firm on an old address is ordinary: the web is younger than its "since".
    expect(ageNote(Date.UTC(1995, 0, 1), now, 1853, null)?.level).toBe('ok');
  });

  it('answers from the first capture alone, and not at all without a date', () => {
    const now = Date.UTC(2026, 11, 1);
    const seen = ageNote(null, now, null, Date.UTC(2004, 4, 2));
    expect([seen?.level, seen?.title, seen?.line]).toEqual([
      'ok',
      'First seen on the web in 2004',
      'First seen on the web May 2004.',
    ]);
    // A late first capture is not proof of a new site.
    expect(ageNote(null, now, null, now - 30 * DAY)?.level).toBe('info');
    expect(ageNote(null, now, null, null)).toBeNull();
  });

  it('puts warnings first and kinds notes by their id', () => {
    const sorted = withKinds(
      sortNotes([
        { id: 'pay-processor', level: 'ok', title: '', line: '', els: [] },
        { id: 'site-tld', level: 'caution', title: '', line: '', els: [] },
        { id: 'pay-http', level: 'warning', title: '', line: '', els: [] },
        { id: 'price-history', level: 'info', title: '', line: '', els: [] },
      ]),
    );
    expect(sorted.map((n) => `${n.kind}:${n.id}`)).toEqual([
      'pay:pay-http',
      'site:site-tld',
      'price:price-history',
      'pay:pay-processor',
    ]);
    expect(kindOf('site-age')).toBe('site');
  });
});

describe('payment', () => {
  const where = { host: 'shop.example', protocol: 'https:' };
  const card = `<label for="cc">Card number</label><input id="cc" name="cardnumber"><input name="cvc" placeholder="CVC">`;

  it('finds card boxes by label, name and autocomplete', () => {
    document.body.innerHTML = `${card}<input autocomplete="cc-exp"><input name="email">`;
    expect(cardFields(document).length).toBe(3);
  });

  it('warns about card boxes on http and a form that posts elsewhere', () => {
    document.body.innerHTML = `<form action="https://collect-cards.ru/take">${card}</form>`;
    const ids = checkPayment(
      document,
      { host: 'shop.example', protocol: 'http:' },
      [],
      true,
    ).notes.map((n) => n.id);
    expect(ids).toEqual(['pay-http', 'pay-form-elsewhere', 'pay-own-boxes']);
  });

  it('warns about a form posting over http', () => {
    document.body.innerHTML = `<form action="http://shop.example/pay">${card}</form>`;
    expect(checkPayment(document, where, [], true).notes.map((n) => n.id)).toContain(
      'pay-form-http',
    );
  });

  it('trusts a known payment company and the shop’s own subdomain', () => {
    document.body.innerHTML = `<form action="https://pay.shop.example/charge">${card}</form>`;
    const r = checkPayment(document, where, ['https://js.stripe.com/v3/'], true);
    expect(r.processors).toEqual(['Stripe']);
    expect(r.notes.map((n) => [n.id, n.level])).toEqual([['pay-processor', 'ok']]);
    document.body.innerHTML = `<form action="https://checkout.paypal.com/x">${card}</form>`;
    expect(checkPayment(document, where, [], true).notes.map((n) => n.id)).toEqual([
      'pay-own-boxes',
    ]);
  });

  it('names processors by host, not by look-alike', () => {
    expect(
      processorsIn(['https://js.stripe.com/v3', 'https://stripe.com.evil.top/x', 'not a url']),
    ).toEqual(['Stripe']);
  });

  it('warns about the bank code, an identity number and irreversible payment', () => {
    document.body.innerHTML = `${card}
      <input name="otp" placeholder="Enter the code we sent">
      <label for="ssn">Social Security number</label><input id="ssn">
      <p>We accept payment by Steam gift cards for faster dispatch.</p>
      <p>Or send USDT to our wallet.</p>
      <p>Bank transfer only via Western Union.</p>
      <p>For refunds, install AnyDesk and call us.</p>
      <a href="https://cdn.example/tools/refund-helper.exe">Get the helper</a>`;
    const ids = checkPayment(document, where, [], true).notes.map((n) => n.id);
    expect(ids).toEqual([
      'pay-own-boxes',
      'pay-otp',
      'pay-id',
      'pay-giftcard',
      'pay-crypto',
      'pay-wire',
      'pay-program',
      'pay-remote',
    ]);
  });

  it('does not take ordinary pages for scams', () => {
    document.body.innerHTML = `<p>Gift cards available in store. Apple Pay accepted.</p>
      <a href="https://example.com/">Home</a><a href="https://shop.example/catalog.pdf">Catalogue</a>
      <a href="/compare.com/page">Compare</a><p>Reach us at support.</p>
      <form><input type="password" name="pw"><input autocomplete="one-time-code"></form>`;
    expect(checkPayment(document, where, [], true).notes).toEqual([]);
  });

  it('checks no payment words on a page that sells nothing and takes no card', () => {
    document.body.innerHTML = '<p>Bitcoin explained: how to send BTC to a wallet address.</p>';
    expect(checkPayment(document, where, [], false).notes).toEqual([]);
  });
});

describe('the new tricks', () => {
  it('counts negatives and proves a double negative', () => {
    expect(negatives("Uncheck this box if you don't want to not receive offers")).toBe(3);
    document.body.innerHTML =
      '<label><input type="checkbox"> Uncheck this box if you do not want to receive our newsletter</label>';
    const [c] = detectTrickWording(document);
    expect(c?.pattern).toBe('trick_wording');
    expect(c?.proof).toBe(true);
    expect(c?.evidence[0]).toMatch(/^PROOF: double-negative — 2 negatives in one \d+-word choice$/);
  });

  it('proves boxes of mixed meaning', () => {
    document.body.innerHTML = `
      <label><input type="checkbox"> Tick here to opt out of partner offers</label>
      <label><input type="checkbox"> Tick here if you would like to receive our newsletter</label>`;
    const found = detectTrickWording(document);
    expect(found).toHaveLength(1);
    expect(found[0]?.evidence).toContain(
      'PROOF: mixed-polarity — this box means no when ticked; another on the page means yes',
    );
  });

  it('leaves a plain opt-in alone', () => {
    document.body.innerHTML =
      '<label><input type="checkbox"> Send me the weekly newsletter</label>';
    expect(detectTrickWording(document)).toEqual([]);
  });

  it('proves a subscription hidden in small print under a neutral button', () => {
    document.body.innerHTML = `<form><h2>Claim your free sample</h2>
      <button style="font-size:18px">Continue</button>
      <p style="font-size:10px">By continuing you join VIP Club, billed monthly at $39.99 until you cancel. Membership renews automatically.</p></form>`;
    const [c] = detectForcedContinuity(document);
    expect(c?.pattern).toBe('forced_continuity');
    expect(c?.text).toBe('Continue');
    expect(c?.evidence).toContain("PROOF: charge-in-small-print — 10px against the button's 18px");
    expect(c?.proof).toBe(true);
  });

  it('does not flag a button that says it charges', () => {
    document.body.innerHTML = `<form><button>Subscribe for $9.99/month</button>
      <p style="font-size:10px">Billed monthly until you cancel.</p></form>`;
    expect(detectForcedContinuity(document)).toEqual([]);
  });

  it('proves a faint ad label', () => {
    document.body.innerHTML = `<ul><li class="result"><span style="font-size:9px;color:rgb(225,225,225)">Sponsored</span><a href="/x">Best trainers</a></li>
      <li class="result"><span style="font-size:13px;color:rgb(60,60,60)">Sponsored</span><a href="/y">Boots</a></li></ul>`;
    const found = detectDisguisedAds(document);
    expect(found).toHaveLength(1);
    expect(found[0]?.evidence[0]).toMatch(
      /^PROOF: ad-label-faint — "Sponsored" in 9px at 1\.\d:1 contrast$/,
    );
  });

  it('finds an add-on sitting in the cart', () => {
    window.history.replaceState({}, '', '/cart');
    document.body.innerHTML = `<ul>
      <li class="line">Trainers $49.00 <button>Remove</button></li>
      <li class="line">Shipping protection $2.98 <button aria-label="Remove">×</button></li></ul>`;
    const found = detectCartAddons(document);
    expect(found).toHaveLength(1);
    expect(found[0]?.evidence).toEqual([
      'cart-line-addon=shipping protection',
      'price=$2.98',
      'added-cost=$2.98',
    ]);
    window.history.replaceState({}, '', '/');
    expect(detectCartAddons(document)).toEqual([]);
  });

  // [Ember, 8 Dec 2026] Sir's order: the small switch in a corner of the cart, already on.
  it('finds a paid extra that is already switched on, with no box and no Remove', () => {
    window.history.replaceState({}, '', '/cart');
    document.body.innerHTML = `<div class="summary"><div class="protect-corner">
      <button class="toggle on" aria-label="Shipping protection"></button>
      <span>Shipping protection</span> <span>$2.98</span></div>
      <div class="total-row">Total $51.98</div></div>`;
    const found = detectCartAddons(document);
    expect(found).toHaveLength(1);
    expect(found[0]?.evidence).toEqual([
      'cart-line-addon=shipping protection',
      'price=$2.98',
      'added-cost=$2.98',
      'switched-on',
    ]);
    // Switched off, it is an offer, not a charge.
    document.querySelector('.toggle')?.classList.remove('on');
    expect(detectCartAddons(document)).toEqual([]);
    window.history.replaceState({}, '', '/');
  });

  it('a box ticked for you says what it adds; one with no price does not', () => {
    document.body.innerHTML = `<label><input type="checkbox" checked> Add protection plan — $6.99</label>
      <label><input type="checkbox" checked> Email me deals</label>`;
    const [plan, email] = detectSneaking(document);
    expect(plan?.evidence).toContain('added-cost=$6.99');
    expect(email?.evidence.some((e) => e.startsWith('added-cost='))).toBe(false);
  });
});

describe('titles and notes for the new tricks', () => {
  const cand = (pattern: Candidate['pattern'], evidence: string[], el: Element): Candidate => ({
    id: 'c1',
    pattern,
    text: 't',
    context: '',
    evidence,
    proof: true,
    heuristicScore: 0.85,
    el,
  });

  it('names findings by what was measured', () => {
    document.body.innerHTML = '<div id="a">x</div>';
    const el = document.getElementById('a') as Element;
    const wall = merge([cand('obstruction', ['overlay-covers=92%', 'no-close-control'], el)], []);
    expect(wall.findings[0]?.title).toBe('No way out');
    expect(wall.findings[0]?.note).toBe('Covers 92% of the screen with no close button');
    const addon = merge([cand('sneaking', ['cart-line-addon=tip', 'price=$1.00'], el)], []);
    expect(addon.findings[0]?.title).toBe('Added for you');
    expect(PATTERN_TITLES.trick_wording).toBe('Confusing wording');
    expect(PATTERN_TITLES.forced_continuity).toBe('Hidden subscription');
    expect(PATTERN_TITLES.disguised_ads).toBe('Hidden ad');
  });

  it('keeps a pop-up with no way out past the Cancel-versus-Accept check', () => {
    document.body.innerHTML = '<div id="w"><input><button>Unlock</button></div>';
    const el = document.getElementById('w') as Element;
    const wall = cand('obstruction', ['overlay-covers=100%', 'no-close-control'], el);
    expect(applyAsymmetryProof([wall])).toEqual([wall]);
    // An ordinary Cancel with nothing to compare against is still dropped.
    expect(applyAsymmetryProof([cand('obstruction', [], el)])).toEqual([]);
  });

  it('never lets the wording describe a mechanism the page does not have', () => {
    document.body.innerHTML = '<div id="a">x</div>';
    const el = document.getElementById('a') as Element;
    const model = (explanation: string) => [
      { id: 'c1', pattern: 'sneaking' as const, isDarkPattern: true, confidence: 0.9, explanation },
    ];
    const addon = {
      ...cand('sneaking', ['cart-line-addon=shipping protection', 'price=$2.98'], el),
      proof: false,
    };
    expect(
      merge([addon], model('This was ticked for you automatically — untick it.')).findings[0]
        ?.explanation,
    ).toBe('This extra sits in your cart as its own line; check you meant to add it.');
    expect(
      merge([addon], model('Shipping protection was added to your cart for $2.98.')).findings[0]
        ?.explanation,
    ).toBe('Shipping protection was added to your cart for $2.98.');
    const wall = cand(
      'obstruction',
      ['overlay-covers=100%', 'no-close-control', 'PROOF: no-way-out — x'],
      el,
    );
    const said = [
      {
        id: 'c1',
        pattern: 'obstruction' as const,
        isDarkPattern: true,
        confidence: 0.9,
        explanation: 'The cancel option is visually far weaker than the keep option.',
      },
    ];
    expect(merge([wall], said).findings[0]?.explanation).toBe(
      'This pop-up covers the page and offers no way to close it.',
    );
  });

  it('turns proofs into plain notes', () => {
    expect(proofNote(['PROOF: double-negative — 3 negatives in one 14-word choice'])).toBe(
      '3 negatives in one 14-word choice',
    );
    expect(proofNote(["PROOF: charge-in-small-print — 10px against the button's 18px"])).toBe(
      'Charge in 10px print beside a 18px button',
    );
    expect(proofNote(['PROOF: ad-label-faint — "Sponsored" in 9px at 1.2:1 contrast'])).toBe(
      '"Sponsored" label in 9px at 1.2:1 contrast',
    );
  });
});

describe('price history', () => {
  it('skips a repeat reading but keeps a change', () => {
    const a = addPrice([], { p: 49, t: 0 });
    expect(addPrice(a, { p: 49, t: 3_600_000 })).toBe(a);
    expect(addPrice(a, { p: 39, t: 3_600_000 })).toHaveLength(2);
    expect(addPrice(a, { p: 49, t: 7 * 3_600_000 })).toHaveLength(2);
    let many: { p: number; t: number }[] = [];
    for (let i = 0; i < 30; i++) many = addPrice(many, { p: i, t: i });
    expect(many).toHaveLength(20);
  });

  it('keeps the pages seen most recently', () => {
    const book: Record<string, { p: number; t: number }[]> = {};
    for (let i = 0; i < 70; i++) book[`/p/${String(i)}`] = [{ p: 1, t: i }];
    const kept = trimBook(book);
    expect(Object.keys(kept)).toHaveLength(60);
    expect(kept['/p/69']).toBeDefined();
    expect(kept['/p/0']).toBeUndefined();
  });

  it('says a sale that never ends is the usual price', () => {
    const t0 = new Date(2026, 11, 3, 12).getTime(); // local noon: the note speaks local dates
    expect(priceNote([{ p: 49, t: t0 }], true)).toBeNull();
    expect(
      priceNote(
        [
          { p: 49, t: t0 },
          { p: 49, t: t0 + 3_600_000 },
        ],
        true,
      ),
    ).toBeNull();
    const sale = priceNote(
      [
        { p: 49, t: t0 },
        { p: 49, t: t0 + 9 * DAY },
      ],
      true,
    );
    expect(sale?.level).toBe('caution');
    expect(sale?.title).toBe('The sale price has been $49.00 since 3 Dec');
    expect(
      priceNote(
        [
          { p: 49, t: t0 },
          { p: 49, t: t0 + 9 * DAY },
        ],
        false,
      )?.level,
    ).toBe('info');
    const rose = priceNote(
      [
        { p: 39, t: t0 },
        { p: 49, t: t0 + 2 * DAY },
      ],
      false,
    );
    expect([rose?.level, rose?.title]).toEqual(['caution', 'Up from $39.00 on 3 Dec to $49.00']);
  });
});

describe('domain age lookup', () => {
  it('accepts a bare domain only', () => {
    expect(DomainRequestSchema.safeParse({ domain: 'example.shop' }).success).toBe(true);
    for (const bad of ['localhost', 'a b.com', 'https://x.com', '-x.com', 'x..com', 'EXAMPLE.COM'])
      expect(DomainRequestSchema.safeParse({ domain: bad }).success).toBe(false);
  });

  it('reads the registration date from an RDAP answer', () => {
    expect(
      registrationDate({
        events: [
          { eventAction: 'last changed', eventDate: '2024-01-01T00:00:00Z' },
          { eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' },
        ],
      }),
    ).toBe('1995-08-14T04:00:00.000Z');
    expect(registrationDate({ events: [] })).toBeNull();
    expect(registrationDate('nonsense')).toBeNull();
  });

  // [Ember, 6 Dec 2026] Two sources, asked together: the registry and the archive.
  const rdap = (date: string): Response =>
    new Response(JSON.stringify({ events: [{ eventAction: 'registration', eventDate: date }] }), {
      status: 200,
    });
  const cdx = (stamp: string | null): Response =>
    new Response(JSON.stringify(stamp ? [['timestamp'], [stamp]] : []), { status: 200 });
  /** A fetch that answers each source from its own function. */
  const sources = (reg: () => Response, archive: () => Response) =>
    vi.fn(async (url: string) => (url.startsWith('https://rdap.org/') ? reg() : archive()));

  it('reads the first capture from a CDX answer', () => {
    expect(firstCapture([['timestamp'], ['20000620191309']])).toBe('2000-06-20T19:13:09.000Z');
    expect(firstCapture([])).toBeNull();
    expect(firstCapture([['timestamp'], ['soon']])).toBeNull();
    expect(firstCapture('nonsense')).toBeNull();
  });

  it('asks both sources once, with the bare domain, and keeps the answer', async () => {
    const f = sources(
      () => rdap('2026-11-20T00:00:00Z'),
      () => cdx('20261122080000'),
    );
    const now = Date.UTC(2026, 11, 1);
    expect(await lookUpDomain('fresh-test-domain.shop', f as unknown as typeof fetch, now)).toEqual(
      { created: '2026-11-20T00:00:00.000Z', firstSeen: '2026-11-22T08:00:00.000Z' },
    );
    await lookUpDomain('fresh-test-domain.shop', f as unknown as typeof fetch, now + 1000);
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls.map((c) => String(c[0])).sort()).toEqual([
      'https://rdap.org/domain/fresh-test-domain.shop',
      'https://web.archive.org/cdx/search/cdx?url=fresh-test-domain.shop&limit=1&fl=timestamp&output=json',
    ]);
    // rdap.org refuses Node's default client; the request names the tool, nothing more.
    const sent = (f.mock.calls[0] as unknown[])[1] as { headers: Record<string, string> };
    expect(sent.headers['User-Agent']).toBe('Tripwire-domain-age/1.0');
  });

  it('treats a 404 and a never-captured site as not known', async () => {
    const f = sources(
      () => new Response('', { status: 404 }),
      () => cdx(null),
    );
    expect(await lookUpDomain('gone-test-domain.shop', f as unknown as typeof fetch)).toEqual({
      created: null,
      firstSeen: null,
    });
  });

  it('one source failing leaves the other; only both failing is an error', async () => {
    const down = (): Response => new Response('', { status: 503 });
    const noRegistry = sources(down, () => cdx('20000620191309'));
    expect(
      await lookUpDomain('half-a-test-domain.shop', noRegistry as unknown as typeof fetch),
    ).toEqual({ created: null, firstSeen: '2000-06-20T19:13:09.000Z' });
    // A half answer is not kept: the next look asks again.
    await lookUpDomain('half-a-test-domain.shop', noRegistry as unknown as typeof fetch);
    expect(noRegistry).toHaveBeenCalledTimes(4);
    const noArchive = sources(() => rdap('1995-08-14T04:00:00Z'), down);
    expect(
      await lookUpDomain('half-b-test-domain.shop', noArchive as unknown as typeof fetch),
    ).toEqual({ created: '1995-08-14T04:00:00.000Z', firstSeen: null });
    const neither = sources(down, down);
    await expect(
      lookUpDomain('down-test-domain.shop', neither as unknown as typeof fetch),
    ).rejects.toThrow('RDAP 503');
  });

  it('builds the proxy address and reads its reply', async () => {
    expect(domainUrl('http://localhost:3001/classify')).toBe('http://localhost:3001/domain');
    expect(domainUrl('https://proxy.example/api')).toBe('https://proxy.example/api/domain');
    vi.stubGlobal('chrome', {
      storage: { local: { get: async () => ({}) }, sync: { get: async () => ({}) } },
    });
    const ok = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            created: '2026-11-20T00:00:00.000Z',
            firstSeen: '2026-11-22T00:00:00.000Z',
          }),
          { status: 200 },
        ),
    );
    expect(await callDomainAge('example.shop', ok as unknown as typeof fetch)).toEqual({
      created: Date.UTC(2026, 10, 20),
      firstSeen: Date.UTC(2026, 10, 22),
    });
    const body = JSON.parse(
      String(((ok.mock.calls[0] as unknown[])[1] as RequestInit).body),
    ) as unknown;
    expect(body).toEqual({ domain: 'example.shop' });
    // An older proxy answers with the registry date alone.
    const none = vi.fn(
      async () => new Response(JSON.stringify({ created: null }), { status: 200 }),
    );
    expect(await callDomainAge('example.shop', none as unknown as typeof fetch)).toEqual({
      created: null,
      firstSeen: null,
    });
    const bad = vi.fn(async () => new Response('', { status: 502 }));
    expect(await callDomainAge('example.shop', bad as unknown as typeof fetch)).toBeUndefined();
    expect(await callDomainAge('not a domain', ok as unknown as typeof fetch)).toBeUndefined();
  });

  // [Ember, 6 Dec 2026] Asked on the buyer's click; on automatic scans only when turned on.
  describe('when the records are looked up', () => {
    const now = Date.UTC(2026, 11, 1);
    const stub = (stored: Record<string, unknown>, reply: unknown) => {
      const sendMessage = vi.fn(async () => reply);
      const set = vi.fn(async () => undefined);
      vi.stubGlobal('chrome', {
        storage: { local: { get: async () => stored }, session: { get: async () => stored, set } },
        runtime: { sendMessage },
      });
      return { sendMessage, set };
    };
    const dates = { created: Date.UTC(2010, 0, 1), firstSeen: Date.UTC(2010, 2, 9) };

    it('looks up when the buyer asked, with the switch off, and keeps both dates', async () => {
      const { sendMessage, set } = stub({}, dates);
      const note = await domainAgeNote('www.example.shop', null, true, now);
      expect(note).toMatchObject({ kind: 'site', level: 'ok', title: 'Registered 16 years ago' });
      expect(sendMessage).toHaveBeenCalledWith({ type: 'DOMAIN_AGE', domain: 'example.shop' });
      expect(set).toHaveBeenCalledWith({ [`${AGE_PREFIX}example.shop`]: dates });
    });

    it('does not look up on an automatic scan with the switch off', async () => {
      const { sendMessage } = stub({}, dates);
      expect(await domainAgeNote('example.shop', null, false, now)).toBeNull();
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('looks up on an automatic scan with the switch on', async () => {
      const { sendMessage } = stub({ domainAge: true }, dates);
      expect((await domainAgeNote('example.shop', null, false, now))?.id).toBe('site-age');
      expect(sendMessage).toHaveBeenCalledTimes(1);
    });

    it('answers from the dates kept this session, and from the archive alone', async () => {
      const kept = {
        [`${AGE_PREFIX}example.shop`]: { created: null, firstSeen: dates.firstSeen },
      };
      const { sendMessage } = stub(kept, 'unknown');
      expect((await domainAgeNote('example.shop', null, true, now))?.title).toBe(
        'First seen on the web in 2010',
      );
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('shows nothing when nothing could be reached, or on a local address', async () => {
      const { sendMessage, set } = stub({}, 'unknown');
      expect(await domainAgeNote('example.shop', null, true, now)).toBeNull();
      expect(set).not.toHaveBeenCalled();
      expect(await domainAgeNote('localhost', null, true, now)).toBeNull();
      expect(sendMessage).toHaveBeenCalledTimes(1);
    });
  });
});

describe('report and forgetting', () => {
  const input = (): ReportInput => ({
    host: 'nike-deals.shop',
    page: 'https://nike-deals.shop/p/1',
    when: new Date(Date.UTC(2026, 11, 1)),
    findings: [],
    trackers: [],
    beforeConsent: false,
    reject: null,
    reviews: [],
    site: ["Uses the name Nike, but isn't nike.com"],
  });

  it('puts the site check in the report but never in what Granite sees', () => {
    expect(hasReportable(input())).toBe(true);
    expect(reportText(input(), 'x')).toContain(
      "Site check\n   Uses the name Nike, but isn't nike.com",
    );
    expect(reportHtml(input(), 'x', false, null)).toContain('Site check');
    expect(reportFacts(input()).join(' ')).not.toContain('Nike');
  });

  // [Ember, 6 Dec 2026] Forget leaves no `tripwire_` key in either store, and no settings lost.
  it('forgets everything it keeps, in both stores, and leaves the settings', async () => {
    const stores = {
      local: {
        [`${PRICE_PREFIX}shop.example`]: {},
        [`${AGE_PREFIX}shop.example`]: {},
        tripwire_history_x: {},
        tripwire_site_x: {},
        domainAge: true,
        proxyUrl: 'http://127.0.0.1:3001/classify',
      } as Record<string, unknown>,
      session: {
        'tripwire_timers_https://shop.example/': {},
        'tripwire_prices_https://shop.example': {},
        'tripwire_scarcity_https://shop.example/': {},
        'tripwire_journey_https://shop.example': {},
        beamHosts: ['shop.example'],
      } as Record<string, unknown>,
    };
    const area = (data: Record<string, unknown>) => ({
      get: async () => ({ ...data }),
      remove: async (keys: string[]) => {
        for (const k of keys) delete data[k];
      },
    });
    vi.stubGlobal('chrome', {
      storage: { local: area(stores.local), session: area(stores.session) },
    });
    expect(await forgetHistory()).toBe(9);
    expect(Object.keys(stores.local).sort()).toEqual(['domainAge', 'proxyUrl']);
    expect(stores.session).toEqual({});
  });
});
