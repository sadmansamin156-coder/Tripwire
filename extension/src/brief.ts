// Tripwire – brief.ts
// [Ember, 6 Dec 2026] The buyer's brief: up to six answers on the first view (Site,
// Trackers, Pressure, Price, Reviews, Delivery), each a label, a state and one line,
// built from what the scan measured. Pure functions: no DOM, no chrome. A row never
// guesses: without its inputs it is not shown, except Site, Trackers and Pressure,
// which always answer. The Delivery row arrives with the delivery steps.
import type { Finding, PatternId } from './types.js';
import { STREAM_TITLES, computeTrustScore } from './merge.js';
import type { TrackerKind } from './detect/trackers.js';

export type BriefKey = 'site' | 'trackers' | 'pressure' | 'price' | 'reviews' | 'delivery';
export type BriefState = 'clear' | 'note' | 'warning';

export interface BriefRow {
  key: BriefKey;
  label: string;
  state: BriefState;
  line: string;
}

export interface BriefInput {
  isShop: boolean;
  /** [Ember, 8 Dec 2026] A page there to be watched: the list is "Before you watch". */
  stream?: { cost: 'paid' | 'free' | 'unknown' } | null | undefined;
  /** [Ember, 8 Dec 2026] `cost`: a paid extra added without the buyer asking (a box
   *  ticked for them, a switch already on, a line put in the cart). */
  findings: {
    /** [Ember, 8 Dec 2026] The finding's id: a point about it goes to its place. */
    id?: string | undefined;
    pattern: PatternId;
    title: string;
    note?: string | undefined;
    proven: boolean;
    cost?: boolean | undefined;
  }[];
  safety: {
    level: 'warning' | 'caution' | 'info' | 'ok';
    kind: 'site' | 'pay' | 'price';
    title: string;
    id?: string;
    /** [Ember, 8 Dec 2026] The note points at a place on the page. */
    placed?: boolean | undefined;
  }[];
  /** [Ember, 8 Dec 2026] Low-star reviews the page shows (or counts), and which of the
   *  three delivery facts the shop links a policy page for. */
  lowReviews?: { count: number; ratings: boolean; pct: boolean } | undefined;
  policy?: string[] | undefined;
  trackers: { kind: TrackerKind; company: string }[];
  beforeConsent: boolean;
  /** Trackers that loaded after Reject; 0 when Reject was not pressed. */
  afterReject: number;
  deals: number;
  reviews: { title: string }[];
  stars: { stated: number | null; average: number } | null;
  hasReviews: boolean;
  /** Suspects Granite is still judging: until it answers, Pressure does not say "none". */
  pending: number;
  /** [Ember, 6 Dec 2026] Checks the buyer switched off: a row that always answers says so. */
  off: string[];
  /** [Ember, 6 Dec 2026] What the page states on delivery and returns, each in its
   *  short form, and whether this is a page a purchase passes through. */
  delivery?: { arrives: string | null; shipping: string | null; returns: string | null } | null;
  buyingPage: boolean;
  /** [Ember, 6 Dec 2026] What past buyers' reviews on the page say, as Granite sorted
   *  them: reviews read, and the delivery outcomes with their counts. */
  /** [Ember, 6 Dec 2026] Granite is reading the page's reviews, or has read them. */
  buyersState?: 'reading' | 'read' | undefined;
  buyers?:
    | {
        total: number;
        delivery: { outcome: string; count: number }[];
      }
    | undefined;
}

export const PRICE_PATTERNS: PatternId[] = ['hidden_costs', 'price_bait', 'forced_continuity'];

const count = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

function siteRow(input: BriefInput): BriefRow {
  const notes = input.safety.filter((n) => n.kind !== 'price');
  const row = (state: BriefState, line: string): BriefRow => ({
    key: 'site',
    label: 'Site',
    state,
    line,
  });
  if (input.off.includes('site')) return row('clear', 'Switched off');
  const warning = notes.find((n) => n.level === 'warning');
  if (warning) return row('warning', warning.title);
  const caution = notes.find((n) => n.level === 'caution');
  if (caution) return row('note', caution.title);
  // The registry's date first: it is the one reassurance a shop cannot write for itself.
  const ok =
    notes.find((n) => n.level === 'ok' && n.id === 'site-age') ??
    notes.find((n) => n.level === 'ok');
  return row('clear', ok ? ok.title : 'Nothing odd about this address');
}

