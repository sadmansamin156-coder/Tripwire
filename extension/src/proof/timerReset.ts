// Tripwire – timer-reset proof
// Stores a timer's value + wall-clock time in chrome.storage.session per URL.
// On next scan of the same URL, if the timer has reset or increased beyond
// what elapsed time allows, it is proof of a fake countdown.
import type { Candidate } from '../types.js';

interface TimerEntry {
  timerSeconds: number;
  wallMs: number;
}

type SessionTimerMap = Record<string, TimerEntry>;

function parseTimerSeconds(text: string): number | null {
  const m = /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/.exec(text);
  if (!m) return null;
  const h = m[3] !== undefined ? Number(m[1]) : 0;
  const min = m[3] !== undefined ? Number(m[2]) : Number(m[1]);
  const sec = m[3] !== undefined ? Number(m[3]) : Number(m[2]);
  return h * 3600 + min * 60 + sec;
}

const FROZEN_AFTER_S = 15;
const DEADLINE_WORDS =
  /\b(ends?|ending|expir\w*|left|remaining|hurry|offer|sale|deal|closes?|only)\b/i;

/** True when the element's text changes within ~1.1 s: a per-second countdown. */
async function ticks(el: Element): Promise<boolean> {
  const before = el.textContent;
  await new Promise((r) => setTimeout(r, 1100));
  return el.textContent !== before;
}

function timerKey(text: string): string {
  return text.replace(/\d/g, '#').slice(0, 120);
}

export async function applyTimerResetProof(candidates: Candidate[]): Promise<Candidate[]> {
  const urgencyCandidates = candidates.filter((c) => c.pattern === 'fake_urgency');
  if (urgencyCandidates.length === 0) return candidates;

  const url = typeof location !== 'undefined' ? location.href : '';
  const storageKey = `tripwire_timers_${url}`;

  let stored: SessionTimerMap = {};
  try {
    const result = await chrome.storage.session.get(storageKey);
    stored = (result[storageKey] as SessionTimerMap | undefined) ?? {};
  } catch {
    // storage unavailable (test env) — still work without proof
    return candidates;
  }

  const now = Date.now();
  const updated: SessionTimerMap = { ...stored };

  const result = await Promise.all(
    candidates.map(async (c): Promise<Candidate> => {
      if (c.pattern !== 'fake_urgency') return c;

      const timerText = c.evidence.find((e) => e.startsWith('countdown-pattern:'));
      if (!timerText) return c;

      const timerValue = timerText.replace('countdown-pattern:', '');
      const currentSeconds = parseTimerSeconds(timerValue);
      if (currentSeconds === null) return c;

      // [Ember, 30 Nov 2026] Keyed by the widget's wording with digits masked, not by the
      // per-scan id: ids are renumbered every scan, so after a reload the old reading
      // could be compared with a different timer, or not found at all.
      const key = timerKey(c.text);
      const prevEntry = stored[key];
      if (!prevEntry) {
        // First scan — store this reading
        updated[key] = { timerSeconds: currentSeconds, wallMs: now };
        return c;
      }

      // Compare: how much wall time has elapsed vs how much the timer decreased
      const elapsedSec = (now - prevEntry.wallMs) / 1000;
      const timerDiff = prevEntry.timerSeconds - currentSeconds;

      // [Ember, 30 Nov 2026] A deadline that has not moved while time passed is not a
      // countdown at all (field test: "Ends in 11:16:42" for half an hour). Only for
      // widgets that say they are a deadline, so a shop's "Open 9:00" is never caught.
      // The first reading is kept, so a long-frozen timer shows the whole stretch.
      // "04:12" may be hours and minutes, which rightly holds for a minute.
      const hasSeconds = /\d:\d{2}:\d{2}/.test(timerValue);
      const frozenAfter = hasSeconds ? FROZEN_AFTER_S : 120;
      if (elapsedSec >= frozenAfter && Math.abs(timerDiff) <= 1 && DEADLINE_WORDS.test(c.text)) {
        return {
          ...c,
          proof: true,
          heuristicScore: Math.max(c.heuristicScore, 0.9),
          evidence: [
            ...c.evidence,
            `PROOF: timer-frozen — showed ${String(currentSeconds)}s both times, ${String(Math.round(elapsedSec))}s apart`,
          ],
        };
      }

      // [Ember, 30 Nov 2026] After E seconds a real countdown reads (previous − E). One
      // that reads clearly more has started again: the old test (only "went up") missed
      // a timer that restarts at the same 14:59 every load and is read at load each time.
      const drift = currentSeconds - (prevEntry.timerSeconds - elapsedSec);
      // Unchanged within a minute is ambiguous for "MM:SS" against "HH:MM": watch it
      // briefly; a widget that ticks each second is counting seconds.
      const ambiguous = timerDiff === 0 && !hasSeconds && elapsedSec < 60;
      if (drift > Math.max(2, elapsedSec * 0.05) && (!ambiguous || (await ticks(c.el)))) {
        updated[key] = { timerSeconds: currentSeconds, wallMs: now };
        return {
          ...c,
          proof: true,
          heuristicScore: Math.max(c.heuristicScore, 0.9),
          evidence: [
            ...c.evidence,
            `PROOF: timer-reset — was ${String(prevEntry.timerSeconds)}s, now ${String(currentSeconds)}s after ${String(Math.round(elapsedSec))}s elapsed`,
          ],
        };
      }

      updated[key] = { timerSeconds: currentSeconds, wallMs: now };
      // Counted down in step with the clock: say so, so nobody claims it resets.
      if (
        elapsedSec >= FROZEN_AFTER_S &&
        Math.abs(timerDiff - elapsedSec) <= Math.max(5, elapsedSec * 0.1)
      ) {
        return { ...c, evidence: [...c.evidence, 'timer-counted-down-normally'] };
      }
      return c;
    }),
  );

  try {
    await chrome.storage.session.set({ [storageKey]: updated });
  } catch {
    // ignore
  }

  return result;
}
