// Tripwire – detect/stream.ts
// [Ember, 8 Dec 2026] Sir's order: "when we go to anime or movie websites, those are
// free or paid; see for trackers, fraud, other links, ad". This file knows a streaming
// page when it sees one, and whether the page asks anything of the visitor to watch.
// It reads the page that has already loaded and nothing else: nothing is pressed,
// opened or fetched. It never says whether a site is licensed; a page shows no licence.
import { hiddenByMarkup, isShown } from '../visibility.js';
import type { Candidate } from '../types.js';
import { ownSite, splitHost, type SafetyNote } from './siteCheck.js';
import { getContext } from './utils.js';
import { cardFields } from './payment.js';

type Shown = (el: Element) => boolean;
type RectOf = (el: Element) => { width: number; height: number };

const rect: RectOf = (el) => el.getBoundingClientRect();

/** The words a page uses when it is there to be watched. */
const WATCH_WORDS =
  /\b(watch|episodes?|seasons?|stream(?:ing)?|subbed|dubbed|movies?|films?|anime|s\d{1,2}\s?e\d{1,3})\b/i;
const WATCH_LINK = /\b(watch|episodes?|movies?|series|anime)\b/i;

const PLAYERS =
  'video, iframe[allowfullscreen], iframe[allow*="fullscreen"], iframe[allow*="autoplay"], ' +
  '[class*="player" i], [id*="player" i], [class*="video-js" i], [class*="plyr" i]';

/** The largest shown player on the page, at least 300 by 170 px. */
function findPlayer(doc: Document, shown: Shown, rectOf: RectOf): Element | null {
  let best: { el: Element; area: number } | null = null;
  for (const el of Array.from(doc.querySelectorAll(PLAYERS))) {
    if (el.closest('tripwire-root') || !shown(el)) continue;
    const { width, height } = rectOf(el);
    if (width < 300 || height < 170) continue;
    if (!best || width * height > best.area) best = { el, area: width * height };
  }
  return best?.el ?? null;
}

/** A streaming page has a player and says what it is for, in its title, its address or
 *  a heading: a product video on a shop page is not one. A catalogue with no player
 *  still counts when it says so and links to four or more things to watch. */
export function looksLikeStream(
  doc: Document,
  href: string,
  shown: Shown = isShown,
  rectOf: RectOf = rect,
): { player: Element | null } | null {
  const headings = Array.from(doc.querySelectorAll('h1, h2'))
    .filter((h) => shown(h))
    .map((h) => h.textContent)
    .join(' ');
  let path = href;
  try {
    path = new URL(href).pathname.replace(/[-_/.]+/g, ' ');
  } catch {
    // not an address: read it as words
  }
  if (!WATCH_WORDS.test(`${doc.title} ${headings} ${path}`)) return null;
  const player = findPlayer(doc, shown, rectOf);
  if (player) return { player };
  const links = Array.from(doc.querySelectorAll('a[href]')).filter(
    (a) => shown(a) && WATCH_LINK.test(`${a.textContent} ${a.getAttribute('href') ?? ''}`),
  );
  return links.length >= 4 ? { player: null } : null;
}

const SKIP = 'script, style, noscript, template';

/** Every piece of text the visitor can see, with the element that holds it. */
export function shownTexts(doc: Document, shown: Shown = isShown): { text: string; el: Element }[] {
  const out: { text: string; el: Element }[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest(SKIP) || el.closest('tripwire-root')) continue;
    const text = (n.nodeValue ?? '').replace(/\s+/g, ' ').trim();
    if (text.length < 3 || hiddenByMarkup(el) || !shown(el)) continue;
    out.push({ text, el });
  }
  return out;
}

const PRICE = /([$£€]\s?\d+(?:[.,]\d{2})?)\s*(?:\/|per |a |each )\s*(mo\b|month|yr\b|year|week)/i;
// [Ember, 8 Dec 2026] Live test: YouTube's "Subscribe" (to a channel, free) read as a paid
// service. The word alone asks for nothing; it counts only when it is for watching.
const ASKS =
  /\b(start (?:your )?free trial|subscribe (?:to watch|now|today)|choose (?:a|your) plan|sign in to watch)\b/i;