function trackersRow(input: BriefInput): BriefRow {
  const row = (state: BriefState, line: string): BriefRow => ({
    key: 'trackers',
    label: 'Trackers',
    state,
    line,
  });
  if (input.off.includes('trackers')) return row('clear', 'Switched off');
  if (input.afterReject > 0)
    return row('warning', `${String(input.afterReject)} kept loading after you pressed Reject`);
  const n = input.trackers.length;
  if (n === 0) return row('clear', 'No trackers found');
  const total = count(n, 'tracker', 'trackers');
  const replay = input.trackers.filter((t) => t.kind === 'replay').length;
  if (replay > 0) return row('note', `${total}, ${String(replay)} can record your screen`);
  if (input.beforeConsent)
    return row('note', `${total} loaded before you answered the cookie banner`);
  const companies = [...new Set(input.trackers.map((t) => t.company))].slice(0, 2).join(', ');
  return row('note', `${total}: ${companies}`);
}

function pressureRow(input: BriefInput): BriefRow {
  const row = (state: BriefState, line: string): BriefRow => ({
    key: 'pressure',
    // [Ember, 8 Dec 2026] Sir: "i was in movie website; why u write pressure trick…
    // thats for e-commerce". On a page to watch, the row answers for the player.
    label: input.stream ? 'Player' : 'Pressure',
    state,
    line,
  });
  const tricks = input.findings.filter((f) => !PRICE_PATTERNS.includes(f.pattern));
  const proven = tricks.filter((f) => f.proven);
  const first = proven[0];
  if (first)
    return row(
      'warning',
      `${count(tricks.length, 'trick', 'tricks')}, ${String(proven.length)} proven: ${first.note ?? first.title}`,
    );
  if (tricks.length > 0)
    return row('note', `${count(tricks.length, 'possible trick', 'possible tricks')}, none proven`);
  if (input.pending > 0)
    return row('note', `Granite is checking ${count(input.pending, 'suspect', 'suspects')}`);
  // A price trick lowers the score too: under a dial that reads "Some concerns" this
  // row does not say there were none, it says where they are.
  const priced = input.findings.some((f) => PRICE_PATTERNS.includes(f.pattern));
  if (input.stream && !priced) return row('clear', 'No hidden layer or false button found');
  return row('clear', priced ? 'No tricks apart from the price' : 'No pressure tricks');
}

function priceRow(input: BriefInput): BriefRow | null {
  // A fee or a price catch first; then an extra that was added for the buyer.
  const finding =
    input.findings.find((f) => PRICE_PATTERNS.includes(f.pattern)) ??
    input.findings.find((f) => f.cost);
  if (!input.isShop && !finding) return null;
  const row = (state: BriefState, line: string): BriefRow => ({
    key: 'price',
    label: 'Price',
    state,
    line,
  });
  if (finding) return row('warning', finding.note ?? finding.title);
  if (input.deals > 0) return row('note', `${count(input.deals, 'offer', 'offers')} worked out`);
  const history = input.safety.find((n) => n.kind === 'price');
  if (history) return row('note', history.title);
  return row('clear', 'The price is what it says');
}

function reviewsRow(input: BriefInput): BriefRow | null {
  if (!input.hasReviews) return null;
  const row = (state: BriefState, line: string): BriefRow => ({
    key: 'reviews',
    label: 'Reviews',
    state,
    line,
  });
  const first = input.reviews[0];
  if (first) return row('warning', first.title);
  if (input.stars) {
    const rating = (input.stars.stated ?? input.stars.average).toFixed(1);
    return row('clear', `${rating} stars from its star counts; the numbers agree`);
  }
  return row('clear', 'Reviews found; nothing odd measured');
}

/** What the page states on delivery and returns, then how past buyers' deliveries
 *  went. Shown when either has something to say, or on a buying page, where saying
 *  nothing is itself worth knowing. Buyers' outcomes alone decide a warning. */
