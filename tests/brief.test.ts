// [Ember, 6 Dec 2026] The buyer's brief: every row in every state, from the wording
// table in the remaster plan. Delivery arrives with its own steps.
import { describe, expect, it } from 'vitest';
import {
  PRICE_PATTERNS,
  areaScores,
  averageScore,
  beforeYouBuy,
  buildBrief,
  calmSummary,
  type BriefInput,
  type BriefRow,
} from '../extension/src/brief.js';

const base: BriefInput = {
  isShop: false,
  findings: [],
  safety: [],
  trackers: [],
  beforeConsent: false,
  afterReject: 0,
  deals: 0,
  reviews: [],
  stars: null,
  hasReviews: false,
  pending: 0,
  off: [],
  buyingPage: false,
};

const brief = (over: Partial<BriefInput>): BriefRow[] => buildBrief({ ...base, ...over });
const row = (over: Partial<BriefInput>, key: BriefRow['key']): BriefRow | undefined =>
  brief(over).find((r) => r.key === key);

describe('brief – which rows are shown', () => {
  it('a page that is not a shop answers on Site, Trackers and Pressure only', () => {
    expect(brief({}).map((r) => r.key)).toEqual(['site', 'trackers', 'pressure']);
    expect(brief({}).map((r) => r.label)).toEqual(['Site', 'Trackers', 'Pressure']);
  });

  it('a shop with nothing wrong: four rows, all clear', () => {
    const rows = brief({ isShop: true });
    expect(rows.map((r) => r.key)).toEqual(['site', 'trackers', 'pressure', 'price']);
    expect(rows.every((r) => r.state === 'clear')).toBe(true);
  });

  it('Price is shown off a shop when a price finding exists', () => {
    const rows = brief({
      findings: [{ pattern: 'hidden_costs', title: 'Hidden fee', proven: false }],
    });
    expect(rows.map((r) => r.key)).toEqual(['site', 'trackers', 'pressure', 'price']);
  });

  it('Reviews is shown only when the page has a rating or reviews, and always last', () => {
    expect(row({ isShop: true }, 'reviews')).toBeUndefined();
    expect(brief({ isShop: true, hasReviews: true }).map((r) => r.key)).toEqual([
      'site',
      'trackers',
      'pressure',
      'price',
      'reviews',
    ]);
  });

  it('Delivery is shown only with something to say, or on a buying page', () => {
    expect(row({ isShop: true, hasReviews: true }, 'delivery')).toBeUndefined();
    expect(row({ isShop: true, buyingPage: true }, 'delivery')).toBeDefined();
  });
});

describe('brief – Site', () => {
  it('warning: the title of the first warning note, from the site or the payment check', () => {
    const r = row(
      {
        safety: [
          { level: 'caution', kind: 'site', title: 'Only a free email address for contact' },
          { level: 'warning', kind: 'pay', title: 'Card details go to collect-pay.top' },
          { level: 'warning', kind: 'site', title: "Uses the name Nike, but isn't nike.com" },
        ],
      },
      'site',
    );
    expect(r).toMatchObject({ state: 'warning', line: 'Card details go to collect-pay.top' });
  });

  it('note: the title of the first caution', () => {
    const r = row(
      {
        safety: [
          { level: 'ok', kind: 'pay', title: 'Card details go to Stripe' },
          { level: 'caution', kind: 'site', title: 'Only a free email address for contact' },
        ],
      },
      'site',
    );
    expect(r).toMatchObject({ state: 'note', line: 'Only a free email address for contact' });
  });

  it("clear: the first ok note's title, else the plain line", () => {
    expect(
      row({ safety: [{ level: 'ok', kind: 'pay', title: 'Card details go to Stripe' }] }, 'site'),
    ).toMatchObject({ state: 'clear', line: 'Card details go to Stripe' });
    expect(row({}, 'site')).toMatchObject({
      state: 'clear',
      line: 'Nothing odd about this address',
    });
  });

  // [Ember, 6 Dec 2026] The registry's date is the one line a shop cannot write itself.
  it('clear: the registry line comes before any other reassurance', () => {
    expect(
      row(
        {
          safety: [
            { level: 'ok', kind: 'pay', title: 'Card details go to Stripe', id: 'pay-known' },
            { level: 'ok', kind: 'site', title: 'Registered 16 years ago', id: 'site-age' },
          ],
        },
        'site',
      ),
    ).toMatchObject({ state: 'clear', line: 'Registered 16 years ago' });
  });

  it('a price-history note belongs to Price, not Site', () => {
    const r = row(
      { safety: [{ level: 'caution', kind: 'price', title: 'Up from $40.00 to $49.00' }] },
      'site',
    );
    expect(r?.state).toBe('clear');
  });
});

