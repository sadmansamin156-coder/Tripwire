// [Ember, 30 Nov 2026] Price catches and deal maths (extension/src/detect/pricing.ts).
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import {
  parseMoney,
  parseDeal,
  dealMaths,
  findDeals,
  detectFromPriceBait,
  detectFinePrintPrice,
  readVariants,
} from '../extension/src/detect/pricing.js';
import { merge, proofNote } from '../extension/src/merge.js';
import { isUsableExplanation } from '../proxy/src/granite.js';

const usd = (value: number) => ({ value, symbol: '$' });

describe('parseMoney', () => {
  it('reads the common ways shops write a price', () => {
    expect(parseMoney('$12')).toEqual(usd(12));
    expect(parseMoney('CA$1,299.00')).toEqual({ value: 1299, symbol: 'CA$' });
    expect(parseMoney('€12,99')).toEqual({ value: 12.99, symbol: '€' });
    expect(parseMoney('12,99 €')).toEqual({ value: 12.99, symbol: '€' });
    expect(parseMoney('£3.5')).toEqual({ value: 3.5, symbol: '£' });
    expect(parseMoney('twelve dollars')).toBeNull();
  });
});

describe('parseDeal: the wording real shops use', () => {
  it.each([
    ['Buy 2, get 1 free', { kind: 'bxgy', buy: 2, get: 1, off: 1 }],
    ['Buy one get one FREE', { kind: 'bxgy', buy: 1, get: 1, off: 1 }],
    ['BOGO on all candles', { kind: 'bxgy', buy: 1, get: 1, off: 1 }],
    ['B3G1 mix & match', { kind: 'bxgy', buy: 3, get: 1, off: 1 }],
    ['Buy 1 get 1 50% off', { kind: 'bxgy', buy: 1, get: 1, off: 0.5 }],
    ['Buy 1, get 1 half price', { kind: 'bxgy', buy: 1, get: 1, off: 0.5 }],
    ['2nd item half price', { kind: 'bxgy', buy: 1, get: 1, off: 0.5 }],
    ['Second pair 30% off', { kind: 'bxgy', buy: 1, get: 1, off: 0.3 }],
    ['3 for $12.00', { kind: 'nfor', n: 3, price: usd(12) }],
    ['2/$5', { kind: 'nfor', n: 2, price: usd(5) }],
    ['20% off when you buy 3 or more', { kind: 'pctN', off: 0.2, n: 3 }],
    ['Buy 2 or more and save 15%', { kind: 'pctN', off: 0.15, n: 2 }],
    ['Spend $50, save $10', { kind: 'spend', spend: usd(50), save: usd(10) }],
    ['Get $15 off orders over $75', { kind: 'spend', spend: usd(75), save: usd(15) }],
    [
      '$9.99/month for the first 3 months, then $19.99/month',
      { kind: 'teaser', now: usd(9.99), months: 3, then: usd(19.99) },
    ],
    ['Free for 30 days, then $14.99 a month', { kind: 'trial', days: 30, then: usd(14.99) }],
    ['Free 2-week trial, then $9.99/mo', { kind: 'trial', days: 14, then: usd(9.99) }],
    ['$49.99 after $20 mail-in rebate', { kind: 'rebate', shown: usd(49.99), rebate: usd(20) }],
  ])('%s', (text, want) => {
    expect(parseDeal(text)).toEqual(want);
  });

  it.each([
    'Free shipping on everything',
    'Eau de Parfum 50 ml – $64.00',
    'Only 2 left',
    'Was $40, now $30',
    'Sale ends Sunday',
  ])('leaves ordinary copy alone: %s', (text) => {
    expect(parseDeal(text)).toBeNull();
  });
});

