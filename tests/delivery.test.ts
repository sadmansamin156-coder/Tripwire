// [Ember, 6 Dec 2026] Delivery and returns: what the page itself states.
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { deliveryGap, readDelivery } from '../extension/src/detect/delivery.js';

const read = (html: string) => {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const { arrives, shipping, returns, els } = readDelivery(
    doc,
    (el) => !(el as HTMLElement).closest('[style*="display:none"]'),
  );
  return { arrives, shipping, returns, els };
};

describe('delivery – when it arrives', () => {
  it.each([
    ['<p>Arrives 12 to 15 Dec.</p>', 'Arrives 12 to 15 Dec'],
    ['<p>Get it by 14 December</p>', 'Arrives 14 December'],
    ['<p>Delivery by Dec 14 - 16</p>', 'Arrives Dec 14 to 16'],
    ['<p>Estimated delivery: 3 Jan – 9 Jan</p>', 'Arrives 3 Jan to 9 Jan'],
    ['<p>Order now, arrives tomorrow</p>', 'Arrives tomorrow'],
    ['<p>Usually ships in 3-5 business days</p>', 'Ships in 3 to 5 days'],
    ['<p>Dispatched in 1 working day</p>', 'Ships in 1 day'],
    ['<p>Delivered in 2 to 3 weeks</p>', 'Delivered in 2 to 3 weeks'],
    ['<p>Delivery within 7 days</p>', 'Delivered in 7 days'],
  ])('%s', (html, said) => {
    expect(read(html).arrives).toBe(said);
  });
});

describe('delivery – what shipping costs', () => {
  it.each([
    ['<p>Free shipping on everything</p>', 'Free shipping'],
    ['<p>Free delivery</p>', 'Free shipping'],
    ['<div><span>Shipping</span> <span>Free</span></div>', 'Free shipping'],
    ['<li>Free standard shipping on orders over $50</li>', 'Free shipping over $50.00'],
    ['<p>Shipping $6.95.</p>', '$6.95 shipping'],
    ['<p>Delivery from £3.99</p>', '£3.99 shipping'],
    ['<p>$4.50 delivery to your door</p>', '$4.50 shipping'],
  ])('%s', (html, said) => {
    expect(read(html).shipping).toBe(said);
  });
});

describe('delivery – whether it can go back', () => {
  it.each([
    ['<p>Returns within 30 days.</p>', 'Returns within 30 days'],
    ['<li>Free 30-day returns</li>', 'Returns within 30 days'],
    ['<p>14 day returns</p>', 'Returns within 14 days'],
    ['<p>Free returns on all orders</p>', 'Free returns'],
    ['<p>Final sale: no returns.</p>', 'No returns'],
    ['<p>All sales are final</p>', 'No returns'],
    ['<p>This item is non-refundable</p>', 'No returns'],
  ])('%s', (html, said) => {
    expect(read(html).returns).toBe(said);
  });
});

describe('delivery – the page as a whole', () => {
  it('reads all three from one line, and says where', () => {
    const facts = read(
      '<h1>Jacket</h1><p id="d">Arrives 12 to 15 Dec. Shipping $6.95. Returns within 30 days.</p>',
    );
    expect(facts).toMatchObject({
      arrives: 'Arrives 12 to 15 Dec',
      shipping: '$6.95 shipping',
      returns: 'Returns within 30 days',
    });
    expect(facts.els.map((el) => el.id)).toEqual(['d', 'd', 'd']);
  });

  it('the first statement on the page stands', () => {
    expect(read('<p>Shipping $6.95.</p><li>Free shipping on orders over $50</li>').shipping).toBe(
      '$6.95 shipping',
    );
  });

  it('nothing stated: nothing read', () => {
    expect(read('<h1>Linen tea towel</h1><p>Stonewashed linen, 50 by 70 cm.</p>')).toEqual({
      arrives: null,
      shipping: null,
      returns: null,
      els: [],
    });
  });

  it('hidden text is not read, nor a whole page of it', () => {
    expect(read('<p style="display:none">Free returns</p>').returns).toBeNull();
    expect(read('<p hidden>Free shipping</p>').shipping).toBeNull();
    expect(read('<p aria-hidden="true">Arrives tomorrow</p>').arrives).toBeNull();
    expect(read(`<p>Free returns ${'and much else besides '.repeat(12)}</p>`).returns).toBeNull();
  });
});

describe('delivery – the promise beside what buyers say', () => {
  it('speaks when buyers state longer than the page promises', () => {
    expect(deliveryGap('Ships in 3 to 5 days', [5, 21])).toBe(
      'The page says "Ships in 3 to 5 days"; buyers who gave a time say 5 to 21 days.',
    );
    expect(deliveryGap('Delivered in 1 week', [9])).toBe(
      'The page says "Delivered in 1 week"; buyers who gave a time say 9 days.',
    );
  });

  it('is silent when buyers agree, state nothing, or the page gives a date', () => {
    expect(deliveryGap('Ships in 3 to 5 days', [4, 5])).toBeNull();
    expect(deliveryGap('Ships in 3 to 5 days', [])).toBeNull();
    expect(deliveryGap('Arrives 12 to 15 Dec', [21])).toBeNull();
    expect(deliveryGap(null, [21])).toBeNull();
  });
});