function deliveryRow(input: BriefInput): BriefRow | null {
  if (input.off.includes('delivery')) return null;
  const facts = input.delivery;
  const stated = [facts?.arrives, facts?.shipping, facts?.returns].filter(
    (part): part is string => typeof part === 'string',
  );
  const sorted = input.buyers?.delivery ?? [];
  const n = sorted.reduce((sum, d) => sum + d.count, 0);
  if (stated.length === 0 && n === 0 && !input.buyingPage && !input.buyersState) return null;
  const of = (outcome: string): number => sorted.find((d) => d.outcome === outcome)?.count ?? 0;
  const row = (state: BriefState, line: string): BriefRow => ({
    key: 'delivery',
    label: 'Delivery',
    state,
    line,
  });
  const said = (k: number, what: string): string =>
    `${String(k)} of ${String(n)} buyers say it ${what}`;
  const lost = of('not_arrived');
  if (lost >= 2 || (n > 0 && lost * 5 >= n)) return row('warning', said(lost, 'never arrived'));
  if (of('late') > of('on_time')) return row('note', said(of('late'), 'came late'));
  if (stated.length === 0 && n === 0) {
    // [Ember, 6 Dec 2026] The row is there from the start and stays when Granite has
    // answered, so the findings below it never jump.
    if (input.buyersState === 'reading') return row('clear', 'Granite is reading the reviews');
    if (input.buyingPage) return row('note', 'No delivery date or returns policy stated');
    return row('clear', 'No review here mentions delivery');
  }
  // Nobody says it came on time: the row says what they do say.
  const buyers =
    n === 0
      ? []
      : of('on_time') > 0
        ? [said(of('on_time'), 'came on time')]
        : [said(of('damaged'), 'arrived damaged')];
  // [Ember, 6 Dec 2026] Not in the plan's table: when fewer than half of those who spoke
  // of delivery say it came on time, the row is a note. "2 of 6 came on time" in green
  // would read as good news.
  const quiet = facts?.returns !== 'No returns' && (n === 0 || of('on_time') * 2 >= n);
  return row(quiet ? 'clear' : 'note', [...stated, ...buyers].join('. '));
}

/** The rows, always in the same order: Site, Trackers, Pressure, Price, Reviews, Delivery. */
export function buildBrief(input: BriefInput): BriefRow[] {
  return [
    siteRow(input),
    trackersRow(input),
    pressureRow(input),
    priceRow(input),
    reviewsRow(input),
    deliveryRow(input),
  ].filter((r): r is BriefRow => r !== null);
}

// ── The score (Ember, 8 Dec 2026) ───────────────────────────────────────────
// Sir's order: "when u score, score the average of all, not specific". Until now only
// tricks took points off, so a site whose star rating did not add up, or whose trackers
// ran after Reject, still read 100. Now every area the brief shows has a score out of
// 100 and the Trust Score is their average. Pressure and Price keep the finer sum from
// their findings (type and how sure); the others go by what the row says: clear 100,
// a note 75, a warning 40. An area that is not shown, or is switched off, is left out,
// never counted as 100.

export interface Area {
  key: BriefKey;
  label: string;
  state: BriefState;
  score: number;
}

const STATE_SCORE: Record<BriefState, number> = { clear: 100, note: 75, warning: 40 };

type Scored = Pick<Finding, 'id' | 'pattern' | 'confidence' | 'band'>;

export function areaScores(input: BriefInput, findings: Scored[]): Area[] {
  // A paid extra added for the buyer is a price matter, whatever trick put it there.
  const costly = new Set(input.findings.filter((f) => f.cost).map((f) => f.id));
  const priced = (f: Scored): boolean => PRICE_PATTERNS.includes(f.pattern) || costly.has(f.id);
  return buildBrief(input)
    .filter((row) => !input.off.includes(row.key))
    .map(({ key, label, state }) => ({
      key,
      label,
      state,
      score:
        key === 'pressure'
          ? computeTrustScore(findings.filter((f) => !priced(f)))
          : key === 'price'
            ? computeTrustScore(findings.filter(priced))
            : STATE_SCORE[state],
    }));
}

/** The average, and the hold: with a warning in any area, or any trick shown to the
 *  visitor, the score may not pass 79. Without it one bad area among five clean ones
 *  averages to 95 and reads "Mostly clear". `held` is what the hold took off.
 *  [Ember, 8 Dec 2026] Sir's word: any trick shown holds it, not only one rated High.
 *  `shown` is the findings the visitor sees: a hidden low one holds nothing. */
