// Tripwire – proof over days
// [Ember, 1 Dec 2026] What a page claimed on earlier visits, kept on this device only
// (chrome.storage.local), so a claim can be checked against time:
//   - a countdown whose deadline has already passed, showing again with a new one
//     (PROOF: the deadline it showed did not hold);
//   - "Only 2 left" saying the same number on several different days (a fact, raised
//     a band, never called a proof: stock can genuinely stay put).
// Keyed by origin and path, not the query string, so tracking parameters do not split
// one page into many. Nothing here ever leaves the device; Settings can switch it off
// and forget it.
import type { Candidate } from '../types.js';

const PREFIX = 'tripwire_history_';
const MAX_SIGHTINGS = 20;
const MAX_PAGES = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A deadline counts as passed only with a margin, so clock drift is never a proof. */
const PASSED_MARGIN_MS = 5 * 60 * 1000;
/** Sightings at least this far apart count as different days. */
const NEW_DAY_MS = 20 * 60 * 60 * 1000;
const RAISED_SCORE = 0.85;

interface Countdown {
  /** When the countdown said it would reach zero. */
  endMs: number;
  seenMs: number;
}

interface Claim {
  numbers: string;
  seenMs: number;
}

export interface PageHistory {
  countdowns: Record<string, Countdown[]>;
  claims: Record<string, Claim[]>;
  lastMs: number;
}

const shapeOf = (text: string): string =>
  text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 120);

function countdownSeconds(evidence: string[]): number | null {
  const raw = evidence
    .find((e) => e.startsWith('countdown-pattern:'))
    ?.slice('countdown-pattern:'.length);
  if (!raw) return null;
  const m = /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/.exec(raw);
  if (!m) return null;
  // Only HH:MM:SS is read as a countdown here: "04:12" could be hours or minutes,
  // and a wrong reading across days would be a false proof.
  if (m[3] === undefined) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export function pageKey(href: string): string {
  try {
    const u = new URL(href);
    return `${PREFIX}${u.origin}${u.pathname}`;
  } catch {
    return `${PREFIX}${href}`;
  }
}

export function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function push<T>(list: T[] | undefined, item: T): T[] {
  return [...(list ?? []), item].slice(-MAX_SIGHTINGS);
}

/** Compares this scan with earlier visits and records it. Pure: storage is the caller's. */
export function compareWithHistory(
  candidates: Candidate[],
  past: PageHistory | undefined,
  now: number,
): { candidates: Candidate[]; next: PageHistory } {
  const next: PageHistory = {
    countdowns: { ...(past?.countdowns ?? {}) },
    claims: { ...(past?.claims ?? {}) },
    lastMs: now,
  };
  const out = candidates.map((c): Candidate => {
    const shape = shapeOf(c.text);
    if (c.pattern === 'fake_urgency') {
      const secs = countdownSeconds(c.evidence);
      if (secs === null) return c;
      const endMs = now + secs * 1000;
      const earlier = next.countdowns[shape] ?? [];
      next.countdowns[shape] = push(earlier, { endMs, seenMs: now });
      // The first earlier deadline that had already passed before this one appeared.
      const lapsed = earlier.find(
        (e) => e.endMs + PASSED_MARGIN_MS < now && endMs > e.endMs + PASSED_MARGIN_MS,
      );
      if (!lapsed) return c;
      return {
        ...c,
        proof: true,
        heuristicScore: Math.max(c.heuristicScore, 0.9),
        evidence: [
          ...c.evidence,
          `PROOF: deadline-passed — ran out at ${String(lapsed.endMs)}, seen ${String(lapsed.seenMs)}, now runs to ${String(endMs)}`,
        ],
      };
    }
    if (c.pattern === 'false_scarcity') {
      const numbers = (c.text.match(/\d+/g) ?? []).join(',');
      if (numbers === '') return c;
      const earlier = next.claims[shape] ?? [];
      next.claims[shape] = push(earlier, { numbers, seenMs: now });
      // Distinct days on which the same claim said the same number, today included.
      const days: number[] = [now];
      for (const e of [...earlier].reverse()) {
        if (e.numbers !== numbers) break; // only an unbroken run counts
        if (days.every((d) => Math.abs(d - e.seenMs) >= NEW_DAY_MS)) days.push(e.seenMs);
      }
      if (days.length < 2) return c;
      const first = Math.min(...days);
      return {
        ...c,
        heuristicScore: Math.max(c.heuristicScore, RAISED_SCORE),
        evidence: [
          ...c.evidence,
          `same-claim-over-days: said ${numbers} on ${String(days.length)} days since ${String(first)}`,
        ],
      };
    }
    return c;
  });
  return { candidates: out, next };
}

/** The plain-words note for the row's tooltip and the report. */
export function historyNote(evidence: string): string | undefined {
  let m = /deadline-passed — ran out at (\d+), seen (\d+), now runs to (\d+)/.exec(evidence);
  if (m) {
    const [ran, seen, now] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return `On ${formatDay(seen)} this countdown ran out at ${formatTime(ran)} (${formatDay(ran)}); now it runs to ${formatTime(now)}`;
  }
  m = /same-claim-over-days: said ([\d,]+) on (\d+) days since (\d+)/.exec(evidence);
  if (m) {
    return `Said ${m[1] ?? ''} on ${m[2] ?? ''} different days since ${formatDay(Number(m[3]))}`;
  }
  return undefined;
}

async function prune(): Promise<void> {
  const all = await chrome.storage.local.get(null);
  const pages = Object.entries(all)
    .filter(([k]) => k.startsWith(PREFIX))
    .map(([k, v]) => [k, (v as Partial<PageHistory>).lastMs ?? 0] as const)
    .sort((a, b) => b[1] - a[1]);
  const stale = pages
    .filter(([, last], i) => i >= MAX_PAGES || Date.now() - last > 60 * DAY_MS)
    .map(([k]) => k);
  if (stale.length > 0) await chrome.storage.local.remove(stale);
}

/** Reads, compares and saves. Without storage, the candidates pass through unchanged. */
export async function applyHistoryCheck(
  candidates: Candidate[],
  href: string = typeof location !== 'undefined' ? location.href : '',
): Promise<Candidate[]> {
  if (!candidates.some((c) => c.pattern === 'fake_urgency' || c.pattern === 'false_scarcity'))
    return candidates;
  const key = pageKey(href);
  try {
    const stored = await chrome.storage.local.get(key);
    const { candidates: out, next } = compareWithHistory(
      candidates,
      stored[key] as PageHistory | undefined,
      Date.now(),
    );
    await chrome.storage.local.set({ [key]: next });
    void prune().catch(() => undefined);
    return out;
  } catch {
    return candidates;
  }
}

/** Settings: forget everything Tripwire remembers about pages. */
export async function forgetHistory(): Promise<number> {
  // [Ember, 6 Dec 2026] Everything Tripwire keeps is under `tripwire_`, in both stores:
  // page claims, site scores, prices and public records here; this browsing session's
  // timers, prices along the way and stock claims in the session store, with the list
  // of sites the light has already swept. Settings have other names and are left.
  const kept = (all: Record<string, unknown>): string[] =>
    Object.keys(all).filter((k) => k.startsWith('tripwire_') || k === 'beamHosts');
  const local = kept(await chrome.storage.local.get(null));
  const session = kept(await chrome.storage.session.get(null));
  if (local.length > 0) await chrome.storage.local.remove(local);
  if (session.length > 0) await chrome.storage.session.remove(session);
  return local.length + session.length;
}
