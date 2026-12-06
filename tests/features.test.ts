// [Ember, 1 Dec 2026] Site trust history, the countdown check, the price journey and the
// site list in Settings.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { addVisit, siteOf, trendOf, type Visit } from '../extension/src/siteHistory.js';
import { clock, timerViews } from '../extension/src/proof/timerView.js';
import {
  journeyView,
  nextJourney,
  pageKind,
  readStep,
  type Step,
} from '../extension/src/proof/priceJourney.js';
import type { Candidate } from '../extension/src/types.js';
import { trendChart } from '../extension/src/ui/charts.js';

const MIN = 60_000;

describe('site trust history', () => {
  it('replaces a rescan of the same page within half an hour, adds anything else', () => {
    let list: Visit[] = [];
    list = addVisit(list, { s: 80, t: 0, p: '/a' });
    list = addVisit(list, { s: 60, t: 10 * MIN, p: '/a' }); // rescan: replaces
    expect(list).toEqual([{ s: 60, t: 10 * MIN, p: '/a' }]);
    list = addVisit(list, { s: 40, t: 11 * MIN, p: '/b' }); // another page: adds
    list = addVisit(list, { s: 70, t: 60 * MIN, p: '/b' }); // same page later: adds
    expect(list.map((v) => v.s)).toEqual([60, 40, 70]);
  });

  it('keeps the last 30 visits', () => {
    let list: Visit[] = [];
    for (let i = 0; i < 40; i++)
      list = addVisit(list, { s: i, t: i * 60 * MIN, p: `/${String(i)}` });
    expect(list).toHaveLength(30);
    expect(list[0]?.s).toBe(10);
  });

  it('a trend needs two visits and reports low, high and average', () => {
    expect(trendOf([{ s: 50, t: 0, p: '/' }])).toBeNull();
    const t = trendOf([
      { s: 90, t: 5, p: '/' },
      { s: 40, t: 9, p: '/x' },
      { s: 65, t: 12, p: '/y' },
    ]);
    expect(t).toMatchObject({ low: 40, high: 90, average: 65, since: 5 });
  });

  it('the trend chart draws one point per visit, labels the last, and escapes text', () => {
    const html = trendChart(
      [
        { value: 90, shown: '90', title: 'a' },
        { value: 40, shown: '40', title: '<b>x</b>' },
      ],
      'Trust',
      '1 Dec',
      'Now',
    );
    expect(html.match(/class="ch-dot/g)).toHaveLength(2);
    expect(html).toContain('points="0.00,10.00 100.00,60.00"');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>');
    expect(trendChart([{ value: 1, shown: '1', title: '' }], 'x', '', '')).toBe('');
  });

  it('reads a site from what people type', () => {
    expect(siteOf('https://www.Shop.com/cart?x=1')).toBe('shop.com');
    expect(siteOf('shop.co.uk')).toBe('shop.co.uk');
    expect(siteOf('localhost')).toBe('localhost');
    expect(siteOf('not a site')).toBeNull();
    expect(siteOf('')).toBeNull();
  });
});

function timer(evidence: string[], id = 'c1'): Candidate {
  return {
    id,
    pattern: 'fake_urgency',
    text: 'Sale ends in 14:59',
    context: '',
    evidence: ['countdown-pattern:14:59', ...evidence],
    proof: evidence.some((e) => e.startsWith('PROOF')),
    heuristicScore: 0.75,
    el: document.body,
  };
}

describe('countdown check', () => {
  it('writes clock readings', () => {
    expect(clock(899)).toBe('14:59');
    expect(clock(3723)).toBe('1:02:03');
    expect(clock(-5)).toBe('0:00');
  });

  it('says what each measurement found', () => {
    const views = timerViews([
      timer(['PROOF: timer-reset — was 899s, now 899s after 40s elapsed'], 'a'),
      timer(['PROOF: timer-frozen — showed 600s both times, 30s apart'], 'b'),
      timer(['timer-counted-down-normally'], 'c'),
      timer([], 'd'),
    ]);
    expect(views.map((v) => v.state)).toEqual(['reset', 'frozen', 'honest', 'first']);
    expect(views[0]?.line).toBe(
      'Read 14:59; 40 seconds later it read 14:59. A real countdown would read 14:19.',
    );
    expect(views[1]?.line).toBe('Showed 10:00 both times, 30 seconds apart.');
    expect(views[3]?.title).toBe('Reading saved');
  });

  it('leaves urgency wording without a countdown out', () => {
    const c = timer([]);
    c.evidence = ['urgency-text'];
    expect(timerViews([c])).toEqual([]);
  });
});

describe('price journey', () => {
  it('tells product, cart and checkout pages apart', () => {
    expect(pageKind('https://shop.test/product.html', 'Jacket')).toBe('product');
    expect(pageKind('https://shop.test/cart.html', 'Your Cart')).toBe('cart');
    expect(pageKind('https://shop.test/checkout', 'Checkout')).toBe('checkout');
    expect(pageKind('https://shop.test/about', 'About us')).toBeNull();
  });

  const step = (kind: Step['kind'], amount: number, lines: Step['lines'] = []): Step => ({
    kind,
    amount,
    symbol: '$',
    t: 0,
    lines,
  });

  it('a product page starts again; a page seen again replaces its own step', () => {
    let j: Step[] = [];
    j = nextJourney(j, step('cart', 50)); // no product yet: nothing to follow
    expect(j).toEqual([]);
    j = nextJourney(j, step('product', 49));
    j = nextJourney(j, step('cart', 55.99));
    j = nextJourney(j, step('cart', 56.99));
    j = nextJourney(j, step('checkout', 68.36));
    expect(j.map((s) => `${s.kind}:${String(s.amount)}`)).toEqual([
      'product:49',
      'cart:56.99',
      'checkout:68.36',
    ]);
    expect(nextJourney(j, step('product', 20))).toHaveLength(1);
  });

  it('names what was added and what is new at the last step', () => {
    const v = journeyView([
      step('product', 49),
      step('cart', 55.99, [
        { label: 'Subtotal (1 item)', amount: 49 },
        { label: 'Protection plan', amount: 6.99 },
      ]),
      step('checkout', 68.36, [
        { label: 'Alpine Trek Jacket', amount: 49 },
        { label: 'Subtotal', amount: 49 },
        { label: 'Protection plan', amount: 6.99 },
        { label: 'Tax (est.)', amount: 4.92 },
        { label: 'Service fee', amount: 4.95 },
        { label: 'Processing fee', amount: 2.5 },
      ]),
    ]);
    expect(v?.rise).toBe(19.36);
    expect(Math.round((v?.share ?? 0) * 100)).toBe(40);
    expect(v?.added).toEqual([
      { label: 'Protection plan', amount: 6.99, isNew: false, fee: false },
      { label: 'Tax (est.)', amount: 4.92, isNew: true, fee: false },
      { label: 'Service fee', amount: 4.95, isNew: true, fee: true },
      { label: 'Processing fee', amount: 2.5, isNew: true, fee: true },
    ]);
  });

  it('needs a product page first and a cart or checkout last', () => {
    expect(journeyView([step('product', 49)])).toBeNull();
    expect(journeyView([step('cart', 5), step('checkout', 9)])).toBeNull();
  });

  it('reads the demo shop: the product price, then the checkout total and its lines', () => {
    const load = (file: string): Document =>
      new DOMParser().parseFromString(
        fs.readFileSync(`fixtures/shop/${file}`, 'utf8'),
        'text/html',
      );
    const all = (): boolean => true;
    const product = readStep(load('product.html'), 'http://x/product.html', 0, all);
    expect(product).toMatchObject({ kind: 'product', amount: 49 });
    const cart = readStep(load('cart.html'), 'http://x/cart.html', 1, all);
    expect(cart).toMatchObject({ kind: 'cart', amount: 55.99 });
    const checkout = readStep(load('checkout.html'), 'http://x/checkout.html', 2, all);
    expect(checkout?.amount).toBe(68.36);
    expect(checkout?.lines.map((l) => l.label)).toEqual(
      expect.arrayContaining(['Service fee', 'Processing fee', 'Tax (est.)']),
    );
    const v = journeyView([product, cart, checkout].filter((s): s is Step => s !== null));
    expect(v?.added.filter((a) => a.isNew).map((a) => a.label)).toEqual([
      'Tax (est.)',
      'Service fee',
      'Processing fee',
    ]);
  });
});
