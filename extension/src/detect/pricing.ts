// Tripwire – pricing.ts
// [Ember, 30 Nov 2026] Prices that are not what they say (Sir's order, after the field
// test: a perfume listed "from" the price of its deodorant). Two outputs:
//   • Deals: "Buy 2, get 1 free", "3 for $10", "2nd half price", "Spend $50, save $10",
//     teaser and trial prices. Not tricks in themselves, so they never touch the Trust
//     Score; Tripwire works out what each way of buying really costs.
//   • Price catches (pattern price_bait), each proven by arithmetic on the page:
//     a multi-buy that saves nothing, a "from" price that belongs to a different item,
//     a price that only holds after a rebate, a price whose conditions sit in a footnote.
// Everything here is plain text maths on the device; nothing leaves the page.
import type { Candidate } from '../types.js';
import { getContext, getDoc, getDocRoot, trimText } from './utils.js';

// ── Money ───────────────────────────────────────────────────────────────────

const CUR = String.raw`(?:CA\$|C\$|US\$|A\$|AU\$|NZ\$|\$|£|€|¥|₹)`;
const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;
/** One amount: "$12", "CA$1,299.00", "€12,99", "12,99 €". */
const MONEY_SRC = String.raw`(?:${CUR}\s?${NUM}|${NUM}\s?€)`;
const MONEY_G = new RegExp(MONEY_SRC, 'g');

export interface Money {
  value: number;
  symbol: string;
}

export function parseMoney(raw: string): Money | null {
  const m = new RegExp(`^\\s*(?:(${CUR})\\s?(${NUM})|(${NUM})\\s?(€))`).exec(raw);
  if (!m) return null;
  const symbol = m[1] ?? m[4] ?? '$';
  const digits = m[2] ?? m[3] ?? '';
  let n: string;
  if (digits.includes('.')) n = digits.replace(/,/g, '');
  else if (/,\d{1,2}$/.test(digits)) n = digits.replace(',', '.');
  else n = digits.replace(/,/g, '');
  const value = Number(n);
  return Number.isFinite(value) ? { value, symbol } : null;
}

export function moneyIn(text: string): Money[] {
  return (text.match(MONEY_G) ?? []).map(parseMoney).filter((m): m is Money => m !== null);
}

export function fmt(value: number, symbol: string): string {
  return `${symbol}${value.toFixed(2)}`;
}

const WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  fourteen: 14,
  thirty: 30,
};
const COUNT = String.raw`(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)`;

function count(word: string | undefined): number {
  if (!word) return NaN;
  const w = word.toLowerCase();
  return WORDS[w] ?? Number(w);
}

const pct = (x: number): string => `${String(Math.round(x * 100))}%`;
const norm = (t: string): string => t.replace(/\s+/g, ' ').trim();

// ── Deal grammar ────────────────────────────────────────────────────────────

/** A deal as written, before any maths. */
export type DealTerms =
  | { kind: 'bxgy'; buy: number; get: number; off: number } // off: share of the extra items' price taken off (1 = free)
  | { kind: 'nfor'; n: number; price: Money }
  | { kind: 'pctN'; off: number; n: number }
  | { kind: 'spend'; spend: Money; save: Money }
  | { kind: 'teaser'; now: Money; months: number; then: Money }
  | { kind: 'trial'; days: number; then: Money }
  | { kind: 'rebate'; shown: Money; rebate: Money | null };

const BXGY = new RegExp(
  String.raw`\bbuy\s+${COUNT}\s*(?:,|and|&)?\s*get\s+${COUNT}(?:\s+(?:more|extra|item|items))?\s+(free|for free|at no (?:extra )?cost|half[- ]price|(\d{1,2})\s*%\s*off)`,
  'i',
);
const BOGO = /\bBOGOF?\b|\bbuy one,? get one\b(?!\s+(?:\d|half|at))/i;
const B2G1 = /\bB(\d)G(\d)\b/;
const HALF_SECOND =
  /\b(?:2nd|second)\s+(?:one|item|pair|unit)?\s*(?:is\s+)?(half[- ]price|(\d{1,2})\s*%\s*off)/i;
