// Tripwire – scarcity random-number check (brief §2, false_scarcity)
// [Ember, 30 Nov 2026] "Only 2 left" / "30 people are viewing": the claim's shape
// (its text with the numbers masked) and its numbers are kept in chrome.storage.session
// per URL. On a later scan of the same page, the same claim with different numbers
// and no purchase in between is suspect: confidence rises by one band, and the
// evidence tells Granite what changed. Not a proof: stock can genuinely move.
import type { Candidate } from '../types.js';

type Seen = Record<string, string>; // shape → numbers, e.g. "only # left" → "2"

const RAISED_SCORE = 0.85; // medium heuristic (0.65) → the high band

function shapeOf(text: string): string {
  return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

function numbersIn(text: string): string {
  return (text.match(/\d+/g) ?? []).join(',');
}

export async function applyScarcityChangeCheck(
  candidates: Candidate[],
  url: string = typeof location !== 'undefined' ? location.href : '',
): Promise<Candidate[]> {
  if (!candidates.some((c) => c.pattern === 'false_scarcity')) return candidates;
  const storageKey = `tripwire_scarcity_${url}`;

  let seen: Seen = {};
  try {
    const stored = await chrome.storage.session.get(storageKey);
    seen = (stored[storageKey] as Seen | undefined) ?? {};
  } catch {
    return candidates; // storage unavailable: no check, nothing lost
  }

  const next: Seen = { ...seen };
  const result = candidates.map((c): Candidate => {
    if (c.pattern !== 'false_scarcity') return c;
    const shape = shapeOf(c.text);
    const now = numbersIn(c.text);
    if (now === '') return c;
    const before = seen[shape];
    next[shape] = now;
    if (before === undefined || before === now) return c;
    return {
      ...c,
      heuristicScore: Math.max(c.heuristicScore, RAISED_SCORE),
      evidence: [...c.evidence, `number-changed-on-reload: was ${before}, now ${now}`],
    };
  });

  try {
    await chrome.storage.session.set({ [storageKey]: next });
  } catch {
    /* ignore */
  }
  return result;
}
