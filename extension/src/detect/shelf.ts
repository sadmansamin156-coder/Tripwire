// Tripwire – detect/shelf.ts
// [Ember, 8 Dec 2026] Sir's order: "finding cheap, expensive, search filter, best review
// product, low review product, because those websites won't show you, for business."
// A shop orders a listing to suit itself ("Featured"). On a page that shows several
// products, Tripwire reads each one's name, price and rating from what is on the page,
// and names the cheapest, the most expensive, the best rated and the lowest rated, and
// the shop's own sort or filter control. One press goes to each. Nothing is fetched and
// nothing is judged: these are the items shown on this page and no others, and the
// wording says so. Never changes the Trust Score.
import { hiddenByMarkup } from '../visibility.js';
import { fmt, moneyIn, type Money } from './pricing.js';
import { ratingOf } from './reviews.js';

export interface ShelfItem {
  el: Element;
  name: string;
  price: Money;
  rating: number | null;
  reviews: number | null;
}

export interface Shelf {
  items: ShelfItem[];
  /** The shop's own sort or filter control, and the order it is set to (a select). */
  sort: Element | null;
  sortedBy: string | null;
}

export interface ShelfPick {
  id: string;
  text: string;
  el: Element;
}

const CARD =
  'li, article, [class*="product" i], [class*="card" i], [class*="item" i], [class*="tile" i]';
/** A price that is not what the buyer pays: struck through, or the old one.
 *  [Ember, 8 Dec 2026] Sir's field test: a $49.99 set was named "Most expensive: $440".
 *  The class was matched by letters, so "old" struck out every price styled "bold" or
 *  "gold" and left only the retail figure. It is matched by whole words now. */
const STRUCK_TAG = 'del, s, strike';
const STRUCK_CLASS =
  /(?:^|[\s_-])(?:was|old|compare|compared|original|list[\s_-]?price|strike|strikethrough)(?:$|[\s_-])/i;
function struck(el: Element): boolean {
  if (el.matches(STRUCK_TAG)) return true;
  const cls = (el.getAttribute('class') ?? '').replace(/([a-z])([A-Z])/g, '$1 $2');
  return STRUCK_CLASS.test(cls);
}
/** Money that is beside the price and is not it: a unit price, a saving, shipping, and
 *  the price somewhere else ("Retail Price: $440", "RRP $60", "was $50"). */
const NOT_THE_PRICE =
  /[$£€]\s?\d[\d,.]*\s*(?:\/|per\b)\s*[\w.]+|\bsave\s+(?:up to\s+)?[$£€]\s?[\d,.]+|[$£€]\s?[\d,.]+\s+off\b|\+?\s*[$£€]\s?[\d,.]+\s+(?:shipping|delivery|postage)\b|\b(?:retail|rrp|msrp|list price|regular price|compare at|was)\b[^$£€\d]{0,15}[$£€]\s?[\d,.]+/gi;
const SORT_OPTION =
  /price|rating|review|newest|featured|relevan|best[ -]?sell|popular|low to high|high to low/i;
const SORT_WORD = /^(sort|sort by|filter|filters|sort (&|and) filter|refine)\b/i;
const MIN_ITEMS = 4;

const clean = (t: string): string => t.replace(/\s+/g, ' ').trim();

/** What the buyer pays for this card: the lowest price on it that is not struck out. */
function priceOf(card: Element): Money | null {
  let text = '';
  const walker = card.ownerDocument.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    let over = n.parentElement;
    while (over && over !== card && !struck(over)) over = over.parentElement;
    if (over && over !== card) continue;
    text += ` ${n.nodeValue ?? ''}`;
  }
  const prices = moneyIn(clean(text).replace(NOT_THE_PRICE, ' ')).filter((m) => m.value > 0);
  if (prices.length === 0 || prices.length > 3) return null;
  return prices.reduce((a, b) => (b.value < a.value ? b : a));
}

function nameOf(card: Element): string {
  const el =
    card.querySelector('h1, h2, h3, h4, h5, h6') ??
    card.querySelector('[class*="title" i], [class*="name" i]') ??
    Array.from(card.querySelectorAll('a[href]')).find((a) => clean(a.textContent).length >= 3);
  const name = clean(el?.textContent ?? card.querySelector('img[alt]')?.getAttribute('alt') ?? '');
  return name.length > 60 ? `${name.slice(0, 59).trimEnd()}…` : name;
}

function reviewsOf(card: Element): number | null {
  const m = /\b(\d[\d,]*)\s*(?:reviews?|ratings?)\b|\((\d[\d,]*)\)/i.exec(clean(card.textContent));
  const n = Number((m?.[1] ?? m?.[2] ?? '').replace(/,/g, ''));
  return m && Number.isFinite(n) ? n : null;
}