export function averageScore(areas: Area[], shown: Scored[]): { score: number; held: number } {
  if (areas.length === 0) return { score: 100, held: 0 };
  const mean = Math.round(areas.reduce((sum, a) => sum + a.score, 0) / areas.length);
  const hold = areas.some((a) => a.state === 'warning') || shown.length > 0;
  const score = hold ? Math.min(mean, 79) : mean;
  return { score, held: mean - score };
}

// ── Before you buy ───────────────────────────────────────────────────────────
// [Ember, 8 Dec 2026] Sir's order: when the buyer goes to pay, a short list of what to
// check or put right first, built from what was found and from what the page leaves
// out. Each point says what to do. Shown on every page of the site while the buyer
// stays (Sir, 8 Dec: "not only payment"); at most five, the gravest first; none when
// there is nothing to check. What a page leaves out is said only where something is
// being bought (a product, the cart, the checkout): a home page owes no delivery date.

const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1).replace(/\.$/, '');

/** [Ember, 8 Dec 2026] Sir's order: "user should only tap it and see". Every point
 *  carries where it goes: a finding or a note on the page (its id), a delivery fact
 *  (`dlv:`), the shop's policy link (`find:`), the low-star reviews (`rev:low`), or,
 *  when there is no place on the page, the section of More that explains it (`more:`). */
export interface Point {
  text: string;
  go: string;
}

export function beforeYouBuy(input: BriefInput): Point[] {
  const rows = buildBrief(input);
  const row = (key: BriefKey): BriefRow | undefined => rows.find((r) => r.key === key);
  const points: Point[] = [];
  const add = (text: string, go: string | undefined, fallback: string): void => {
    points.push({ text, go: go ?? fallback });
  };

  // [Ember, 8 Dec 2026] Before you watch: on a streaming page these come first, each
  // going to its place; the points for a purchase follow (a paid service is one).
  if (input.stream) {
    const note = (id: string): BriefInput['safety'][number] | undefined =>
      input.safety.find((n) => n.id === id);
    const place = (n: BriefInput['safety'][number]): string | undefined =>
      n.placed ? n.id : undefined;
    const claim = note('site-brand-claim');
    const name = /^Says it is (.+), but this is not/.exec(claim?.title ?? '')?.[1];
    if (claim && name)
      add(`This is not ${name}'s own address: do not sign in here`, place(claim), 'more:site');
    const layer = input.findings.find((f) => f.title === STREAM_TITLES.layer);
    if (layer)
      add(
        'Your first click on the player goes elsewhere: see the layer',
        layer.id,
        'more:pressure',
      );
    const controls = input.findings.filter((f) => f.title === STREAM_TITLES.control);
    if (controls[0])
      add(
        controls.length === 1
          ? 'A button that says Play leads to another site: see which'
          : `${String(controls.length)} buttons that say Play lead to other sites: see which`,
        controls[0].id,
        'more:pressure',
      );
    const card = note('pay-free-card');
    if (card) add('Give no card for a free account: see where it asks', place(card), 'more:site');
    const update = note('site-fake-update');
    if (update)
      add('Install nothing to watch: a film plays in the browser', place(update), 'more:site');
    const allow = note('site-allow-bait');
    if (allow) add('Do not press Allow: it lets this site send adverts', place(allow), 'more:site');
    const ads = note('site-ads-likely');
    if (ads) add(`${ads.title}: close it, install nothing`, place(ads), 'more:site');
    if (note('site-popunder'))
      add(
        'Adverts may open by themselves: close them, install nothing',
        undefined,
        'more:trackers',
      );
  }

  const said = new Set([
    'site-brand-claim',
    'pay-free-card',
    'site-fake-update',
    'site-allow-bait',
  ]);
  const site = input.safety.find(
    (n) => n.kind !== 'price' && n.level === 'warning' && !(input.stream && said.has(n.id ?? '')),
  );
  if (site)
    add(
      `Hold your card details for now: ${lower(site.title)}`,
      site.placed ? site.id : undefined,
      'more:site',
    );

  for (const f of input.findings.filter((x) => x.cost)) {
    const adds = /Adds (\S+) to your order/.exec(f.note ?? '')?.[1];
    add(
      adds
        ? `Take off the extra you did not choose: it adds ${adds}`
        : 'Take off any extra you did not choose',
      f.id,
      'more:price',
    );
  }
  const fee = input.findings.find((f) => f.pattern === 'hidden_costs');
  if (fee)
    add(`Check the total before you pay: ${lower(fee.note ?? fee.title)}`, fee.id, 'more:price');
  const renews = input.findings.find((f) => f.pattern === 'forced_continuity');
  if (renews)
    add(
      'This renews by itself: note the price, the date and how to cancel',
      renews.id,
      'more:price',
    );

  for (const n of input.safety.filter((x) => x.id?.startsWith('site-notice')))
    add(
      `Read this before you pay: ${lower(n.title.replace(/^The shop's notice: /, ''))}`,
      n.id,
      'more:site',
    );

  // What the page leaves out.
  if (input.buyingPage && input.delivery !== undefined && !input.off.includes('delivery')) {
    const d = input.delivery;
    if (d?.returns === 'No returns')
      add('This sale is final: it cannot be sent back', 'dlv:returns', 'more:delivery');
    const missing = (
      [
        ['arrives', 'a delivery date'],
        ['shipping', 'the shipping cost'],
        ['returns', 'a returns policy'],
      ] as const
    ).filter(([part]) => !d?.[part]);
    if (missing.length > 0) {
      // The shop's own policy page, when it links one: the press goes to that link.
      const linked = missing.find(([part]) => input.policy?.includes(part));
      add(
        `Not stated on this page: ${missing.map(([, words]) => words).join(', ')}. ${linked ? "The shop's own page for it is here" : 'Find it before you pay'}`,
        linked ? `find:${linked[0]}` : undefined,
        'more:delivery',
      );
    }
  }
  const delivery = row('delivery');
  if (delivery?.state === 'warning')
    add(`${delivery.line}: pay in a way you can claim back`, undefined, 'more:delivery');
  const low = input.lowReviews;
  const reviews = row('reviews');
  if (reviews?.state === 'warning')
    add(
      `Read the low reviews first: ${lower(reviews.line)}`,
      low ? 'rev:low' : undefined,
      'more:reviews',
    );
  else if (low)
    add(
      low.ratings
        ? `See where the low ratings are: ${String(low.count)}${low.pct ? '%' : ''} of them are one or two stars`
        : `See the ${low.count === 1 ? 'low-star review' : `${String(low.count)} low-star reviews`} on this page`,
      'rev:low',
      'more:reviews',
    );

  const hurry = input.findings.find((f) => f.proven && !f.cost && f.pattern === 'fake_urgency');
  if (hurry) add('The countdown is not real: take the time you need', hurry.id, 'more:pressure');

  return points.filter((p, i) => points.findIndex((o) => o.text === p.text) === i).slice(0, 5);
}