const PERIOD: Record<string, string> = { mo: 'month', yr: 'year' };

export type StreamCost = 'paid' | 'free' | 'unknown';

/** What the page asks of the visitor: `paid` when it states a price by the month or
 *  the year, or asks for a subscription or a sign-in to watch; `free` when there is a
 *  player and it asks for none of those. `price` is the first one stated. */
export function streamCost(
  doc: Document,
  hasPlayer: boolean,
  shown: Shown = isShown,
): { cost: StreamCost; price: string | null } {
  let asks = false;
  for (const { text } of shownTexts(doc, shown)) {
    const m = PRICE.exec(text);
    if (m?.[1] && m[2]) {
      const period = m[2].toLowerCase();
      return { cost: 'paid', price: `${m[1].replace(/\s/g, '')} a ${PERIOD[period] ?? period}` };
    }
    if (ASKS.test(text)) asks = true;
  }
  if (asks) return { cost: 'paid', price: null };
  return { cost: hasPlayer ? 'free' : 'unknown', price: null };
}

/** The bare fact, shown under Site check. It is not a warning and takes nothing off the
 *  score. */
export function streamNote(cost: StreamCost, price: string | null): SafetyNote | null {
  if (cost === 'unknown') return null;
  return {
    id: 'site-stream',
    level: 'info',
    title:
      cost === 'free'
        ? 'A streaming page that asks nothing to watch'
        : price
          ? `A paid streaming service: ${price}`
          : 'A paid streaming service',
    line:
      cost === 'free'
        ? 'No price, no sign-in and no subscription is asked for on this page. Free pages are paid for by adverts: the checks below say which.'
        : 'The page asks for a subscription or a sign-in to watch. Tripwire checks the price and how to cancel as it does for any purchase.',
    els: [],
  };
}

// ── The tricks (Steps 3 and 4 of the streaming plan) ────────────────────────

let counter = 0;
const nextId = (): string => `s${String(++counter)}`;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** What the layer check needs from the browser. jsdom has no layout, so the tests give
 *  their own. */
export interface Layout {
  boxOf(el: Element): Box;
  /** The elements under a point, topmost first. */
  topAt(x: number, y: number): Element[];
}

const real = (doc: Document): Layout => ({
  boxOf: (el) => el.getBoundingClientRect(),
  topAt: (x, y) => doc.elementsFromPoint(x, y),
});

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The registrable part of an address's host ("cdn.ads.example.com" → "example.com"),
 *  or null when the address is not a web address. */
function siteOf(href: string, base: string): string | null {
  try {
    const url = new URL(href, base);
    return /^https?:$/.test(url.protocol) ? splitHost(url.hostname).domain : null;
  } catch {
    return null;
  }
}

/** A see-through element lying over the player that takes the click meant for it.
 *  Measured, not guessed: five points on the player are probed for what lies on top.
 *  The player's own controls (inside it) are never a layer. A see-through element that
 *  sits beside the player in the same box and carries no link is left alone: that is how many
 *  honest players catch a click to pause. */