const NFOR = new RegExp(String.raw`\b${COUNT}(?:\s+for|\s*/)\s*(${MONEY_SRC})`, 'i');
const PCT_N = new RegExp(
  String.raw`\b(\d{1,2})\s*%\s*off\s+(?:when you buy|on|if you buy|with)\s+${COUNT}\s*(?:or more|\+)|\bbuy\s+${COUNT}\s*(?:or more|\+)?,?\s*(?:and\s+)?(?:save|get)\s+(\d{1,2})\s*%`,
  'i',
);
const SPEND = new RegExp(
  String.raw`\bspend\s+(${MONEY_SRC})\s*(?:or more)?,?\s*(?:and\s+)?(?:save|get)\s+(${MONEY_SRC})(?:\s*off)?|\b(?:save|get)\s+(${MONEY_SRC})\s*off\s+(?:when you spend|orders? (?:of|over))\s+(${MONEY_SRC})`,
  'i',
);
const TEASER = new RegExp(
  String.raw`(${MONEY_SRC})\s*(?:/\s*|per\s+|a\s+)?(?:mo|month)\b[^$£€]{0,40}?\b(?:for\s+(?:the\s+)?(?:first\s+)?${COUNT}\s+months?|for\s+(?:the\s+)?first\s+month)\b[^$£€]{0,30}?\bthen\s+(${MONEY_SRC})`,
  'i',
);
const TRIAL = new RegExp(
  String.raw`\bfree\b[^$£€.]{0,30}?\b(\d+|seven|fourteen|thirty)[- ](days?|weeks?|months?)\b[^$£€]{0,40}?\bthen\s+(${MONEY_SRC})`,
  'i',
);
const REBATE = new RegExp(
  String.raw`(${MONEY_SRC})\s*(?:\*\s*)?(?:after|with|less)\s+(?:an?\s+|the\s+)?(?:(${MONEY_SRC})\s+)?(?:mail-?in\s+|instant\s+)?rebates?`,
  'i',
);

/** Reads a deal from one short text, or null. */
export function parseDeal(raw: string): DealTerms | null {
  const text = norm(raw);
  let m = REBATE.exec(text);
  if (m) {
    const shown = parseMoney(m[1] ?? '');
    if (shown) return { kind: 'rebate', shown, rebate: m[2] ? parseMoney(m[2]) : null };
  }
  m = TEASER.exec(text);
  if (m) {
    const now = parseMoney(m[1] ?? '');
    const then = parseMoney(m[3] ?? '');
    const months = m[2] ? count(m[2]) : 1;
    if (now && then && months > 0) return { kind: 'teaser', now, months, then };
  }
  m = TRIAL.exec(text);
  if (m) {
    const then = parseMoney(m[3] ?? '');
    const n = count(m[1]);
    const unit = (m[2] ?? '').toLowerCase();
    const days = unit.startsWith('week') ? n * 7 : unit.startsWith('month') ? n * 30 : n;
    if (then && days > 0) return { kind: 'trial', days, then };
  }
  m = BXGY.exec(text);
  if (m) {
    const buy = count(m[1]);
    const get = count(m[2]);
    const how = (m[3] ?? '').toLowerCase();
    const off = how.startsWith('half') ? 0.5 : m[4] ? Number(m[4]) / 100 : 1;
    if (buy > 0 && get > 0) return { kind: 'bxgy', buy, get, off };
  }
  m = B2G1.exec(text);
  if (m) return { kind: 'bxgy', buy: Number(m[1]), get: Number(m[2]), off: 1 };
  if (BOGO.test(text)) return { kind: 'bxgy', buy: 1, get: 1, off: 1 };
  m = HALF_SECOND.exec(text);
  if (m) return { kind: 'bxgy', buy: 1, get: 1, off: m[2] ? Number(m[2]) / 100 : 0.5 };
  m = SPEND.exec(text);
  if (m) {
    const spend = parseMoney(m[1] ?? m[4] ?? '');
    const save = parseMoney(m[2] ?? m[3] ?? '');
    if (spend && save && save.value < spend.value) return { kind: 'spend', spend, save };
  }
  m = PCT_N.exec(text);
  if (m) {
    const off = Number(m[1] ?? m[4]) / 100;
    const n = count(m[2] ?? m[3]);
    if (off > 0 && n > 1) return { kind: 'pctN', off, n };
  }
  m = NFOR.exec(text);
  if (m) {
    const n = count(m[1]);
    const price = parseMoney(m[2] ?? '');
    if (price && n > 1 && n <= 50) return { kind: 'nfor', n, price };
  }
  return null;
}