describe('brief – Trackers', () => {
  const ads = { kind: 'ads' as const, company: 'Meta' };
  const stats = { kind: 'analytics' as const, company: 'Google' };
  const replay = { kind: 'replay' as const, company: 'Hotjar' };

  it('warning: what kept loading after Reject', () => {
    expect(row({ trackers: [ads, stats], afterReject: 2 }, 'trackers')).toMatchObject({
      state: 'warning',
      line: '2 kept loading after you pressed Reject',
    });
  });

  it('note: session recording comes first', () => {
    expect(row({ trackers: [ads, stats, replay], beforeConsent: true }, 'trackers')).toMatchObject({
      state: 'note',
      line: '3 trackers, 1 can record your screen',
    });
  });

  it('note: loaded before the cookie banner was answered', () => {
    expect(row({ trackers: [ads, stats], beforeConsent: true }, 'trackers')).toMatchObject({
      state: 'note',
      line: '2 trackers loaded before you answered the cookie banner',
    });
  });

  it('note: otherwise the count and the first two companies, each once', () => {
    expect(
      row({ trackers: [ads, ads, stats, { kind: 'tags', company: 'TikTok' }] }, 'trackers'),
    ).toMatchObject({ state: 'note', line: '4 trackers: Meta, Google' });
    expect(row({ trackers: [ads] }, 'trackers')?.line).toBe('1 tracker: Meta');
  });

  it('clear: none found', () => {
    expect(row({}, 'trackers')).toMatchObject({ state: 'clear', line: 'No trackers found' });
  });
});

describe('brief – Pressure', () => {
  it('warning: tricks with a proof, quoting the first proven measurement', () => {
    const r = row(
      {
        findings: [
          { pattern: 'confirmshaming', title: 'Guilt-trip wording', proven: false },
          {
            pattern: 'sneaking',
            title: 'Pre-ticked box',
            note: 'Ticked before you touched it',
            proven: true,
          },
          { pattern: 'fake_urgency', title: 'Countdown pressure', proven: true },
        ],
      },
      'pressure',
    );
    expect(r).toMatchObject({
      state: 'warning',
      line: '3 tricks, 2 proven: Ticked before you touched it',
    });
  });

  it('warning: a proven finding with no note gives its title', () => {
    expect(
      row(
        { findings: [{ pattern: 'fake_urgency', title: 'Countdown pressure', proven: true }] },
        'pressure',
      )?.line,
    ).toBe('1 trick, 1 proven: Countdown pressure');
  });

  it('note: possible tricks, none proven', () => {
    expect(
      row(
        {
          findings: [
            { pattern: 'confirmshaming', title: 'Guilt-trip wording', proven: false },
            { pattern: 'false_scarcity', title: 'Stock pressure', proven: false },
          ],
        },
        'pressure',
      ),
    ).toMatchObject({ state: 'note', line: '2 possible tricks, none proven' });
  });

  it('price findings are not counted as pressure', () => {
    for (const pattern of PRICE_PATTERNS) {
      expect(
        row({ findings: [{ pattern, title: 'A price trick', proven: true }] }, 'pressure'),
      ).toMatchObject({ state: 'clear', line: 'No tricks apart from the price' });
    }
  });

  it('does not say "none" while Granite is still judging suspects', () => {
    expect(row({ pending: 2 }, 'pressure')).toMatchObject({
      state: 'note',
      line: 'Granite is checking 2 suspects',
    });
    expect(row({}, 'pressure')).toMatchObject({ state: 'clear', line: 'No pressure tricks' });
  });
});

