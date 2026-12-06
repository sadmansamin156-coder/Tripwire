// Tripwire – timerView.ts
// [Ember, 1 Dec 2026] The countdown check, made visible (Sir's order). The proofs in
// timerReset.ts and history.ts already measure each countdown; this turns what they
// measured into one plain line per timer, including the honest outcomes ("counted
// down in step with the clock") and the first reading ("reload to test it"), so the
// shopper sees the test, not only its verdict.
import type { Candidate } from '../types.js';
import { formatTime, historyNote } from './history.js';

export type TimerState = 'reset' | 'frozen' | 'lapsed' | 'honest' | 'first';

export interface TimerView {
  id: string;
  /** The countdown as the page showed it, e.g. "14:59". */
  reading: string;
  state: TimerState;
  /** A short verdict for the row's title. */
  title: string;
  /** What was measured, in plain words. */
  line: string;
}

/** 899 → "14:59", 3723 → "1:02:03". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${ss}` : `${String(m)}:${ss}`;
}

const after = (secs: number): string =>
  secs < 90 ? `${String(secs)} seconds` : `${String(Math.round(secs / 60))} minutes`;

/** One view per countdown among the candidates, in page order. */
export function timerViews(candidates: Candidate[], now: number = Date.now()): TimerView[] {
  const out: TimerView[] = [];
  for (const c of candidates) {
    if (c.pattern !== 'fake_urgency') continue;
    const raw = c.evidence.find((e) => e.startsWith('countdown-pattern:'));
    if (!raw) continue;
    const reading = raw.slice('countdown-pattern:'.length);
    let m: RegExpExecArray | null = null;
    const reset = c.evidence.find((e) => e.startsWith('PROOF: timer-reset'));
    const frozen = c.evidence.find((e) => e.startsWith('PROOF: timer-frozen'));
    const lapsed = c.evidence.find((e) => e.startsWith('PROOF: deadline-passed'));
    if (reset && (m = /was (\d+)s, now (\d+)s after (\d+)s/.exec(reset))) {
      const [was, nowS, gone] = [Number(m[1]), Number(m[2]), Number(m[3])];
      out.push({
        id: c.id,
        reading,
        state: 'reset',
        title: 'Restarted when the page loaded again',
        line: `Read ${clock(was)}; ${after(gone)} later it read ${clock(nowS)}. A real countdown would read ${clock(was - gone)}.`,
      });
    } else if (frozen && (m = /showed (\d+)s both times, (\d+)s apart/.exec(frozen))) {
      out.push({
        id: c.id,
        reading,
        state: 'frozen',
        title: 'Not counting down',
        line: `Showed ${clock(Number(m[1]))} both times, ${after(Number(m[2]))} apart.`,
      });
    } else if (lapsed) {
      out.push({
        id: c.id,
        reading,
        state: 'lapsed',
        title: 'Its deadline already passed once',
        line: historyNote(lapsed) ?? 'An earlier deadline ran out, and a new one replaced it.',
      });
    } else if (c.evidence.includes('timer-counted-down-normally')) {
      out.push({
        id: c.id,
        reading,
        state: 'honest',
        title: 'Counting down honestly',
        line: 'Since the last reading it fell in step with the clock.',
      });
    } else {
      out.push({
        id: c.id,
        reading,
        state: 'first',
        title: 'Reading saved',
        line: `Read ${reading} at ${formatTime(now)}. Reload the page in a while: an honest countdown will read less.`,
      });
    }
  }
  return out;
}