function sortControl(
  doc: Document,
  shown: (el: Element) => boolean,
): { el: Element; by: string | null } | null {
  for (const select of Array.from(doc.querySelectorAll('select'))) {
    const options = Array.from(select.options);
    if (options.filter((o) => SORT_OPTION.test(o.textContent)).length < 2 || !shown(select))
      continue;
    return { el: select, by: clean(select.selectedOptions[0]?.textContent ?? '') || null };
  }
  for (const el of Array.from(doc.querySelectorAll('button, a, summary, [role="button"]'))) {
    const text = clean(el.textContent);
    if (text.length <= 30 && SORT_WORD.test(text) && shown(el)) return { el, by: null };
  }
  return null;
}

/** The products this page shows, when it shows at least four alike; null otherwise. */
export function readShelf(doc: Document, shown: (el: Element) => boolean): Shelf | null {
  const cards: ShelfItem[] = [];
  for (const el of Array.from(doc.body.querySelectorAll(CARD))) {
    if (el.closest('tripwire-root, nav, header, footer')) continue;
    const length = el.textContent.length;
    if (length < 8 || length > 800) continue;
    if (!el.querySelector('a[href], button')) continue;
    const price = priceOf(el);
    if (!price) continue;
    const name = nameOf(el);
    if (name.length < 3 || hiddenByMarkup(el) || !shown(el)) continue;
    cards.push({ el, name, price, rating: ratingOf(el), reviews: reviewsOf(el) });
  }
  // One product, one card: the innermost element that holds the whole of it.
  const inner = cards.filter((c) => !cards.some((o) => o !== c && c.el.contains(o.el)));
  // The shelf is the largest set of cards made the same way.
  const groups = new Map<string, ShelfItem[]>();
  for (const c of inner) {
    const key = `${c.el.tagName}.${c.el.className}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const largest = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  // [Ember, 10 Dec 2026] Audit: £40 and $45 are not compared by the bare number. Only the
  // items in the shelf's most common currency are weighed against each other.
  const bySymbol = new Map<string, number>();
  for (const c of largest) bySymbol.set(c.price.symbol, (bySymbol.get(c.price.symbol) ?? 0) + 1);
  const symbol = [...bySymbol].sort((a, b) => b[1] - a[1])[0]?.[0];
  const items = largest.filter((c) => c.price.symbol === symbol);
  if (items.length < MIN_ITEMS) return null;
  const sort = sortControl(doc, shown);
  return { items, sort: sort?.el ?? null, sortedBy: sort?.by ?? null };
}

/** The lines the panel shows, each with the place it goes to. */
export function shelfPicks(shelf: Shelf): ShelfPick[] {
  const picks: ShelfPick[] = [];
  const { items } = shelf;
  const say = (i: ShelfItem, money = true): string =>
    `${money ? fmt(i.price.value, i.price.symbol) : `${String(i.rating)} stars`}, ${i.name}`;
  const cheapest = items.reduce((a, b) => (b.price.value < a.price.value ? b : a));
  const dearest = items.reduce((a, b) => (b.price.value > a.price.value ? b : a));
  picks.push({
    id: 'shelf:cheapest',
    text: `Cheapest of the ${String(items.length)} shown: ${say(cheapest)}`,
    el: cheapest.el,
  });
  if (dearest.price.value > cheapest.price.value)
    picks.push({ id: 'shelf:dearest', text: `Most expensive: ${say(dearest)}`, el: dearest.el });
  const rated = items.filter((i) => i.rating !== null);
  if (rated.length >= 2) {
    // A tie goes to the one more buyers rated.
    const better = (a: ShelfItem, b: ShelfItem): ShelfItem =>
      (b.rating ?? 0) > (a.rating ?? 0) ||
      (b.rating === a.rating && (b.reviews ?? 0) > (a.reviews ?? 0))
        ? b
        : a;
    const worse = (a: ShelfItem, b: ShelfItem): ShelfItem =>
      (b.rating ?? 0) < (a.rating ?? 0) ||
      (b.rating === a.rating && (b.reviews ?? 0) > (a.reviews ?? 0))
        ? b
        : a;
    const best = rated.reduce(better);
    const lowest = rated.reduce(worse);
    if (best.rating !== lowest.rating) {
      picks.push({ id: 'shelf:best', text: `Best rated: ${say(best, false)}`, el: best.el });
      picks.push({
        id: 'shelf:lowest',
        text: `Lowest rated: ${say(lowest, false)}`,
        el: lowest.el,
      });
    }
  }
  if (shelf.sort)
    picks.push({
      id: 'shelf:sort',
      text: shelf.sortedBy
        ? `The shop sorts by "${shelf.sortedBy}": change the order here`
        : "Sort and filter: the shop's own control is here",
      el: shelf.sort,
    });
  return picks;
}