describe('brief – Price', () => {
  it('warning: the note of the first price finding, else its title', () => {
    expect(
      row(
        {
          isShop: true,
          deals: 2,
          findings: [
            {
              pattern: 'hidden_costs',
              title: 'Hidden fee',
              note: 'Advertised $49.00, now $61.45 at checkout',
              proven: true,
            },
          ],
        },
        'price',
      ),
    ).toMatchObject({ state: 'warning', line: 'Advertised $49.00, now $61.45 at checkout' });
    expect(
      row(
        {
          isShop: true,
          findings: [{ pattern: 'price_bait', title: 'Price bait', proven: false }],
        },
        'price',
      ),
    ).toMatchObject({ state: 'warning', line: 'Price bait' });
  });

  it('note: offers worked out, or the price-history note', () => {
    expect(row({ isShop: true, deals: 3 }, 'price')).toMatchObject({
      state: 'note',
      line: '3 offers worked out',
    });
    expect(row({ isShop: true, deals: 1 }, 'price')?.line).toBe('1 offer worked out');
    expect(
      row(
        {
          isShop: true,
          safety: [{ level: 'info', kind: 'price', title: 'Same price, $49.00, since 1 Dec' }],
        },
        'price',
      ),
    ).toMatchObject({ state: 'note', line: 'Same price, $49.00, since 1 Dec' });
  });

  // [Ember, 8 Dec 2026] An extra added for the buyer is a price matter, not only pressure.
  it('warning: a paid extra that was added for you', () => {
    const rows = brief({
      findings: [
        {
          pattern: 'sneaking',
          title: 'Switched on for you',
          note: 'Adds $2.98 to your order, in 11px print. Already switched on',
          proven: false,
          cost: true,
        },
      ],
    });
    expect(rows.find((r) => r.key === 'price')).toMatchObject({
      state: 'warning',
      line: 'Adds $2.98 to your order, in 11px print. Already switched on',
    });
  });

  it('clear: the price is what it says', () => {
    expect(row({ isShop: true }, 'price')).toMatchObject({
      state: 'clear',
      line: 'The price is what it says',
    });
  });
});

describe('brief – Reviews', () => {
  it('warning: the title of the first review note', () => {
    expect(
      row(
        {
          hasReviews: true,
          reviews: [
            { title: 'Says 4.8 stars; its own breakdown averages 3.2' },
            { title: '3 reviews are word-for-word copies' },
          ],
          stars: { stated: 4.8, average: 3.2 },
        },
        'reviews',
      ),
    ).toMatchObject({ state: 'warning', line: 'Says 4.8 stars; its own breakdown averages 3.2' });
  });

  it('clear: the star counts agree with the rating', () => {
    expect(
      row({ hasReviews: true, stars: { stated: 4.6, average: 4.6 } }, 'reviews'),
    ).toMatchObject({
      state: 'clear',
      line: '4.6 stars from its star counts; the numbers agree',
    });
    expect(row({ hasReviews: true, stars: { stated: null, average: 4 } }, 'reviews')?.line).toBe(
      '4.0 stars from its star counts; the numbers agree',
    );
  });

  it('clear: reviews with no star breakdown', () => {
    expect(row({ hasReviews: true }, 'reviews')).toMatchObject({
      state: 'clear',
      line: 'Reviews found; nothing odd measured',
    });
  });
});

// [Ember, 6 Dec 2026] A check the buyer switched off is not passed off as a clean answer.
describe('brief – checks switched off', () => {
  it('Site and Trackers say so, whatever was on the page', () => {
    const rows = brief({
      off: ['site', 'trackers'],
      safety: [{ level: 'warning', kind: 'site', title: "Uses the name Nike, but isn't nike.com" }],
      trackers: [{ kind: 'ads', company: 'Meta' }],
    });
    expect(rows.find((r) => r.key === 'site')).toMatchObject({
      state: 'clear',
      line: 'Switched off',
    });
    expect(rows.find((r) => r.key === 'trackers')).toMatchObject({
      state: 'clear',
      line: 'Switched off',
    });
  });
});

describe('brief – the summary beside the dial', () => {
  it('every row clear: nothing looked suspicious', () => {
    expect(calmSummary(brief({ isShop: true, hasReviews: true }))).toBe(
      'Nothing looked suspicious',
    );
  });

  it('a note or a warning: other things to know below', () => {
    expect(calmSummary(brief({ deals: 1, isShop: true }))).toBe('Other things to know below');
    expect(calmSummary(brief({ hasReviews: true, reviews: [{ title: 'Says 4.8 stars' }] }))).toBe(
      'Other things to know below',
    );
  });
});