// ── Deal maths ──────────────────────────────────────────────────────────────

export interface DealMaths {
  /** What buying this way really costs, in one or two plain sentences. */
  maths: string;
  /** Set when the arithmetic shows the deal is a catch: a PROOF evidence line. */
  proof?: string;
}

/** Works out a deal. `unit` is the item's single price when the page shows it. */
export function dealMaths(d: DealTerms, unit: Money | null): DealMaths {
  switch (d.kind) {
    case 'bxgy': {
      const take = d.buy + d.get;
      const share = (d.buy + d.get * (1 - d.off)) / take; // what you pay per item, as a share
      const saving = 1 - share;
      const extra = d.off === 1 ? 'free' : `${pct(d.off)} off`;
      if (unit) {
        const total = unit.value * take * share;
        return {
          maths:
            `Take ${String(take)}, pay ${fmt(total, unit.symbol)}: ${fmt(total / take, unit.symbol)} each, ${pct(saving)} off. ` +
            `Buy ${String(d.buy)} or fewer and nothing comes ${extra}.`,
        };
      }
      return {
        maths: `${pct(saving)} off each, but only if you take all ${String(take)}. Buy ${String(d.buy)} or fewer and you save nothing.`,
      };
    }
    case 'nfor': {
      const each = d.price.value / d.n;
      if (!unit) {
        return {
          maths: `${fmt(each, d.price.symbol)} each, only when you buy ${String(d.n)}. Check the single price first.`,
        };
      }
      if (each >= unit.value - 0.005) {
        return {
          maths: `${String(d.n)} for ${fmt(d.price.value, d.price.symbol)} is ${fmt(each, d.price.symbol)} each; one on its own is ${fmt(unit.value, unit.symbol)}. No saving.`,
          proof: `PROOF: multibuy-no-saving — ${String(d.n)} for ${fmt(d.price.value, d.price.symbol)} is ${fmt(each, d.price.symbol)} each; single price ${fmt(unit.value, unit.symbol)}`,
        };
      }
      return {
        maths: `${fmt(each, d.price.symbol)} each against ${fmt(unit.value, unit.symbol)} for one: ${pct(1 - each / unit.value)} off, only if you buy ${String(d.n)}.`,
      };
    }
    case 'pctN':
      return {
        maths: unit
          ? `${String(d.n)} cost ${fmt(unit.value * d.n * (1 - d.off), unit.symbol)} instead of ${fmt(unit.value * d.n, unit.symbol)}. Buy fewer than ${String(d.n)} and you pay full price.`
          : `${pct(d.off)} off only when you buy ${String(d.n)} or more. Fewer, and you pay full price.`,
      };
    case 'spend': {
      const best = d.save.value / d.spend.value;
      const short =
        unit && unit.value < d.spend.value
          ? ` This item alone is ${fmt(unit.value, unit.symbol)}, ${fmt(d.spend.value - unit.value, d.spend.symbol)} short.`
          : '';
      return {
        maths: `${fmt(d.save.value, d.save.symbol)} off only once you spend ${fmt(d.spend.value, d.spend.symbol)}: at best ${pct(best)} off.${short}`,
      };
    }
    case 'teaser': {
      const year = d.now.value * Math.min(12, d.months) + d.then.value * Math.max(0, 12 - d.months);
      return {
        maths: `${fmt(d.now.value, d.now.symbol)} a month for ${String(d.months)} ${d.months === 1 ? 'month' : 'months'}, then ${fmt(d.then.value, d.then.symbol)}: ${fmt(year, d.then.symbol)} over the first year.`,
      };
    }
    case 'trial':
      return {
        maths: `Free for ${String(d.days)} days, then ${fmt(d.then.value, d.then.symbol)} is charged unless you cancel first.`,
      };
    case 'rebate': {
      const pay = d.rebate ? d.shown.value + d.rebate.value : null;
      const maths =
        pay !== null && d.rebate
          ? `You pay ${fmt(pay, d.shown.symbol)} at checkout. ${fmt(d.rebate.value, d.rebate.symbol)} comes back later, only if the rebate is claimed and approved.`
          : `The price shown is after a rebate: you pay more at checkout and claim the difference back later.`;
      const proof =
        pay !== null && d.rebate
          ? `PROOF: price-after-rebate — shows ${fmt(d.shown.value, d.shown.symbol)}, checkout ${fmt(pay, d.shown.symbol)} before a ${fmt(d.rebate.value, d.rebate.symbol)} rebate`
          : `PROOF: price-after-rebate — shows ${fmt(d.shown.value, d.shown.symbol)} after a rebate`;
      return { maths, proof };
    }
  }
}

