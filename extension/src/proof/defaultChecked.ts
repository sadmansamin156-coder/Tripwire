// Tripwire – defaultChecked proof
// Confirms that a checkbox was checked in the original HTML (not by user interaction).
// If defaultChecked is true and the label mentions an add-on/cost, sets proof: true.
import type { Candidate } from '../types.js';

const ADDON_RE =
  /\b(insurance|protection\s+plan|warranty|newsletter|email|deals?|marketing|donation|add-on|sharing|data|membership|subscription|\$[\d.]+)\b/i;

export function applyDefaultCheckedProof(candidates: Candidate[]): Candidate[] {
  return candidates.map((c): Candidate => {
    if (c.pattern !== 'sneaking') return c;

    // Check defaultChecked without instanceof (works across JSDOM instances)
    const input = c.el as HTMLInputElement;
    if (!('defaultChecked' in c.el)) return c;
    if (!input.defaultChecked) return c;

    const labelMentionsAddon = ADDON_RE.test(c.text) || ADDON_RE.test(c.context);
    if (!labelMentionsAddon) return c;

    return {
      ...c,
      proof: true,
      heuristicScore: Math.max(c.heuristicScore, 0.9),
      evidence: [
        ...c.evidence.filter((e) => e !== 'defaultChecked=true'),
        'PROOF: defaultChecked=true',
        'PROOF: label-mentions-addon-or-cost',
      ],
    };
  });
}