export function detectClickLayer(
  doc: Document,
  player: Element,
  pageHost: string,
  layout: Layout = real(doc),
): Candidate[] {
  const view = doc.defaultView;
  if (!view) return [];
  const box = layout.boxOf(player);
  if (box.width * box.height === 0) return [];
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const points: [number, number][] = [
    [cx, cy],
    [box.left + box.width / 3, cy],
    [box.left + (2 * box.width) / 3, cy],
    [cx, box.top + box.height / 3],
    [cx, box.top + (2 * box.height) / 3],
  ];
  const first = new Map<Element, number>();
  for (const [x, y] of points) {
    const top = layout
      .topAt(x, y)
      .find((el) => !el.closest('tripwire-root') && !el.hasAttribute('data-tripwire'));
    if (top) first.set(top, (first.get(top) ?? 0) + 1);
  }
  for (const [layer, hits] of first) {
    if (hits < 3 || layer === player || player.contains(layer) || layer.contains(player)) continue;
    const covers = overlap(layout.boxOf(layer), box) / (box.width * box.height);
    if (covers < 0.7) continue;
    const cs = view.getComputedStyle(layer);
    const opacity = parseFloat(cs.opacity);
    const clear =
      /^(|transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor) &&
      /^(|none)$/.test(cs.backgroundImage) &&
      layer.textContent.trim() === '' &&
      !layer.querySelector('img, svg, video, canvas, iframe');
    if (!(opacity < 0.1) && !clear) continue;
    const link = layer.closest('a[href]');
    const site = link ? siteOf(link.getAttribute('href') ?? '', doc.baseURI) : null;
    const away = site !== null && site !== splitHost(pageHost.replace(/^www\./, '')).domain;
    const takes = layer.hasAttribute('onclick') || cs.cursor === 'pointer';
    if (!away && !(takes && layer.parentElement !== player.parentElement)) continue;
    const seen = opacity < 0.1 ? `opacity ${String(opacity)}` : 'see-through';
    return [
      {
        id: nextId(),
        pattern: 'disguised_ads',
        text: 'An invisible element covers the video player',
        context: getContext(player),
        evidence: [
          `PROOF: click-layer — covers ${String(Math.round(covers * 100))}% of the player, ${seen}, ${away ? `links to ${site}` : 'takes the click'}`,
        ],
        proof: true,
        heuristicScore: 0.9,
        // The player is what the visitor sees; the layer itself cannot be lit.
        el: player,
      },
    ];
  }
  return [];
}

/** Words that promise the film: on a link to another site they are a control in name only. */
const CONTROL_WORDS =
  /^(play|play now|watch now|watch in hd|watch hd|download|download hd|download now|stream in hd|continue to video|skip ad)$/i;
/** Places an honest "Download" or "Watch now" leads: the app stores. */
const STORES = new Set(['play.google.com', 'apps.apple.com', 'apps.microsoft.com']);

/** Links dressed as the player's controls that lead to another site. One per link. */
export function detectFakeControls(
  doc: Document,
  player: Element | null,
  pageHost: string,
  shown: Shown = isShown,
  rectOf: RectOf = rect,
): Candidate[] {
  const own = splitHost(pageHost.replace(/^www\./, '')).domain;
  const out: Candidate[] = [];
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    if (a.closest('tripwire-root') || player?.contains(a) || !shown(a)) continue;
    let host = '';
    try {
      const url = new URL(a.getAttribute('href') ?? '', doc.baseURI);
      if (!/^https?:$/.test(url.protocol)) continue;
      host = url.hostname.replace(/^www\./, '');
    } catch {
      continue;
    }
    const site = splitHost(host).domain;
    if (site === own || STORES.has(host) || ownSite(host)) continue;
    const said = a.textContent.trim() === '' ? (a.getAttribute('aria-label') ?? '') : a.textContent;
    const words = said.replace(/\s+/g, ' ').trim();
    const picture = a.querySelector('img, svg');
    const label = picture
      ? `${picture.getAttribute('alt') ?? ''} ${picture.getAttribute('class') ?? ''} ${picture.getAttribute('aria-label') ?? ''}`
      : '';
    // [Ember, 8 Dec 2026] Live test: Pluto TV's "Get it on Google Play" badge, behind an
    // app link of its own, was read as a drawn Play button. A store badge is not one.
    const drawn =
      words === '' &&
      picture !== null &&
      rectOf(picture).width >= 48 &&
      /play/i.test(label) &&
      !/google play|app store/i.test(label);
    if (!CONTROL_WORDS.test(words) && !drawn) continue;
    out.push({
      id: nextId(),
      pattern: 'disguised_ads',
      text: words || 'A play button',
      context: getContext(a),
      evidence: [`PROOF: fake-control=${words || 'a play button'} → ${site}`],
      proof: true,
      heuristicScore: 0.85,
      el: a,
    });
  }
  return out;
}