// ── Finding deals on the page ──────────────────────────────────────────────

export interface Deal {
  id: string;
  /** The deal as the site wrote it, ≤ 120 chars. */
  text: string;
  maths: string;
  el: Element;
}

const DEAL_HINT = /\b(buy|bogo|b\dg\d|for|2nd|second|spend|save|then|rebate|% off)\b|\/\s*[$£€]/i;
const MAX_DEAL_TEXT = 220;
const UNSEEN = 'script, style, noscript, template, head, select';

/** The smallest element (up to 3 levels above a text node) whose text reads as a deal. */
function dealElements(root: Document | Element): Element[] {
  const doc = getDoc(root);
  const walker = doc.createTreeWalker(getDocRoot(root), NodeFilter.SHOW_TEXT, null);
  const out: Element[] = [];
  const seen = new Set<Element>();
  let node: Node | null;
  while ((node = walker.nextNode()) !== null) {
    let el = node.parentElement;
    if (!el || el.closest(UNSEEN)) continue;
    for (let up = 0; el && up < 4; up++, el = el.parentElement) {
      const text = el.textContent;
      if (text.length > MAX_DEAL_TEXT) break;
      if (!DEAL_HINT.test(text)) continue;
      if (parseDeal(text) === null) continue;
      if (!seen.has(el)) {
        seen.add(el);
        out.push(el);
      }
      break;
    }
  }
  // Innermost only: a wrapper repeating its child's deal is the same deal.
  return out.filter((el) => !out.some((o) => o !== el && el.contains(o)));
}

const PRICE_SEL = '[itemprop="price"], [data-price], [class*="price" i]';

function priceOf(p: Element): Money | null {
  const shown = moneyIn(p.textContent);
  if (shown.length === 1 && shown[0]) return shown[0];
  const attr = p.getAttribute('content') ?? p.getAttribute('data-price');
  return attr && /^\d+(\.\d+)?$/.test(attr) ? { value: Number(attr), symbol: '$' } : null;
}

/** The single-item price for a deal: the one price in the deal's own card. Where the
 *  nearest block holds several different prices (a shop-wide banner), there is no
 *  single item, so none is guessed. */
export function unitPriceNear(el: Element): Money | null {
  let at: Element | null = el.parentElement;
  for (let up = 0; at && up < 4; up++, at = at.parentElement) {
    const found = Array.from(at.querySelectorAll(PRICE_SEL))
      .filter((p) => !el.contains(p) && !p.contains(el))
      .filter((p) => !Array.from(p.children).some((c) => c.matches(PRICE_SEL)))
      .map(priceOf)
      .filter((m): m is Money => m !== null);
    const values = new Set(found.map((m) => m.value));
    if (values.size === 1 && found[0]) return found[0];
    if (values.size > 1) return null;
  }
  return null;
}

let dealCounter = 0;

/** Every deal on the page, with its maths; and the price catches the maths proved. */
export function findDeals(root: Document | Element): { deals: Deal[]; catches: Candidate[] } {
  const deals: Deal[] = [];
  const catches: Candidate[] = [];
  const seenText = new Set<string>();
  for (const el of dealElements(root)) {
    const text = norm(el.textContent).slice(0, 120);
    const terms = parseDeal(text);
    if (!terms) continue;
    // A spend threshold is shop-wide: no single item's price applies to it.
    const unit =
      terms.kind === 'nfor' || terms.kind === 'bxgy' || terms.kind === 'pctN'
        ? unitPriceNear(el)
        : null;
    const { maths, proof } = dealMaths(terms, unit);
    const key = text.toLowerCase();
    if (seenText.has(key)) continue; // the same banner repeated down the page
    seenText.add(key);
    deals.push({ id: `d${String(++dealCounter)}`, text, maths, el });
    if (proof) {
      catches.push({
        id: `p${String(dealCounter)}`,
        pattern: 'price_bait',
        text: trimText(el),
        context: getContext(el),
        evidence: [proof],
        proof: true,
        heuristicScore: 0.8,
        el,
      });
    }
  }
  return { deals, catches };
}

