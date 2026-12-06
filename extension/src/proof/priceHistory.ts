// Tripwire – proof/priceHistory.ts
// [Ember, 1 Dec 2026] Price history (Sir's order, 1 Dec 2026). Each product page keeps
// the price it showed and when, on this device only (chrome.storage.local, covered by
// "Remember across visits" and cleared by "Forget"). On a later visit the panel can say
// "the sale price has been $49 since 3 Dec": a sale that never ends is the usual price,
// which takes the sting out of its countdown.
import type { SafetyNote } from '../detect/siteCheck.js';

export const PRICE_PREFIX = 'tripwire_price_';
const MAX_POINTS = 20;
const MAX_PAGES = 60;
/** A reading this soon after the last one at the same price adds nothing. */
const SAME_READING_MS = 6 * 3_600_000;
const DAY = 86_400_000;

export interface PricePoint {
  /** Price shown. */
  p: number;
  /** When, ms since the epoch. */
  t: number;
}

export type PriceBook = Record<string, PricePoint[]>;

/** Adds a reading: kept when the price changed or enough time has passed. */
export function addPrice(list: PricePoint[], point: PricePoint): PricePoint[] {
  const last = list[list.length - 1];
  if (last && Math.abs(last.p - point.p) < 0.005 && point.t - last.t < SAME_READING_MS) return list;
  return [...list, point].slice(-MAX_POINTS);
}

/** Keeps the pages seen most recently, at most MAX_PAGES. */
export function trimBook(book: PriceBook): PriceBook {
  const entries = Object.entries(book);
  if (entries.length <= MAX_PAGES) return book;
  entries.sort((a, b) => (b[1][b[1].length - 1]?.t ?? 0) - (a[1][a[1].length - 1]?.t ?? 0));
  return Object.fromEntries(entries.slice(0, MAX_PAGES));
}

const SALE_WORDS =
  /\b(sale|on sale|% off|percent off|discount|limited time|today only|ends (in|soon|today|tonight)|deal of the day|flash sale|was \$|special offer|price drop|save \$)/i;

function day(t: number): string {
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function money(v: number): string {
  return `$${v.toFixed(2)}`;
}

/** The note for this product's readings, or null below a day of history. */
export function priceNote(points: PricePoint[], saleClaim: boolean): SafetyNote | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || points.length < 2 || last.t - first.t < DAY) return null;
  const same = points.every((p) => Math.abs(p.p - first.p) < 0.005);
  if (same) {
    return {
      id: 'price-history',
      level: saleClaim ? 'caution' : 'info',
      title: saleClaim
        ? `The sale price has been ${money(last.p)} since ${day(first.t)}`
        : `Same price, ${money(last.p)}, since ${day(first.t)}`,
      line: saleClaim
        ? `Tripwire saw this price on ${String(points.length)} visits over ${String(Math.round((last.t - first.t) / DAY))} days. A sale that never ends is the usual price, so there is no need to hurry.`
        : `Tripwire saw this price on ${String(points.length)} visits.`,
      els: [],
    };
  }
  const low = Math.min(...points.map((p) => p.p));
  const rose = last.p > first.p;
  return {
    id: 'price-history',
    level: rose ? 'caution' : 'info',
    title: rose
      ? `Up from ${money(first.p)} on ${day(first.t)} to ${money(last.p)}`
      : `Down from ${money(first.p)} on ${day(first.t)} to ${money(last.p)}`,
    line:
      last.p > low
        ? `The lowest Tripwire saw here was ${money(low)}. Prices on this page have moved ${String(points.length - 1)} times.`
        : 'This is the lowest price Tripwire has seen here.',
    els: [],
  };
}

/** Records this product page's price and returns the note for its history. */
export async function applyPriceHistory(
  host: string,
  path: string,
  price: number | null,
  pageText: string,
  now: number = Date.now(),
): Promise<SafetyNote | null> {
  if (price === null) return null;
  const key = `${PRICE_PREFIX}${host.replace(/^www\./, '')}`;
  try {
    const stored = await chrome.storage.local.get(key);
    const raw: unknown = stored[key];
    const book: PriceBook = raw && typeof raw === 'object' ? (raw as PriceBook) : {};
    const list = addPrice(Array.isArray(book[path]) ? (book[path] ?? []) : [], {
      p: price,
      t: now,
    });
    await chrome.storage.local.set({ [key]: trimBook({ ...book, [path]: list }) });
    return priceNote(list, SALE_WORDS.test(pageText));
  } catch {
    return null;
  }
}