// [Ember, 6 Dec 2026] Delivery: what the page states, beside what buyers got.
describe('brief – Delivery', () => {
  const stated = {
    arrives: 'Arrives 12 to 15 Dec',
    shipping: '$6.95 shipping',
    returns: 'Returns within 30 days',
  };
  const buyers = (on: number, late: number, lost: number) => ({
    total: 20,
    delivery: [
      { outcome: 'on_time', count: on },
      { outcome: 'late', count: late },
      { outcome: 'not_arrived', count: lost },
    ].filter((d) => d.count > 0),
  });

  it('clear: the parts the page states, in order, using only those found', () => {
    expect(row({ isShop: true, delivery: stated }, 'delivery')).toMatchObject({
      state: 'clear',
      line: 'Arrives 12 to 15 Dec. $6.95 shipping. Returns within 30 days',
    });
    expect(
      row(
        { isShop: true, delivery: { arrives: null, shipping: 'Free shipping', returns: null } },
        'delivery',
      )?.line,
    ).toBe('Free shipping');
  });

  it('clear: then how many buyers say it came on time', () => {
    expect(
      row({ isShop: true, delivery: stated, buyers: buyers(4, 1, 0) }, 'delivery'),
    ).toMatchObject({
      state: 'clear',
      line: 'Arrives 12 to 15 Dec. $6.95 shipping. Returns within 30 days. 4 of 5 buyers say it came on time',
    });
  });

  it('note: "No returns" is never a clear answer', () => {
    expect(
      row(
        { isShop: true, delivery: { arrives: null, shipping: null, returns: 'No returns' } },
        'delivery',
      ),
    ).toMatchObject({ state: 'note', line: 'No returns' });
  });

  it('note: a buying page that states nothing', () => {
    expect(row({ isShop: true, buyingPage: true }, 'delivery')).toMatchObject({
      state: 'note',
      line: 'No delivery date or returns policy stated',
    });
  });

  it("buyers' outcomes still decide: late outnumbering on time, and never arrived", () => {
    expect(
      row({ isShop: true, delivery: stated, buyers: buyers(1, 3, 0) }, 'delivery'),
    ).toMatchObject({
      state: 'note',
      line: '3 of 4 buyers say it came late',
    });
    expect(
      row({ isShop: true, delivery: stated, buyers: buyers(5, 0, 2) }, 'delivery'),
    ).toMatchObject({
      state: 'warning',
      line: '2 of 7 buyers say it never arrived',
    });
  });

  it('switched off: no row at all', () => {
    expect(
      row({ isShop: true, buyingPage: true, delivery: stated, off: ['delivery'] }, 'delivery'),
    ).toBeUndefined();
  });
});

