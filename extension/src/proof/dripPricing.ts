// Tripwire – drip-pricing proof
// Records prices from earlier pages in chrome.storage.session per origin.
// On checkout, if total exceeds the recorded price + fees, flags it.
//
// NOTE: The brief says the pre-ticked $6.99 protection plan is a "sneaking"
// finding — not to be counted twice as a hidden cost. The drip proof covers
// only the SERVICE FEE and PROCESSING FEE that were never shown before checkout.
import type { Candidate } from '../types.js';

interface PriceHistory {
  lowestPrice: number; // the main product price seen on earlier pages
  origin: string;
}

type OriginPriceMap = Record<string, PriceHistory>;

const PRICE_RE = /\$\s*([\d,]+(?:\.\d{2})?)/g;

function extractPrices(doc: Document): number[] {
  const text = doc.body.textContent;
  const prices: number[] = [];
  let m: RegExpExecArray | null;
  PRICE_RE.lastIndex = 0;
  while ((m = PRICE_RE.exec(text)) !== null) {
    const v = parseFloat((m[1] ?? '0').replace(',', ''));
    if (!isNaN(v) && v > 0) prices.push(v);
  }
  return prices;
}

const PRICE_SELECTOR = '[itemprop="price"], [class*="price" i], [id*="price" i]';
const NOT_THE_PRICE = /\b(was|old|save|saving|compare|strike|regular|orig\w*|msrp|discount)\b/i;

/** [Ember] The product's displayed price: a price element that is not a struck-out
 *  "was" price or a "save $X" note. Null when the page has none. */
export function shownPrice(doc: Document): number | null {
  for (const el of Array.from(doc.querySelectorAll(PRICE_SELECTOR))) {
    const marker = `${el.className} ${el.id}`.replace(/[-_]/g, ' ');
    if (NOT_THE_PRICE.test(marker)) continue;
    if (el.closest('s, del, strike')) continue;
    const view = doc.defaultView;
    if (view?.getComputedStyle(el).textDecorationLine.includes('line-through')) continue;
    const text = el.textContent.trim();
    if (/save/i.test(text)) continue;
    const m = /\$\s*([\d,]+(?:\.\d{2})?)/.exec(text);
    const value = m?.[1] ? parseFloat(m[1].replace(/,/g, '')) : NaN;
    if (value >= 1 && value <= 10_000) return value;
  }
  return null;
}

function isCheckoutPage(doc: Document): boolean {
  const url = typeof doc.location !== 'undefined' ? doc.location.href : '';
  const title = doc.title;
  return /\b(checkout|payment|order\s*review)\b/i.test(url + title);
}

function isProductOrCartPage(doc: Document): boolean {
  const url = typeof doc.location !== 'undefined' ? doc.location.href : '';
  const title = doc.title;
  return /\b(product|item|cart|basket)\b/i.test(url + title);
}

export async function applyDripPricingProof(candidates: Candidate[]): Promise<Candidate[]> {
  if (typeof document === 'undefined') return candidates;
  const doc = document;

  const origin = typeof doc.location !== 'undefined' ? doc.location.origin : '';
  const storageKey = `tripwire_prices_${origin}`;

  let history: OriginPriceMap = {};
  try {
    const stored = await chrome.storage.session.get(storageKey);
    history = (stored[storageKey] as OriginPriceMap | undefined) ?? {};
  } catch {
    return candidates;
  }

  if (isProductOrCartPage(doc)) {
    // [Ember] Record the price the shopper was shown. Bob's version took the smallest
    // dollar figure on the page, which on the Demo Shop is "Save $30", and the cart
    // page then overwrote it with its cheapest line. The product page's figure wins.
    const isProduct = /\b(product|item)\b/i.test(doc.location.href + doc.title);
    const shown = shownPrice(doc);
    const prices = extractPrices(doc).filter((p) => p >= 1 && p <= 500);
    const fallback = prices.length > 0 ? Math.min(...prices) : null;
    const price = shown ?? fallback;
    if (price !== null && (isProduct || !history[origin])) {
      const lowestPrice = price;
      history[origin] = { lowestPrice, origin };
      try {
        await chrome.storage.session.set({ [storageKey]: history });
      } catch {
        // ignore
      }
    }
    return candidates;
  }

  if (!isCheckoutPage(doc)) return candidates;

  const prevHistory = history[origin];
  if (!prevHistory) return candidates;

  // Find the checkout total
  const prices = extractPrices(doc).filter((p) => p >= 1);
  if (prices.length === 0) return candidates;
  const checkoutTotal = Math.max(...prices);

  // Find actual fee amounts from hidden_costs candidates
  const feeCandidates = candidates.filter((c) => c.pattern === 'hidden_costs');

  if (feeCandidates.length === 0) {
    // No fee candidates — nothing to prove
    return candidates;
  }

  // Check if the checkout total is significantly higher than the advertised price
  const advertisedPrice = prevHistory.lowestPrice;
  const excess = checkoutTotal - advertisedPrice;

  // Only flag if the total is notably higher — the fees must be contributing
  if (excess < 1) return candidates;

  // Apply proof to hidden_costs candidates
  return candidates.map((c): Candidate => {
    if (c.pattern !== 'hidden_costs') return c;
    return {
      ...c,
      proof: true,
      heuristicScore: Math.max(c.heuristicScore, 0.9),
      evidence: [
        ...c.evidence,
        `PROOF: drip-pricing — advertised $${advertisedPrice.toFixed(2)}, checkout total $${checkoutTotal.toFixed(2)}`,
      ],
    };
  });
}
