// Tripwire – buyers.ts
// [Ember, 6 Dec 2026] What past buyers say (Sir's order, 6 Dec 2026). Granite labels
// each review; this file does the counting and the quoting, on the device. A count is
// therefore a count of real reviews on the page, and a quote is a review's own words,
// read from the page when it is shown: neither can be invented.
import type { BuyersReply, DeliveryOutcome } from './proxyClient.js';

export interface Buyers {
  /** Reviews read. */
  total: number;
  /** One per outcome that any review reports, in the order shown. */
  delivery: { outcome: DeliveryOutcome; count: number; days: number[]; els: Element[] }[];
}

export const OUTCOME_ORDER: DeliveryOutcome[] = ['on_time', 'late', 'not_arrived', 'damaged'];
export const OUTCOME_LABEL: Record<DeliveryOutcome, string> = {
  on_time: 'On time',
  late: 'Late',
  not_arrived: 'Never arrived',
  damaged: 'Arrived damaged',
};

/** Granite's labels joined to the reviews they name. `els[k]` is review k + 1. */
export function buildBuyers(reply: BuyersReply, els: Element[]): Buyers {
  const at = (i: number): Element[] => {
    const el = els[i - 1];
    return el ? [el] : [];
  };
  const delivery = OUTCOME_ORDER.map((outcome) => {
    const said = reply.delivery.filter((d) => d.outcome === outcome && d.i <= els.length);
    return {
      outcome,
      count: said.length,
      days: said.flatMap((d) => (d.days === null ? [] : [d.days])),
      els: said.flatMap((d) => at(d.i)),
    };
  }).filter((d) => d.count > 0);
  return { total: els.length, delivery };
}

/** What the panel draws. Ids: `buy:<outcome>`. */
export interface BuyersView {
  total: number;
  /** Reviews that speak of delivery. */
  mention: number;
  delivery: { id: string; label: string; count: number; quote: string }[];
  /** "Stated times: 5 to 21 days", or null when no review states one. */
  times: string | null;
}

/** A review's own words, as they are on the page now. */
function quote(el: Element | undefined): string {
  const text = (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 160 ? `${text.slice(0, 157).trimEnd()}…` : text;
}

export function buyersView(b: Buyers): BuyersView {
  const days = b.delivery.flatMap((d) => d.days);
  const min = Math.min(...days);
  const max = Math.max(...days);
  return {
    total: b.total,
    mention: b.delivery.reduce((sum, d) => sum + d.count, 0),
    delivery: b.delivery.map((d) => ({
      id: `buy:${d.outcome}`,
      label: OUTCOME_LABEL[d.outcome],
      count: d.count,
      quote: quote(d.els[0]),
    })),
    times:
      days.length === 0
        ? null
        : `Stated times: ${min === max ? String(min) : `${String(min)} to ${String(max)}`} days`,
  };
}

/** The elements a buyers row visits, by the row's id. */
export function buyersEls(b: Buyers, id: string): Element[] | null {
  if (id.startsWith('buy:')) return b.delivery.find((d) => `buy:${d.outcome}` === id)?.els ?? null;
  return null;
}

/** What the brief needs: the reviews read and the outcomes with their counts. */
export function buyersBrief(b: Buyers): {
  total: number;
  delivery: { outcome: string; count: number }[];
} {
  return {
    total: b.total,
    delivery: b.delivery.map(({ outcome, count }) => ({ outcome, count })),
  };
}
