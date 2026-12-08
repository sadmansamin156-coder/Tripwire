// Tripwire – detect/delivery.ts
// [Ember, 6 Dec 2026] What the page itself promises about delivery and returns: when it
// arrives, what shipping costs, and whether it can go back. Read from text the shopper
// can see, in page order, and stated in a short form. Nothing here is a finding: these
// are the page's own words, put beside what past buyers say they got.
import { fmt, moneyIn } from './pricing.js';
import { hiddenByMarkup } from '../visibility.js';

export type DeliveryPart = 'arrives' | 'shipping' | 'returns';

export interface DeliveryFacts {
  /** e.g. "Arrives 12 to 15 Dec", "Ships in 3 to 5 days". */
  arrives: string | null;
  /** e.g. "Free shipping", "$6.95 shipping". */
  shipping: string | null;
  /** e.g. "Returns within 30 days", "No returns". */
  returns: string | null;
  /** Where each was read, in the order arrives, shipping, returns. */
  els: Element[];
  where: Partial<Record<DeliveryPart, Element>>;
}

const MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?';
const TO = '\\s*(?:to|-|–|and)\\s*';
const DAY = '\\d{1,2}(?:st|nd|rd|th)?';
const DATES = `(?:${DAY}(?:\\s+${MON})?${TO}${DAY}\\s+${MON}|${MON}\\s+${DAY}(?:${TO}(?:${MON}\\s+)?${DAY})?|${DAY}\\s+${MON}|tomorrow|today|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)`;
const BY_DATE = new RegExp(
  `\\b(?:arrives?|arriving|get it|delivery|delivered|estimated delivery)\\b:?\\s*(?:on|by|between)?\\s*(${DATES})`,
  'i',
);
const IN_DAYS = new RegExp(
  `\\b(arrives?|ships?|dispatched|delivered|delivery)\\s+(?:with)?in\\s+(\\d{1,2}(?:${TO}\\d{1,2})?)\\s*(?:business |working )?(day|week)s?\\b`,
  'i',
);

const range = (s: string): string =>
  s
    .replace(/\s*(?:-|–|and)\s*/g, ' to ')
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '');

function arrives(text: string): string | null {
  const date = BY_DATE.exec(text);
  if (date?.[1]) return `Arrives ${range(date[1])}`;
  const days = IN_DAYS.exec(text);
  if (!days) return null;
  const verb = /^(ship|dispatch)/i.test(days[1] ?? '') ? 'Ships' : 'Delivered';
  const n = range(days[2] ?? '');
  return `${verb} in ${n} ${days[3] ?? 'day'}${n === '1' ? '' : 's'}`;
}

function shipping(text: string): string | null {
  const free =
    /\bfree\s+(?:standard\s+|express\s+)?(?:shipping|delivery)\b|\b(?:shipping|delivery):?\s+free\b/i.exec(
      text,
    );
  if (free) {
    // "Free shipping on orders over $50" is not free shipping.
    const over = /\b(?:on\s+)?orders?\s+(?:over|above)\s+(\S+)/i.exec(text.slice(free.index));
    const floor = over ? moneyIn(over[1] ?? '')[0] : undefined;
    return floor ? `Free shipping over ${fmt(floor.value, floor.symbol)}` : 'Free shipping';
  }
  // "Shipping $6.95", "Delivery from £3.99", or "$4.50 delivery": the first with a price.
  const cost = [
    /\b(?:shipping|delivery)(?:\s+(?:from|is|costs?|fee))?:?\s*(\S+)/i,
    /(\S+)\s+(?:shipping|delivery)\b/i,
  ]
    .map((re) => moneyIn(re.exec(text)?.[1] ?? '')[0])
    .find((m) => m !== undefined);
  return cost ? `${fmt(cost.value, cost.symbol)} shipping` : null;
}

function returns(text: string): string | null {
  if (/\bno returns?\b|\bfinal sale\b|\bnon-?refundable\b|\ball sales (?:are )?final\b/i.test(text))
    return 'No returns';
  const days =
    /\breturns?\s+(?:accepted\s+)?within\s+(\d{1,3})\s+days\b/i.exec(text) ??
    /\b(\d{1,3})[- ]day\s+(?:free\s+)?returns?\b/i.exec(text);
  if (days) return `Returns within ${days[1] ?? ''} days`;
  return /\bfree returns?\b/i.test(text) ? 'Free returns' : null;
}

const READ: Record<DeliveryPart, (text: string) => string | null> = { arrives, shipping, returns };
const PARTS: DeliveryPart[] = ['arrives', 'shipping', 'returns'];

/** The first visible statement of each part, in page order. Only short passages are
 *  read (a line or a small block), so a fact is tied to the place that states it. */
export function readDelivery(doc: Document, shown: (el: Element) => boolean): DeliveryFacts {
  const facts: DeliveryFacts = { arrives: null, shipping: null, returns: null, els: [], where: {} };
  for (const el of Array.from(doc.body.querySelectorAll('*'))) {
    if (PARTS.every((p) => facts[p] !== null)) break;
    if (el.matches('script, style, noscript, select, option, input, textarea')) continue;
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (text.length < 8 || text.length > 160) continue;
    if (hiddenByMarkup(el) || !shown(el)) continue;
    for (const part of PARTS) {
      if (facts[part] !== null) continue;
      const said = READ[part](text);
      if (said === null) continue;
      facts[part] = said;
      facts.where[part] = el;
    }
  }
  facts.els = PARTS.flatMap((p) => facts.where[p] ?? []);
  return facts;
}

/** When the page promises a number of days and buyers state longer: the two, side by
 *  side. Null when the page gives no day count or no buyer states a longer one. */
export function deliveryGap(promise: string | null, buyerDays: number[]): string | null {
  const m = /\bin (\d+)(?: to (\d+))? (day|week)s?$/.exec(promise ?? '');
  if (!m || buyerDays.length === 0) return null;
  const promised = Number(m[2] ?? m[1]) * (m[3] === 'week' ? 7 : 1);
  const min = Math.min(...buyerDays);
  const max = Math.max(...buyerDays);
  if (max <= promised) return null;
  return `The page says "${promise ?? ''}"; buyers who gave a time say ${min === max ? String(min) : `${String(min)} to ${String(max)}`} days.`;
}

/** [Ember, 8 Dec 2026] Sir's order: the buyer should not hunt. When the page does not
 *  state a delivery date, the shipping cost or the returns policy, this is the shop's
 *  own link to the page that does, so one press takes the buyer to it. */
export function policyLinks(
  doc: Document,
  shown: (el: Element) => boolean,
): Partial<Record<DeliveryPart, Element>> {
  const found: Partial<Record<DeliveryPart, Element>> = {};
  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const text = `${a.textContent} ${(a.getAttribute('href') ?? '').replace(/[-_/]/g, ' ')}`;
    if (text.length > 200 || !shown(a)) continue;
    if (!found.returns && /\b(returns?|refunds?|exchanges?)\b/i.test(text)) found.returns = a;
    if (!found.shipping && /\b(shipping|delivery)\b/i.test(text)) found.shipping = a;
  }
  if (found.shipping) found.arrives = found.shipping;
  return found;
}
