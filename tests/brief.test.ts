// [Ember, 6 Dec 2026] The buyer's brief: every row in every state, from the wording
// table in the remaster plan. Delivery arrives with its own steps.
import { describe, expect, it } from 'vitest';
import {
  PRICE_PATTERNS,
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