describe('dealMaths: what each way of buying really costs', () => {
  it('buy 2 get 1 free with a known price', () => {
    const { maths, proof } = dealMaths({ kind: 'bxgy', buy: 2, get: 1, off: 1 }, usd(24));
    expect(maths).toBe(
      'Take 3, pay $48.00: $16.00 each, 33% off. Buy 2 or fewer and nothing comes free.',
    );
    expect(proof).toBeUndefined();
  });
  it('second item half price is 25% off each, not 50%', () => {
    expect(dealMaths({ kind: 'bxgy', buy: 1, get: 1, off: 0.5 }, usd(18)).maths).toContain(
      '$13.50 each, 25% off',
    );
  });
  it('without a price it still says the condition', () => {
    expect(dealMaths({ kind: 'bxgy', buy: 1, get: 1, off: 1 }, null).maths).toBe(
      '50% off each, but only if you take all 2. Buy 1 or fewer and you save nothing.',
    );
  });
  it('a multi-buy dearer than singles is proven a catch', () => {
    const out = dealMaths({ kind: 'nfor', n: 3, price: usd(12) }, usd(3.99));
    expect(out.proof).toBe(
      'PROOF: multibuy-no-saving — 3 for $12.00 is $4.00 each; single price $3.99',
    );
    expect(out.maths).toContain('No saving');
  });
  it('an honest multi-buy shows its saving and is not a catch', () => {
    const out = dealMaths({ kind: 'nfor', n: 3, price: usd(12) }, usd(5));
    expect(out.proof).toBeUndefined();
    expect(out.maths).toBe('$4.00 each against $5.00 for one: 20% off, only if you buy 3.');
  });
  it('a teaser price gives the first-year total', () => {
    expect(
      dealMaths({ kind: 'teaser', now: usd(9.99), months: 3, then: usd(19.99) }, null).maths,
    ).toBe('$9.99 a month for 3 months, then $19.99: $209.88 over the first year.');
  });
  it('a rebate price is a catch: checkout is higher', () => {
    const out = dealMaths({ kind: 'rebate', shown: usd(49.99), rebate: usd(20) }, null);
    expect(out.maths).toContain('You pay $69.99 at checkout');
    expect(out.proof).toContain('PROOF: price-after-rebate');
  });
  it('a spend threshold names the best case', () => {
    expect(dealMaths({ kind: 'spend', spend: usd(50), save: usd(10) }, null).maths).toBe(
      '$10.00 off only once you spend $50.00: at best 20% off.',
    );
  });
});

describe('the offers page (fixtures/shop/deals.html)', () => {
  beforeEach(() => {
    const html = fs.readFileSync('fixtures/shop/deals.html', 'utf8');
    document.documentElement.innerHTML = html.replace(/^<!DOCTYPE html>/i, '');
  });

  it('finds every deal once, with its maths', () => {
    const { deals } = findDeals(document);
    expect(deals.map((d) => d.text)).toEqual([
      'Buy 2, get 1 free',
      '3 for $12.00',
      '3 for $12.00 — mix and match',
      '2nd item half price',
      '$49.99 after $20 mail-in rebate',
      '$9.99/month for the first 3 months, then $19.99/month',
      'Free for 30 days, then $14.99 a month',
      'Spend $50, save $10',
    ]);
    const soap = deals.find((d) => d.text === '3 for $12.00');
    expect(soap?.maths).toContain('No saving');
    const cream = deals.find((d) => d.text.startsWith('3 for $12.00 —'));
    expect(cream?.maths).toContain('20% off');
  });

  it('proves the multi-buy and the rebate as catches, not the honest deals', () => {
    const { catches } = findDeals(document);
    expect(catches.map((c) => c.evidence[0]?.split(' — ')[0])).toEqual([
      'PROOF: multibuy-no-saving',
      'PROOF: price-after-rebate',
    ]);
    expect(catches.every((c) => c.pattern === 'price_bait' && c.proof)).toBe(true);
  });

  it('reads the variant picker', () => {
    expect(readVariants(document).map((v) => [v.name, v.price.value])).toEqual([
      ['Deodorant 75 ml', 12],
      ['Eau de Parfum 50 ml', 64],
      ['Eau de Parfum 100 ml', 89],
    ]);
  });

  it('proves the "from" price belongs to the deodorant (the field-test trap)', () => {
    const [c] = detectFromPriceBait(document);
    expect(c?.el.id).toBe('from-price');
    expect(c?.evidence[0]).toBe(
      'PROOF: from-price-other-item — $12.00 is "Deodorant 75 ml"; "Eau de Parfum 50 ml" is $64.00',
    );
    expect(proofNote(c?.evidence ?? [])).toBe(
      '$12.00 is the price of Deodorant 75 ml; Eau de Parfum 50 ml costs $64.00',
    );
  });

  it('proves the $0 phone whose condition sits in the footnote', () => {
    const found = detectFinePrintPrice(document);
    expect(found).toHaveLength(1);
    expect(found[0]?.text).toBe('$0*');
    expect(found[0]?.evidence[0]).toContain('*With a 24-month plan at $45/month');
  });
});