// [Ember, 8 Dec 2026] Sir's order: points to check before paying.
describe('before you buy', () => {
  const points = (over: Partial<BriefInput>) =>
    beforeYouBuy({ ...base, buyingPage: true, ...over });
  const list = (over: Partial<BriefInput>): string[] => points(over).map((p) => p.text);
  const stated = {
    arrives: 'Arrives 12 to 15 Dec',
    shipping: 'Free shipping',
    returns: 'Returns within 30 days',
  };

  // [Ember, 8 Dec 2026] Sir's order: "user should only tap it and see".
  it('every point goes somewhere: the place on the page, or the section that explains it', () => {
    const got = points({
      delivery: { arrives: null, shipping: null, returns: 'No returns' },
      policy: ['shipping', 'arrives'],
      findings: [
        {
          id: 'f1',
          pattern: 'sneaking',
          title: 'Pre-ticked box',
          note: 'Adds $6.99 to your order',
          proven: true,
          cost: true,
        },
        { id: 'f2', pattern: 'hidden_costs', title: 'Hidden fee', proven: true },
      ],
      safety: [
        { level: 'warning', kind: 'site', title: 'No returns page', id: 'site-pages' },
        {
          level: 'caution',
          kind: 'site',
          title: 'The shop\'s notice: "Warning: final sale"',
          id: 'site-notice-1',
          placed: true,
        },
      ],
    });
    expect(got.map((p) => p.go)).toEqual(['more:site', 'f1', 'f2', 'site-notice-1', 'dlv:returns']);
    for (const p of got) expect(p.go).not.toBe('');
  });

  it("what the page leaves out goes to the shop's own policy link when it has one", () => {
    const missing = { arrives: 'Arrives 12 to 15 Dec', shipping: 'Free shipping', returns: null };
    expect(points({ delivery: missing, policy: ['returns'] })).toEqual([
      {
        text: "Not stated on this page: a returns policy. The shop's own page for it is here",
        go: 'find:returns',
      },
    ]);
    expect(points({ delivery: missing })[0]?.go).toBe('more:delivery');
  });

  it('low-star reviews are one press away, whether or not the reviews look wrong', () => {
    expect(
      points({ delivery: stated, lowReviews: { count: 3, ratings: false, pct: false } }),
    ).toEqual([{ text: 'See the 3 low-star reviews on this page', go: 'rev:low' }]);
    expect(
      list({ delivery: stated, lowReviews: { count: 1, ratings: false, pct: false } }),
    ).toEqual(['See the low-star review on this page']);
    expect(
      list({ delivery: stated, lowReviews: { count: 350, ratings: true, pct: false } }),
    ).toEqual(['See where the low ratings are: 350 of them are one or two stars']);
    const wrong = points({
      delivery: stated,
      hasReviews: true,
      reviews: [{ title: 'Says 4.8 stars; its own breakdown averages 3.2' }],
      lowReviews: { count: 350, ratings: true, pct: false },
    });
    expect(wrong).toEqual([
      {
        text: 'Read the low reviews first: says 4.8 stars; its own breakdown averages 3.2',
        go: 'rev:low',
      },
    ]);
  });

  it('a proven false countdown goes to the countdown', () => {
    expect(
      points({
        delivery: stated,
        findings: [
          { id: 'c9', pattern: 'fake_urgency', title: 'Countdown pressure', proven: true },
        ],
      }).at(-1),
    ).toEqual({ text: 'The countdown is not real: take the time you need', go: 'c9' });
  });

  it('says nothing when there is nothing to check', () => {
    expect(
      list({
        delivery: {
          arrives: 'Arrives 12 to 15 Dec',
          shipping: 'Free shipping',
          returns: 'Returns within 30 days',
        },
      }),
    ).toEqual([]);
  });

  it('names what the page leaves out, in one point', () => {
    expect(list({ delivery: { arrives: null, shipping: 'Free shipping', returns: null } })).toEqual(
      ['Not stated on this page: a delivery date, a returns policy. Find it before you pay'],
    );
    expect(list({ delivery: null })).toEqual([
      'Not stated on this page: a delivery date, the shipping cost, a returns policy. Find it before you pay',
    ]);
    // The delivery check switched off: Tripwire did not look, so it does not say.
    expect(list({ delivery: null, off: ['delivery'] })).toEqual([]);
  });

  it('off a buying page, says what was found but not what is left out', () => {
    expect(list({ buyingPage: false, delivery: null })).toEqual([]);
    expect(
      list({
        buyingPage: false,
        delivery: null,
        safety: [
          {
            level: 'caution',
            kind: 'site',
            title: 'Sold as is, with no warranty',
            id: 'site-notice-as-is',
          },
        ],
      }),
    ).toEqual(['Read this before you pay: sold as is, with no warranty']);
  });

  it('puts the gravest first: the site, the extras, the fee, the notice, the final sale', () => {
    expect(
      list({
        safety: [
          {
            level: 'warning',
            kind: 'site',
            title: 'No returns, shipping, privacy, terms or contact page',
            id: 'site-pages',
          },
          {
            level: 'caution',
            kind: 'site',
            title: 'Restocking fee of 15% on returns',
            id: 'site-notice-restocking',
          },
        ],
        findings: [
          {
            pattern: 'sneaking',
            title: 'Pre-ticked box',
            note: 'Adds $6.99 to your order. Ticked before you touched it',
            proven: true,
            cost: true,
          },
          {
            pattern: 'hidden_costs',
            title: 'Hidden fee',
            note: 'Advertised $49.00, now $68.36 at checkout',
            proven: true,
          },
        ],
        delivery: {
          arrives: 'Arrives 12 to 15 Dec',
          shipping: 'Free shipping',
          returns: 'No returns',
        },
      }),
    ).toEqual([
      'Hold your card details for now: no returns, shipping, privacy, terms or contact page',
      'Take off the extra you did not choose: it adds $6.99',
      'Check the total before you pay: advertised $49.00, now $68.36 at checkout',
      'Read this before you pay: restocking fee of 15% on returns',
      'This sale is final: it cannot be sent back',
    ]);
  });

  it('never gives more than five points, and never the same one twice', () => {
    const extra = {
      pattern: 'sneaking' as const,
      title: 'Pre-ticked box',
      note: 'Adds $2.00 to your order',
      proven: true,
      cost: true,
    };
    const points = list({
      findings: [extra, extra, extra, extra, extra, extra, extra],
      delivery: null,
    });
    expect(points).toEqual([
      'Take off the extra you did not choose: it adds $2.00',
      'Not stated on this page: a delivery date, the shipping cost, a returns policy. Find it before you pay',
    ]);
    expect(points.length).toBeLessThanOrEqual(5);
  });

  it('a proven countdown: take the time you need', () => {
    expect(
      list({
        findings: [
          {
            pattern: 'fake_urgency',
            title: 'Countdown pressure',
            note: 'Timer read 14:59 after a reload',
            proven: true,
          },
        ],
        delivery: {
          arrives: 'Arrives tomorrow',
          shipping: 'Free shipping',
          returns: 'Returns within 30 days',
        },
      }),
    ).toEqual(['The countdown is not real: take the time you need']);
  });
});