// ── "From" prices set by another item ───────────────────────────────────────

/** Words that make a variant a different, cheaper thing than the product named. */
const OTHER_ITEM =
  /\b(deodorant|deo|anti-?perspirant|after[- ]?shave|shower gel|body (?:wash|lotion|cream|mist|spray|oil)|hair mist|soap|room spray|candle|samples?|vials?|decant|tester)\b|\b(?:case|box|strap|stand|cover|charger|cable|manual|photo|picture|parts?|accessor(?:y|ies))\s+only\b|\b(?:empty box|for parts)\b/i;
const FROM_PRICE = new RegExp(
  String.raw`\b(?:from|starting (?:at|from)|starts at|as low as)\s*:?\s*(${MONEY_SRC})`,
  'i',
);
const VARIANT_SCOPE =
  'select, form, fieldset, [role="radiogroup"], [role="listbox"], [class*="variant" i], [class*="swatch" i], [class*="option" i], [data-variant], [data-option]';
const BUY_WORDS =
  /^(add to (cart|bag|basket)|buy( it)? now|from|was|now|sale|save|price|regular price|subtotal|total)\b/i;

interface Variant {
  name: string;
  price: Money;
  el: Element;
}

/** Variants offered with their own price ("Deodorant 75ml – $12.00"). */
export function readVariants(root: Document | Element): Variant[] {
  const doc = getDoc(root);
  const out: Variant[] = [];
  const seen = new Set<string>();
  const els = Array.from(
    doc.querySelectorAll('option, [role="radio"], [role="option"], label, li, button'),
  ).filter((el) => el.closest(VARIANT_SCOPE) !== null && getDocRoot(root).contains(el));
  for (const el of els) {
    const text = norm(el.textContent);
    if (text.length < 3 || text.length > 120) continue;
    const prices = moneyIn(text);
    if (prices.length !== 1 || !prices[0]) continue;
    const name = norm(text.replace(MONEY_G, ' ').replace(/[–—\-|:·(),]+/g, ' '));
    if (!/[a-z]{3}/i.test(name) || BUY_WORDS.test(name)) continue;
    const key = `${name.toLowerCase()}|${String(prices[0].value)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, price: prices[0], el });
  }
  // A <label> wrapping an <input> and its text, and the <li> around it: keep the innermost.
  return out.filter(
    (v) => !out.some((o) => o !== v && v.el.contains(o.el) && o.price.value === v.price.value),
  );
}

/** Prices shown outside the variant picker: the headline price or a "from" line. */
function headlinePrices(doc: Document): { el: Element; price: Money; from: boolean }[] {
  const out: { el: Element; price: Money; from: boolean }[] = [];
  for (const el of Array.from(doc.querySelectorAll(`${PRICE_SEL}, p, span, div, strong, b`))) {
    if (el.closest(VARIANT_SCOPE) || el.closest(UNSEEN)) continue;
    const text = norm(el.textContent);
    if (text.length === 0 || text.length > 80) continue;
    if (Array.from(el.children).some((c) => norm(c.textContent) === text)) continue; // a wrapper
    const from = FROM_PRICE.exec(text);
    const price = from
      ? parseMoney(from[1] ?? '')
      : moneyIn(text).length === 1
        ? moneyIn(text)[0]
        : null;
    if (price) out.push({ el, price, from: from !== null });
  }
  return out;
}

/** Proves a low price belongs to a different item: the cheapest variant is a
 *  deodorant (or a sample, or "box only") while the product is the perfume, and the
 *  page's headline or "from" price is that cheapest variant's price. */
export function detectFromPriceBait(root: Document | Element): Candidate[] {
  const doc = getDoc(root);
  const h1 = doc.querySelector('h1');
  const title = norm(h1?.textContent ?? '');
  if (!h1 || title === '' || OTHER_ITEM.test(title)) return [];
  // A cart lists different items by design; this is about one product's page.
  if (
    /\b(cart|basket|bag|checkout|order)\b/i.test(
      `${title} ${new URL(doc.URL, 'http://x/').pathname}`,
    )
  )
    return [];
  const product =
    h1.closest('section, article, main, form, [class*="product" i]') ?? h1.parentElement;
  const variants = readVariants(root);
  if (variants.length < 2) return [];
  const cheapest = variants.reduce((a, b) => (b.price.value < a.price.value ? b : a));
  if (!OTHER_ITEM.test(cheapest.name)) return [];
  const real = variants
    .filter((v) => !OTHER_ITEM.test(v.name) && v.price.value > cheapest.price.value)
    .sort((a, b) => a.price.value - b.price.value)[0];
  if (!real) return [];
  const shown = headlinePrices(doc).filter(
    (h) => Math.abs(h.price.value - cheapest.price.value) < 0.005,
  );
  // A "from" line anywhere, or the product's own headline price, beside its title.
  const lead = shown.find((h) => h.from) ?? shown.find((h) => product?.contains(h.el));
  if (!lead) return [];
  const lowest = fmt(cheapest.price.value, cheapest.price.symbol);
  return [
    {
      id: 'pf',
      pattern: 'price_bait',
      text: trimText(lead.el),
      context: title.slice(0, 400),
      evidence: [
        `PROOF: from-price-other-item — ${lowest} is "${cheapest.name.slice(0, 60)}"; "${real.name.slice(0, 60)}" is ${fmt(real.price.value, real.price.symbol)}`,
      ],
      proof: true,
      heuristicScore: 0.8,
      el: lead.el,
    },
  ];
}

// ── Conditions in the small print ───────────────────────────────────────────

const MARKED_PRICE = new RegExp(String.raw`(${MONEY_SRC})\s*([*†‡¹²³])`);
const CONDITION =
  /\b(subscri\w*|members?(hip)?|plan|contract|per month|monthly|code|coupon|trade-?in|rebate|when you buy|minimum|eligible|first (order|month|year)|new customers?|with purchase|activation|auto-?renew\w*|financ\w*|instal+ments?|credit)\b/i;

/** "$0*" with "*With a 24-month plan" in a footnote: the condition is the price. */
export function detectFinePrintPrice(root: Document | Element): Candidate[] {
  const doc = getDoc(root);
  const out: Candidate[] = [];
  const notes = Array.from(doc.querySelectorAll('p, small, li, span, div, footer'))
    .filter((el) => !el.closest(UNSEEN))
    .map((el) => ({ el, text: norm(el.textContent) }))
    .filter((n) => n.text.length >= 12 && n.text.length <= 320);
  const seen = new Set<Element>();
  for (const el of Array.from(doc.querySelectorAll(`${PRICE_SEL}, span, strong, b, p, div`))) {
    if (el.closest(UNSEEN)) continue;
    const text = norm(el.textContent);
    if (text.length > 60) continue;
    if (Array.from(el.children).some((c) => norm(c.textContent) === text)) continue;
    const m = MARKED_PRICE.exec(text);
    if (!m) continue;
    const mark = m[2] ?? '*';
    const note = notes.find(
      (n) => n.el !== el && !n.el.contains(el) && n.text.startsWith(mark) && CONDITION.test(n.text),
    );
    if (!note || seen.has(el)) continue;
    seen.add(el);
    out.push({
      id: 'pc',
      pattern: 'price_bait',
      text,
      context: getContext(el),
      evidence: [
        `PROOF: price-condition — "${(m[1] ?? '').trim()}${mark}": ${note.text.slice(0, 120)}`,
      ],
      proof: true,
      heuristicScore: 0.75,
      el,
    });
  }
  // The card around "$0*" reads the same: keep the price itself.
  return out.filter((c) => !out.some((o) => o !== c && c.el.contains(o.el)));
}

/** All price catches that do not come from a deal's maths. */
export function detectPriceBait(root: Document | Element): Candidate[] {
  return [...detectFromPriceBait(root), ...detectFinePrintPrice(root)];
}