// ── Adverts before the click (Ember, 8 Dec 2026) ─────────────────────────────
// Sir's field test: on a free film page he pressed the player and an advert opened;
// Tripwire had said nothing. An advert opened from script cannot be seen before the
// press, and Tripwire presses nothing. What can be measured is how the page is built:
// the player belongs to another site, the same film is offered from several "servers",
// or the page calls itself free to watch online. On a free page at an address Tripwire
// does not know, any of those is said before the press, with what was measured.

const SERVER_WORD = /^(?:server\b|mirror\b)|\bserver\s*\d/i;
const FREE_CLAIM = /\b(online free|free online|watch free|free movies?|full movie)\b/i;

export function advertNote(
  doc: Document,
  player: Element | null,
  pageHost: string,
  shown: Shown = isShown,
): SafetyNote | null {
  const own = splitHost(pageHost.replace(/^www\./, '')).domain;
  const reasons: string[] = [];
  const frame = player?.matches('iframe') ? player : (player?.querySelector('iframe') ?? null);
  const from = frame ? siteOf(frame.getAttribute('src') ?? '', doc.baseURI) : null;
  if (from && from !== own && !ownSite(from))
    reasons.push(`the player belongs to another site, ${from}, and Tripwire cannot read inside it`);
  const named = Array.from(doc.querySelectorAll('a, button, li, [role="button"]')).filter(
    (el) =>
      !el.closest('tripwire-root') &&
      el.textContent.length <= 40 &&
      SERVER_WORD.test(el.textContent.trim()) &&
      shown(el),
  );
  // One server, one count: a list item and the button inside it are the same one.
  const servers = named.filter((el) => !named.some((o) => o !== el && el.contains(o)));
  if (servers.length >= 2)
    reasons.push(`the same film is offered from ${String(servers.length)} servers`);
  const heads = Array.from(doc.querySelectorAll('h1, h2'))
    .filter((h) => shown(h))
    .map((h) => h.textContent)
    .join(' ');
  const claim = FREE_CLAIM.exec(`${doc.title} ${heads}`)?.[0];
  if (claim) reasons.push(`it calls itself "${claim.toLowerCase()}"`);
  if (reasons.length === 0) return null;
  return {
    id: 'site-ads-likely',
    level: 'caution',
    // Sir's second test: on the site's front page, with no player yet, a press on a
    // film's picture opened a casino. The page is said as it is: with or without a player.
    title: `A press on ${player ? 'the player' : 'this page'} may open an advert`,
    line: `Measured: the page asks nothing to watch, its address is not a service Tripwire knows, and ${reasons.join('; ')}. Pages built this way are paid for by adverts, and some open in a new window on the first press. Close it; install and allow nothing.`,
    els: player ? [player] : [],
  };
}

// ── The frauds (Step 5) ──────────────────────────────────────────────────────
// Read from words the visitor can see, each note pointing at the place it was read.

const FREE_WORDS = /\b(free account|free registration|free sign[- ]?up|no charge)\b/i;
const FRAUDS: { id: string; re: RegExp; title: string; line: string }[] = [
  {
    id: 'site-fake-update',
    re: /\bupdate (?:your )?(?:video |flash |media )?player\b|\binstall (?:the |our |a )?(?:codec|plugin|extension) to (?:watch|play|continue)\b|\byour (?:browser|player) is out of date\b/i,
    title: 'Asks you to install something to watch',
    line: 'A film plays in the browser. A page that asks for a player, a codec or an extension is not offering one.',
  },
  {
    id: 'site-allow-bait',
    re: /\b(?:click|press|tap) ["'“‘]?allow["'”’]? (?:to|if) (?:continue|watch|play|prove|verify|confirm)\b|\ballow notifications to (?:continue|watch|play)\b/i,
    title: 'Asks you to press Allow to keep watching',
    line: 'That button lets the site send adverts to your screen at any time. Watching does not need it.',
  },
  {
    id: 'site-fake-alarm',
    re: /\byour (?:device|computer|phone|pc|iphone|mac) (?:is|may be|has been) infected\b|\b\d+ virus(?:es)? (?:found|detected)\b|\b(?:system|security) (?:alert|warning)[:!]/i,
    title: 'Shows a virus warning',
    line: 'A web page cannot scan your device. Close it; install nothing it offers.',
  },
];

export function streamFrauds(
  doc: Document,
  cost: StreamCost,
  shown: Shown = isShown,
): SafetyNote[] {
  const texts = shownTexts(doc, shown);
  const notes: SafetyNote[] = [];
  const cards = cardFields(doc).filter((f) => !hiddenByMarkup(f) && shown(f));
  if (cards.length > 0 && (cost === 'free' || texts.some((t) => FREE_WORDS.test(t.text))))
    notes.push({
      id: 'pay-free-card',
      level: 'warning',
      title: 'Says it is free and asks for a card',
      line: 'A free account does not need a card number. This is how unwanted subscriptions start.',
      els: cards.slice(0, 3),
    });
  for (const f of FRAUDS) {
    const els = texts.filter((t) => f.re.test(t.text)).map((t) => t.el);
    if (els.length > 0)
      notes.push({
        id: f.id,
        level: 'warning',
        title: f.title,
        line: f.line,
        els: els.slice(0, 3),
      });
  }
  return notes;
}

// ── Where the links go (Step 6) ──────────────────────────────────────────────
// Counted on the device. The destinations are never sent anywhere.

/** Services whose links hide where they lead. */
const SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  'cutt.ly',
  'ouo.io',
  'shorte.st',
  'adf.ly',
  'linkvertise.com',
]);