// [Ember, 8 Dec 2026] Sir's order: the Trust Score is the average of every area.
describe('score – the average of every area', () => {
  const f = (
    id: string,
    pattern: 'fake_urgency' | 'hidden_costs' | 'sneaking',
    confidence: number,
  ) => ({ id, pattern, confidence, band: confidence >= 0.8 ? 'high' : 'medium' }) as const;
  const scored = (over: Partial<BriefInput>, findings: ReturnType<typeof f>[] = []) => {
    const input = {
      ...base,
      ...over,
      findings: findings.map((x) => ({
        id: x.id,
        pattern: x.pattern,
        title: x.id,
        proven: false,
        ...over.findings?.find((o) => o.id === x.id),
      })),
    };
    const areas = areaScores(input, findings);
    return { areas, ...averageScore(areas, findings) };
  };
  const of = (areas: { key: string; score: number }[]): Record<string, number> =>
    Object.fromEntries(areas.map((a) => [a.key, a.score]));

  it('every area clear is 100', () => {
    const got = scored({ isShop: true });
    expect(of(got.areas)).toEqual({ site: 100, trackers: 100, pressure: 100, price: 100 });
    expect(got).toMatchObject({ score: 100, held: 0 });
  });

  it('a note in one area of three lowers the average: trackers that can record the screen', () => {
    const got = scored({ trackers: [{ kind: 'replay', company: 'Hotjar' }] });
    expect(of(got.areas)).toEqual({ site: 100, trackers: 75, pressure: 100 });
    expect(got).toMatchObject({ score: 92, held: 0 }); // (100 + 75 + 100) / 3
  });

  it('an area that never moved the dial before does now: a rating that does not add up', () => {
    const got = scored({ isShop: true, hasReviews: true, reviews: [{ title: 'Says 4.8 stars' }] });
    expect(of(got.areas).reviews).toBe(40);
    // (100 + 100 + 100 + 100 + 40) / 5 = 88, held at 79 by the warning.
    expect(got).toMatchObject({ score: 79, held: 9 });
  });

  it('Pressure and Price keep the finer sum, each from its own findings', () => {
    const got = scored({ isShop: true }, [
      f('t', 'fake_urgency', 0.6), // 15 x 0.6 = 9 off Pressure
      f('h', 'hidden_costs', 0.5), // 18 x 0.5 = 9 off Price
    ]);
    expect(of(got.areas)).toMatchObject({ pressure: 91, price: 91 });
  });

  it('a paid extra added for the buyer counts against Price, not Pressure', () => {
    const got = scored({ isShop: true, findings: [{ id: 's', cost: true } as never] }, [
      f('s', 'sneaking', 0.79),
    ]);
    expect(of(got.areas)).toMatchObject({ pressure: 100, price: 89 }); // 14 x 0.79 = 11
  });

  it('any trick shown holds the score at 79, whatever the average', () => {
    const got = scored({}, [f('t', 'fake_urgency', 0.6)]);
    expect(of(got.areas).pressure).toBe(91);
    expect(got).toMatchObject({ score: 79, held: 18 }); // (100 + 100 + 91) / 3 = 97
  });

  it('a hidden low-confidence finding holds nothing', () => {
    const areas = [{ key: 'pressure', label: 'Pressure', state: 'clear', score: 100 }] as never;
    expect(averageScore(areas, [])).toEqual({ score: 100, held: 0 });
  });

  it('an area switched off is left out, not counted as 100', () => {
    const got = scored({
      off: ['trackers'],
      safety: [{ level: 'caution', kind: 'site', title: 'x' }],
    });
    expect(of(got.areas)).toEqual({ site: 75, pressure: 100 });
    expect(got.score).toBe(88);
  });
});

