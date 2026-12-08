// [Ember, 8 Dec 2026] Sir's order: the cheapest, the dearest, the best and lowest rated and
// the shop's sort control, named from the products a page shows, one press away each.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readShelf, shelfPicks } from '../extension/src/detect/shelf.js';
import { checkReviews, ratingOf } from '../extension/src/detect/reviews.js';
import { policyLinks } from '../extension/src/detect/delivery.js';

const shown = (): boolean => true;
const page = (name: string): void => {
  const html = readFileSync(join(__dirname, '..', 'fixtures', 'shop', name), 'utf-8');
  document.documentElement.innerHTML = html.replace(/<!doctype[^>]*>/i, '');
};
const el = (html: string): Element => {
  document.body.innerHTML = html;
  return document.body.firstElementChild as Element;
};

describe('the products a page shows', () => {
  it('reads each jacket: name, the price paid (not the struck one, not the saving), rating', () => {
    page('jackets.html');
    const shelf = readShelf(document, shown);
    expect(shelf?.items).toHaveLength(8);
    expect(
      shelf?.items.slice(0, 2).map((i) => [i.name, i.price.value, i.rating, i.reviews]),
    ).toEqual([
      ['Summit Down Parka', 329, 4.1, 86],
      ['Alpine Trek Jacket', 49, 4.8, 312],
    ]);
    expect(shelf?.sortedBy).toBe('Featured');
  });

  it('names the cheapest, the dearest, the best and the lowest rated, and the sort control', () => {
    page('jackets.html');
    const shelf = readShelf(document, shown);
    if (!shelf) throw new Error('no shelf');
    const picks = shelfPicks(shelf);
    expect(picks.map((p) => p.text)).toEqual([
      'Cheapest of the 8 shown: $39.00, Trailhead Packable Vest',
      'Most expensive: $329.00, Summit Down Parka',
      // Two jackets say 4.9: the one more buyers rated.
      'Best rated: 4.9 stars, Ridgeline Softshell',
      'Lowest rated: 2.3 stars, Harbour Rain Shell',
      'The shop sorts by "Featured": change the order here',
    ]);
    expect(picks[0]?.el.textContent).toContain('Trailhead Packable Vest');
    expect(picks.at(-1)?.el.id).toBe('sort');
  });

  it.each([
    'product.html',
    'cart.html',
    'checkout.html',
    'clean.html',
    'reviews.html',
    'index.html',
  ])('finds no shelf on %s', (name) => {
    page(name);
    expect(readShelf(document, shown)).toBeNull();
  });

  it('fewer than four alike is not a shelf; no ratings, no rating lines; a Sort button is found', () => {
    const card = (n: string, p: string): string =>
      `<div class="card"><h2>${n}</h2><p>${p}</p><button>Buy now</button></div>`;
    document.body.innerHTML = card('One', '$5') + card('Two', '$6') + card('Three', '$7');
    expect(readShelf(document, shown)).toBeNull();
    document.body.innerHTML =
      '<button>Sort & filter</button>' +
      card('One', '$5.00') +
      card('Two', '$6.00 $1.20/100ml') +
      card('Three', '$7.00 + $4.99 shipping') +
      card('Four', '$5.00');
    const shelf = readShelf(document, shown);
    if (!shelf) throw new Error('no shelf');
    expect(shelf.items.map((i) => i.price.value)).toEqual([5, 6, 7, 5]);
    expect(shelfPicks(shelf).map((p) => p.text)).toEqual([
      'Cheapest of the 4 shown: $5.00, One',
      'Most expensive: $7.00, Three',
      "Sort and filter: the shop's own control is here",
    ]);
  });

  it('skips a card that is hidden', () => {
    page('jackets.html');
    const hide = document.querySelector('.product-tile:last-child') as Element;
    const shelf = readShelf(document, (e) => e !== hide);
    expect(shelf?.items).toHaveLength(7);
  });
});

describe("a review's own rating", () => {
  it.each([
    ['<div><span aria-label="1 out of 5 stars"></span></div>', 1],
    ['<div><span title="Rated 4.5 / 5"></span></div>', 4.5],
    ['<div data-rating="2"></div>', 2],
    ['<div><meta itemprop="ratingValue" content="3"></div>', 3],
    ['<div><span>★★☆☆☆</span> Poor</div>', 2],
    ['<div><span aria-label="2 stars"></span></div>', 2],
    ['<div>No rating here, only 5 candles</div>', null],
  ])('%s', (html, rating) => {
    expect(ratingOf(el(html))).toBe(rating);
  });
});

describe('the low-star reviews', () => {
  const review = (stars: number, text: string): string =>
    `<li class="review-item"><span aria-label="${String(stars)} out of 5 stars"></span><p class="review-body">${text}</p></li>`;

  it('are the reviews of one or two stars, in page order', () => {
    document.body.innerHTML = `<ul>${review(5, 'Lovely, would buy again and again.')}${review(1, 'Broke in a week, no refund given.')}${review(4, 'Good for the price I paid.')}${review(2, 'Smaller than shown and late.')}</ul>`;
    const low = checkReviews(document, shown).low;
    expect(low).toMatchObject({ count: 2, ratings: false });
    expect(low?.els.map((e) => e.textContent)).toEqual([
      'Broke in a week, no refund given.',
      'Smaller than shown and late.',
    ]);
  });

  it("are the breakdown's one- and two-star rows when the reviews carry no rating", () => {
    page('reviews.html');
    const low = checkReviews(document, shown).low;
    expect(low).toMatchObject({ count: 350, ratings: true, pct: false });
    expect(low?.els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '1 star240',
      '2 stars110',
    ]);
  });

  it('are nothing when the page has none', () => {
    document.body.innerHTML = `<ul>${review(5, 'Lovely, would buy again and again.')}</ul>`;
    expect(checkReviews(document, shown).low).toBeUndefined();
  });
});

describe("the shop's policy links", () => {
  it('finds the returns and the shipping page, by words or by address', () => {
    document.body.innerHTML =
      '<a href="/about">About</a><a href="/policies/refund-policy" id="r">Our promise</a><a href="/help" id="s">Delivery information</a>';
    const links = policyLinks(document, shown);
    expect(links.returns?.id).toBe('r');
    expect(links.shipping?.id).toBe('s');
    expect(links.arrives?.id).toBe('s');
    document.body.innerHTML = '<a href="/about">About</a>';
    expect(policyLinks(document, shown)).toEqual({});
  });
});
