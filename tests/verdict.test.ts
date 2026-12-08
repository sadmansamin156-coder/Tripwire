// [Ember, 6 Dec 2026] The verdict sentence: Granite's is checked before it is shown,
// and the device's own covers every ending.
import { describe, expect, it } from 'vitest';
import { isUsableVerdict, writeVerdict, VerdictRequestSchema } from '../proxy/src/verdict.js';
import { onlyKnownNumbers } from '../proxy/src/report.js';
import { verdictUrl } from '../extension/src/proxyClient.js';
import { buildBrief, localVerdict, verdictFacts, type BriefInput } from '../extension/src/brief.js';

const facts = [
  'Site (clear): Nothing odd about this address',
  'Trackers (note): 4 trackers, 1 can record your screen',
  'Pressure (warning): 3 tricks, 2 proven: Ticked before you touched it',
  'Price (warning): Advertised $49.00, now $61.45 at checkout',
];

const base: BriefInput = {
  isShop: true,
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

describe('verdict – what Granite may say', () => {
  it('passes a good sentence built from the facts', () => {
    expect(
      isUsableVerdict(
        'The price rose from $49.00 to $61.45 at checkout, and 2 of the 3 tricks are proven. Take your time and untick what was ticked for you.',
        facts,
      ),
    ).toBe(true);
  });

  it('refuses an invented number', () => {
    expect(
      isUsableVerdict(
        'The price rose by $12.45 at checkout, so take your time before you decide to buy here.',
        facts,
      ),
    ).toBe(false);
    expect(onlyKnownNumbers('2 of 3 tricks', facts)).toBe(true);
    expect(onlyKnownNumbers('7 tricks', facts)).toBe(false);
  });

  it('refuses a legal conclusion, and the word fake', () => {
    for (const word of ['a scam', 'fraud', 'illegal', 'fake', 'fakes'])
      expect(
        isUsableVerdict(
          `This website looks like ${word} to me, so you should take your time before buying.`,
          facts,
        ),
        word,
      ).toBe(false);
  });

  // [Ember, 6 Dec 2026] What live Granite wrote of the Demo Shop's product page.
  it('refuses a sentence that condemns the site', () => {
    expect(
      isUsableVerdict(
        "The timer read 14:59 after a reload, indicating it's not a real site. Check the price and delivery details carefully.",
        [
          'Pressure (warning): 3 tricks, 1 proven: Timer read 14:59 after a reload; a real one would read 14:30',
        ],
      ),
    ).toBe(false);
    expect(
      isUsableVerdict(
        'The timer read 14:59 after a reload; a real one would read 14:30. Take your time before buying.',
        [
          'Pressure (warning): 3 tricks, 1 proven: Timer read 14:59 after a reload; a real one would read 14:30',
        ],
      ),
    ).toBe(true);
  });

  it('refuses the facts read back, and any vouching for the site', () => {
    expect(
      isUsableVerdict(
        'Site (clear): Nothing odd about this address. Take your time before you buy anything.',
        facts,
      ),
    ).toBe(false);
    for (const vouch of ['safe', 'legitimate', 'trustworthy', 'good to go'])
      expect(
        isUsableVerdict(`This website is ${vouch}, so there are no pressure tricks here.`, facts),
        vouch,
      ).toBe(false);
  });

  it('a Site warning must reach the reader as advice about their card', () => {
    const nike = [
      "Site (warning): Uses the name Nike, but isn't nike.com",
      'Price (warning): Hidden fee',
    ];
    expect(
      isUsableVerdict(
        'Be aware of a hidden fee on this site. Check all costs before proceeding.',
        nike,
      ),
    ).toBe(false);
    expect(
      isUsableVerdict(
        "This site uses the name Nike but isn't nike.com. Do not enter your card details here.",
        nike,
      ),
    ).toBe(true);
  });

  it('refuses a sentence too short or too long, and a list', () => {
    expect(isUsableVerdict('Take your time.', facts)).toBe(false);
    expect(isUsableVerdict(`${'You should take your time here. '.repeat(9)}`, facts)).toBe(false);
    expect(
      isUsableVerdict('- The price changed at checkout\n- Take your time before buying it', facts),
    ).toBe(false);
  });
});

describe('verdict – the proxy call', () => {
  it('the mock backend has no sentence to give, and makes no call', async () => {
    let called = false;
    const fetchImpl = (() => {
      called = true;
      return Promise.reject(new Error('no network in tests'));
    }) as unknown as typeof fetch;
    expect(await writeVerdict(facts, 'mock', fetchImpl)).toEqual({ verdict: null });
    expect(called).toBe(false);
  });

  const ollama = (content: string, ok = true): typeof fetch =>
    (() =>
      Promise.resolve({
        ok,
        status: ok ? 200 : 500,
        json: () => Promise.resolve({ message: { content } }),
      })) as unknown as typeof fetch;

  it('a usable answer is returned, tidied onto one line', async () => {
    const said =
      'The price rose from $49.00 to $61.45 at checkout.\nTake your time and check the total before you pay.';
    expect(await writeVerdict(facts, 'ollama', ollama(said))).toEqual({
      verdict: said.replace('\n', ' '),
    });
  });

  it('an unusable answer, a failed call or an unreachable Granite gives null', async () => {
    expect(
      await writeVerdict(
        facts,
        'ollama',
        ollama('This is a scam, so do not buy anything here at all.'),
      ),
    ).toEqual({ verdict: null });
    expect(await writeVerdict(facts, 'ollama', ollama('', false))).toEqual({ verdict: null });
    const down = (() => Promise.reject(new Error('refused'))) as unknown as typeof fetch;
    expect(await writeVerdict(facts, 'ollama', down)).toEqual({ verdict: null });
  });

  it('accepts one to six facts of at most 200 characters', () => {
    expect(VerdictRequestSchema.safeParse({ facts }).success).toBe(true);
    expect(VerdictRequestSchema.safeParse({ facts: [] }).success).toBe(false);
    expect(VerdictRequestSchema.safeParse({ facts: Array(7).fill('x') }).success).toBe(false);
    expect(VerdictRequestSchema.safeParse({ facts: ['x'.repeat(201)] }).success).toBe(false);
  });

  it('the verdict address sits beside the classify one', () => {
    expect(verdictUrl('http://localhost:3001/classify')).toBe('http://localhost:3001/verdict');
    expect(verdictUrl('http://localhost:3001/')).toBe('http://localhost:3001/verdict');
  });
});

describe('verdict – written on the device', () => {
  it('a Site warning leads, and ends on the card details', () => {
    const rows = buildBrief({
      ...base,
      safety: [{ level: 'warning', kind: 'site', title: "Uses the name Nike, but isn't nike.com" }],
      findings: [{ pattern: 'sneaking', title: 'Pre-ticked box', proven: true }],
    });
    expect(localVerdict(rows)).toBe(
      "Uses the name Nike, but isn't nike.com. Do not enter card details here.",
    );
  });

  it('any other warning ends on taking your time', () => {
    const rows = buildBrief({
      ...base,
      trackers: [{ kind: 'ads', company: 'Meta' }],
      findings: [
        {
          pattern: 'hidden_costs',
          title: 'Hidden fee',
          note: 'Advertised $49.00, now $61.45 at checkout',
          proven: true,
        },
      ],
    });
    expect(localVerdict(rows)).toBe(
      'Advertised $49.00, now $61.45 at checkout. Take your time before buying.',
    );
  });

  it('only notes: nothing needs to hurry you', () => {
    const rows = buildBrief({ ...base, trackers: [{ kind: 'ads', company: 'Meta' }] });
    expect(localVerdict(rows)).toBe('1 tracker: Meta. Nothing here needs to hurry you.');
  });

  it('all clear: nothing here looks wrong', () => {
    expect(localVerdict(buildBrief(base))).toBe('Nothing here looks wrong.');
  });

  it('the rows go to Granite as labelled facts', () => {
    const rows = buildBrief({ ...base, trackers: [{ kind: 'ads', company: 'Meta' }] });
    expect(verdictFacts(rows)).toEqual([
      'Site (clear): Nothing odd about this address',
      'Trackers (note): 1 tracker: Meta',
      'Pressure (clear): No pressure tricks',
      'Price (clear): The price is what it says',
    ]);
  });
});