// [Ember, 8 Dec 2026] Before you watch: the streaming points, their order and where each goes.
describe('before you watch', () => {
  const warn = (id: string, title: string, placed = true) =>
    ({
      id,
      level: 'warning',
      kind: id.startsWith('pay-') ? 'pay' : 'site',
      title,
      placed,
    }) as const;
  const finding = (id: string, title: string) =>
    ({ id, pattern: 'disguised_ads', title, proven: true }) as const;
  const watch = (over: Partial<BriefInput>) =>
    beforeYouBuy({ ...base, stream: { cost: 'free' }, ...over });

  it('the six points, in order, each with its place; the cap of five holds', () => {
    const all = watch({
      findings: [
        finding('s1', 'Invisible layer over the player'),
        finding('s2', 'A Play button that leads elsewhere'),
        finding('s3', 'A Play button that leads elsewhere'),
      ],
      safety: [
        warn('pay-free-card', 'Says it is free and asks for a card'),
        warn('site-fake-update', 'Asks you to install something to watch'),
        warn('site-allow-bait', 'Asks you to press Allow to keep watching'),
        { id: 'site-popunder', level: 'caution', kind: 'site', title: 'Adverts here can open' },
      ],
    });
    expect(all).toEqual([
      { text: 'Your first click on the player goes elsewhere: see the layer', go: 's1' },
      { text: '2 buttons that say Play lead to other sites: see which', go: 's2' },
      { text: 'Give no card for a free account: see where it asks', go: 'pay-free-card' },
      { text: 'Install nothing to watch: a film plays in the browser', go: 'site-fake-update' },
      { text: 'Do not press Allow: it lets this site send adverts', go: 'site-allow-bait' },
    ]);
  });

  it('adverts that open by themselves go to Trackers under More; one button is said as one', () => {
    expect(
      watch({
        findings: [finding('s2', 'A Play button that leads elsewhere')],
        safety: [{ id: 'site-popunder', level: 'caution', kind: 'site', title: 'Adverts' }],
      }),
    ).toEqual([
      { text: 'A button that says Play leads to another site: see which', go: 's2' },
      { text: 'Adverts may open by themselves: close them, install nothing', go: 'more:trackers' },
    ]);
  });

  it('a page that is not the real one says so first, once, and not again as a card warning', () => {
    const got = watch({
      safety: [warn('site-brand-claim', 'Says it is Netflix, but this is not netflix.com', false)],
    });
    expect(got).toEqual([
      { text: "This is not Netflix's own address: do not sign in here", go: 'more:site' },
    ]);
  });

  it('a paid service with a trial that renews gives the renewal point', () => {
    const got = beforeYouBuy({
      ...base,
      stream: { cost: 'paid' },
      findings: [
        { id: 'r', pattern: 'forced_continuity', title: 'Hidden subscription', proven: false },
      ],
    });
    expect(got.map((p) => p.text)).toEqual([
      'This renews by itself: note the price, the date and how to cancel',
    ]);
  });

  it('none of it on a page that is not a streaming page', () => {
    expect(
      beforeYouBuy({ ...base, findings: [finding('s1', 'Invisible layer over the player')] }),
    ).toEqual([]);
  });
});