describe('from-price: no false alarms', () => {
  it('a perfume whose cheapest size is a smaller perfume is fine', () => {
    document.body.innerHTML = `<main><h1>Nocturne Eau de Parfum</h1><p class="price">From $40.00</p>
      <form><label>Eau de Parfum 30 ml – $40.00</label><label>Eau de Parfum 100 ml – $89.00</label></form></main>`;
    expect(detectFromPriceBait(document)).toEqual([]);
  });
  it('a deodorant page selling deodorant is fine', () => {
    document.body.innerHTML = `<main><h1>Nocturne Deodorant</h1><p class="price">$12.00</p>
      <form><label>Deodorant 75 ml – $12.00</label><label>Eau de Parfum 50 ml – $64.00</label></form></main>`;
    expect(detectFromPriceBait(document)).toEqual([]);
  });
  it('a cart listing a sample beside a perfume is not a product page', () => {
    document.body.innerHTML = `<main><h1>Your cart</h1><p class="price">$3.00</p>
      <form><li>Sample vial – $3.00</li><li>Eau de Parfum 100 ml – $89.00</li></form></main>`;
    expect(detectFromPriceBait(document)).toEqual([]);
  });
  it('a footnote without a condition proves nothing', () => {
    document.body.innerHTML = `<p class="price">$20*</p><p>*Prices shown in Canadian dollars.</p>`;
    expect(detectFinePrintPrice(document)).toEqual([]);
  });
});

describe('price catches in the merge and the proxy guard', () => {
  it('a proven catch is High, titled "Price catch", with its own plain line', () => {
    document.body.innerHTML = '<span id="x">3 for $12.00</span>';
    const el = document.getElementById('x') as Element;
    const out = merge(
      [
        {
          id: 'c1',
          pattern: 'price_bait',
          text: '3 for $12.00',
          context: '',
          proof: true,
          heuristicScore: 0.8,
          el,
          evidence: ['PROOF: multibuy-no-saving — 3 for $12.00 is $4.00 each; single price $3.99'],
        },
      ],
      [],
      true,
    );
    expect(out.findings[0]?.title).toBe('Price catch');
    expect(out.findings[0]?.band).toBe('high');
    expect(out.findings[0]?.explanation).toBe(
      'Buying several costs the same or more per item than buying one.',
    );
    expect(out.findings[0]?.note).toBe('3 for $12.00 is $4.00 each; single price $3.99');
  });
  it('accepts a price explanation, refuses a timer one', () => {
    const c = {
      id: 'c1',
      pattern: 'price_bait' as const,
      text: 'From $12.00',
      context: '',
      evidence: [],
    };
    expect(
      isUsableExplanation('The low price is for a deodorant, not the perfume you want.', c),
    ).toBe(true);
    expect(isUsableExplanation('This timer restarts when you reload, so it is not real.', c)).toBe(
      false,
    );
  });
});
