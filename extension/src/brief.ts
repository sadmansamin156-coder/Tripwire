// Tripwire – brief.ts
// [Ember, 6 Dec 2026] The buyer's brief: up to six answers on the first view (Site,
// Trackers, Pressure, Price, Reviews, Delivery), each a label, a state and one line,
// built from what the scan measured. Pure functions: no DOM, no chrome. A row never
// guesses: without its inputs it is not shown, except Site, Trackers and Pressure,
// which always answer. The Delivery row arrives with the delivery steps.
import type { PatternId } from './types.js';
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
  findings: { pattern: PatternId; title: string; note?: string | undefined; proven: boolean }[];
  safety: {
    level: 'warning' | 'caution' | 'info' | 'ok';
    kind: 'site' | 'pay' | 'price';
    title: string;
    id?: string;
  }[];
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
  /** [Ember, 6 Dec 2026] What past buyers' reviews on the page say, as Granite sorted
   *  them: reviews read, delivery outcomes with their counts, the commonest complaint. */
  buyers?:
    | {
        total: number;
        delivery: { outcome: string; count: number }[];
        topComplaint?: { line: string; count: number } | undefined;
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
    label: 'Pressure',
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
  // A price trick lowers the score too: under a dial that reads "Some pressure" this
  // row does not say there were none, it says where they are.
  const priced = input.findings.some((f) => PRICE_PATTERNS.includes(f.pattern));
  return row('clear', priced ? 'No tricks apart from the price' : 'No pressure tricks');
}

function priceRow(input: BriefInput): BriefRow | null {
  const finding = input.findings.find((f) => PRICE_PATTERNS.includes(f.pattern));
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

/** A clear Reviews row names the commonest complaint; a quarter of the reviews saying
 *  it makes the row a note. */
function withComplaint(r: BriefRow | null, input: BriefInput): BriefRow | null {
  const top = input.buyers?.topComplaint;
  if (r?.state !== 'clear' || !top || !input.buyers) return r;
  return {
    ...r,
    state: top.count * 4 >= input.buyers.total ? 'note' : 'clear',
    line: `${r.line}. Most common complaint: ${top.line}`,
  };
}

/** How past buyers' deliveries went, from their reviews on this page. */
function deliveryRow(input: BriefInput): BriefRow | null {
  const sorted = input.buyers?.delivery ?? [];
  const n = sorted.reduce((sum, d) => sum + d.count, 0);
  if (n === 0) return null;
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
  if (lost >= 2 || lost * 5 >= n) return row('warning', said(lost, 'never arrived'));
  if (of('late') > of('on_time')) return row('note', said(of('late'), 'came late'));
  if (of('on_time') > 0) return row('clear', said(of('on_time'), 'came on time'));
  // Nobody says it came on time: the row says what they do say.
  if (of('late') > 0) return row('note', said(of('late'), 'came late'));
  return row('note', said(of('damaged'), 'arrived damaged'));
}

/** The rows, always in the same order: Site, Trackers, Pressure, Price, Reviews, Delivery. */
export function buildBrief(input: BriefInput): BriefRow[] {
  return [
    siteRow(input),
    trackersRow(input),
    pressureRow(input),
    priceRow(input),
    withComplaint(reviewsRow(input), input),
    deliveryRow(input),
  ].filter((r): r is BriefRow => r !== null);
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
export function localVerdict(rows: BriefRow[]): string {
  const row = gravest(rows);
  if (!row) return 'Nothing here looks wrong.';
  const advice =
    row.state === 'note'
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
