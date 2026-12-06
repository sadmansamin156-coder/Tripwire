// Tripwire – priceJourney.ts
// [Ember, 1 Dec 2026] The hidden-cost tracker (Sir's order). Follows one purchase
// through a site: the price shown on the product page, the cart total, the checkout
// total, and every line added on top on the way, naming the ones that appear for the
// first time at the end. Kept per site in chrome.storage.session (gone when the browser
// closes), never sent anywhere. A product page starts a new journey.
//
// Never scored: the hidden-fee finding (detect/hiddenCosts.ts + proof/dripPricing.ts)
// already carries the score. This is the picture of where the money went.
import { FEE_RE } from '../detect/hiddenCosts.js';
import { moneyIn } from '../detect/pricing.js';
import { shownPrice } from './dripPricing.js';

export type StepKind = 'product' | 'cart' | 'checkout';

export interface Line {
  label: string;
  amount: number;
}

export interface Step {
  kind: StepKind;
  amount: number;
  symbol: string;
  t: number;
  /** The summary lines beside the total (cart and checkout). */
  lines: Line[];
}

export interface JourneyView {
  steps: { kind: StepKind; label: string; amount: number }[];
  symbol: string;
  /** Last total minus the first price. */
  rise: number;
  /** As a share of the first price, 0.4 = 40 %. */
  share: number;
  /** Lines added on top of the item, in page order. */
  added: { label: string; amount: number; isNew: boolean; fee: boolean }[];
}

const MAX_STEPS = 6;
const STEP_LABEL: Record<StepKind, string> = {
  product: 'Product page',
  cart: 'Cart',
  checkout: 'Checkout',
};
const TOTAL_RE = /^\s*(?:order\s+|grand\s+|estimated\s+)?total\b/i;
const NOT_ADDED = /\b(sub-?total|total|discount|saving|you save|promo|coupon)\b/i;

export function pageKind(href: string, title: string): StepKind | null {
  const s = `${href} ${title}`;
  if (/\b(checkout|payment|order[\s-]*review)\b/i.test(s)) return 'checkout';
  if (/\b(cart|basket|bag)\b/i.test(s)) return 'cart';
  if (/\b(product|item)s?\b|\/dp\/|\/p\//i.test(s)) return 'product';
  return null;
}

function ownText(el: Element): string {
  let t = '';
  for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) t += n.textContent ?? '';
  return t.replace(/\s+/g, ' ').trim();
}

function visible(el: Element): boolean {
  return el.getClientRects().length > 0;
}

/** The last "Total" on the page whose row holds an amount: its row and the amount. */
export function findTotal(
  doc: Document,
  shown: (el: Element) => boolean = visible,
): { row: Element; amount: number; symbol: string } | null {
  let found: { row: Element; amount: number; symbol: string } | null = null;
  for (const el of Array.from(doc.body.querySelectorAll('*'))) {
    const own = ownText(el);
    if (own === '' || own.length > 40 || !TOTAL_RE.test(own) || /sub-?total/i.test(own)) continue;
    if (!shown(el)) continue;
    const inOwn = moneyIn(own);
    const row = inOwn.length > 0 ? el : el.parentElement;
    if (!row) continue;
    const money = inOwn.length > 0 ? inOwn : moneyIn(row.textContent);
    const last = money[money.length - 1];
    if (last) found = { row, amount: last.value, symbol: last.symbol };
  }
  return found;
}

/** The lines listed beside the total: label and amount, one amount each. */
export function summaryLines(totalRow: Element, shown: (el: Element) => boolean = visible): Line[] {
  const box = totalRow.parentElement;
  if (!box) return [];
  const out: Line[] = [];
  for (const child of Array.from(box.children)) {
    if (child === totalRow || !shown(child)) continue;
    const text = child.textContent.replace(/\s+/g, ' ').trim();
    if (text.length > 80) continue;
    const money = moneyIn(text);
    if (money.length !== 1 || !money[0]) continue;
    const label = text
      .replace(/(?:CA\$|C\$|US\$|A\$|AU\$|NZ\$|\$|£|€|¥|₹)\s?[\d.,]+|[\d.,]+\s?€/, '')
      .replace(/^[^\p{L}]+/u, '')
      .replace(/[\s:–-]+$/, '')
      .trim();
    if (label === '') continue;
    out.push({ label, amount: money[0].value });
  }
  return out;
}

/** What this page says the purchase costs now, or null when it says nothing usable. */
export function readStep(
  doc: Document,
  href: string,
  now: number,
  shown: (el: Element) => boolean = visible,
): Step | null {
  const kind = pageKind(href, doc.title);
  if (!kind) return null;
  if (kind === 'product') {
    const amount = shownPrice(doc);
    return amount === null ? null : { kind, amount, symbol: '$', t: now, lines: [] };
  }
  const total = findTotal(doc, shown);
  if (!total) return null;
  return {
    kind,
    amount: total.amount,
    symbol: total.symbol,
    t: now,
    lines: summaryLines(total.row, shown),
  };
}

/** A product page starts again; a page seen again replaces its own step. */
export function nextJourney(prev: Step[], step: Step): Step[] {
  if (step.kind === 'product') return [step];
  if (prev.length === 0) return [];
  const kept = prev.filter((s) => s.kind !== step.kind);
  return [...kept, step].slice(-MAX_STEPS);
}

const tidy = (label: string): string => label.toLowerCase().replace(/\s+/g, ' ');

/** The picture: only from a product page through to a cart or checkout. */
export function journeyView(steps: Step[]): JourneyView | null {
  const first = steps[0];
  const last = steps[steps.length - 1];
  if (!first || !last || steps.length < 2 || first.kind !== 'product' || last.kind === 'product')
    return null;
  const earlier = new Set(steps.slice(0, -1).flatMap((s) => s.lines.map((l) => tidy(l.label))));
  const added = last.lines
    .filter((l) => !NOT_ADDED.test(l.label) && Math.abs(l.amount - first.amount) > 0.005)
    .filter((l) => l.amount > 0)
    .map((l) => ({
      label: l.label,
      amount: l.amount,
      isNew: !earlier.has(tidy(l.label)),
      fee: FEE_RE.test(l.label),
    }));
  const rise = Math.round((last.amount - first.amount) * 100) / 100;
  return {
    steps: steps.map((s) => ({ kind: s.kind, label: STEP_LABEL[s.kind], amount: s.amount })),
    symbol: last.symbol,
    rise,
    share: first.amount > 0 ? rise / first.amount : 0,
    added,
  };
}

/** Reads this page into the site's journey and returns the picture for it. */
export async function applyJourney(
  doc: Document = document,
  now: number = Date.now(),
): Promise<JourneyView | null> {
  const step = readStep(doc, doc.location.href, now);
  if (!step) return null;
  const key = `tripwire_journey_${doc.location.origin}`;
  try {
    const stored = await chrome.storage.session.get(key);
    const prev = Array.isArray(stored[key]) ? (stored[key] as Step[]) : [];
    const next = nextJourney(prev, step);
    await chrome.storage.session.set({ [key]: next });
    return journeyView(next);
  } catch {
    return null;
  }
}