/** The other sites this page's shown links lead to, most linked first.
 *  [Ember, 10 Dec 2026] Audit: no cap here; a cut at eight hid a ninth site's short link. */
export function outboundLinks(
  doc: Document,
  pageHost: string,
  shown: Shown = isShown,
): { domain: string; count: number; els: Element[] }[] {
  const own = splitHost(pageHost.replace(/^www\./, '')).domain;
  const sites = new Map<string, Element[]>();
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    if (a.closest('tripwire-root') || !shown(a)) continue;
    const site = siteOf(a.getAttribute('href') ?? '', doc.baseURI);
    if (!site || site === own) continue;
    sites.set(site, [...(sites.get(site) ?? []), a]);
  }
  return [...sites]
    .map(([domain, els]) => ({ domain, count: els.length, els }))
    .sort((a, b) => b.count - a.count);
}

/** Two notes on a streaming page: links beside the player (within 400 px above or
 *  below it) that lead to three or more other sites, and links that go through a
 *  service which hides the destination. */
export function linkNotes(
  doc: Document,
  player: Element | null,
  pageHost: string,
  shown: Shown = isShown,
  boxOf: (el: Element) => { top: number; height: number } = (el) => el.getBoundingClientRect(),
): SafetyNote[] {
  const notes: SafetyNote[] = [];
  const all = outboundLinks(doc, pageHost, shown);
  if (player) {
    const p = boxOf(player);
    const near = (el: Element): boolean => {
      const b = boxOf(el);
      return b.top + b.height >= p.top - 400 && b.top <= p.top + p.height + 400;
    };
    const beside = all
      .map((s) => ({ ...s, els: s.els.filter((el) => !player.contains(el) && near(el)) }))
      .filter((s) => s.els.length > 0);
    const links = beside.flatMap((s) => s.els);
    if (beside.length >= 3)
      notes.push({
        id: 'site-links-out',
        level: 'caution',
        title: `${String(links.length)} links beside the player lead to ${String(beside.length)} other sites`,
        line: `${beside
          .slice(0, 3)
          .map((s) => s.domain)
          .join(
            ', ',
          )}${beside.length > 3 ? ' and others' : ''}. Look at where a link goes before you press it.`,
        els: links.slice(0, 12),
      });
  }
  const hidden = all.filter((s) => SHORTENERS.has(s.domain)).flatMap((s) => s.els);
  if (hidden.length > 0)
    notes.push({
      id: 'site-shortener',
      level: 'caution',
      title: `${String(hidden.length)} ${hidden.length === 1 ? 'link hides' : 'links hide'} where ${hidden.length === 1 ? 'it goes' : 'they go'}`,
      line: 'These go through a service that shows a short address in place of the real one. Tripwire does not open them to find out.',
      els: hidden.slice(0, 12),
    });
  return notes;
}