/** The row that matters most: a Site warning, then any warning, then the first note. */
function gravest(rows: BriefRow[]): BriefRow | undefined {
  return (
    rows.find((r) => r.key === 'site' && r.state === 'warning') ??
    rows.find((r) => r.state === 'warning') ??
    rows.find((r) => r.state === 'note')
  );
}

/** The verdict written on the device: the most serious row first, then what to do. */
export function localVerdict(rows: BriefRow[], watching = false): string {
  const row = gravest(rows);
  if (!row) return 'Nothing here looks wrong.';
  // On a page to watch nobody is buying or being hurried: the advice is about the press.
  const advice = watching
    ? row.key === 'site' && row.state === 'warning'
      ? 'Do not enter card details here.'
      : row.state === 'note' && row.key !== 'site'
        ? 'Nothing found on the player.'
        : 'Look before you press play.'
    : row.state === 'note'
      ? 'Nothing here needs to hurry you.'
      : row.key === 'site'
        ? 'Do not enter card details here.'
        : 'Take your time before buying.';
  return `${row.line.replace(/[.\s]+$/, '')}. ${advice}`;
}

/** The rows as facts for Granite: "Site (warning): Uses the name Nike, but isn't nike.com". */
export function verdictFacts(rows: BriefRow[]): string[] {
  return rows.map((r) => `${r.label} (${r.state}): ${r.line}`.slice(0, 200));
}

/** The summary line beside the dial when there are no findings. */
export function calmSummary(rows: BriefRow[]): string {
  return rows.every((r) => r.state === 'clear')
    ? 'Nothing looked suspicious'
    : 'Other things to know below';
}
