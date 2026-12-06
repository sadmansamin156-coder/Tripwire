// Tripwire proxy – mock.ts (Bob, Phase 2; moved here by Ember, 30 Nov 2026)
// Deterministic answers for tests only. Never used in the demo.
import type { CandidatePayload } from './prompt.js';
import type { GraniteResponse } from './watsonx.js';

export function mockClassify(candidates: CandidatePayload[]): GraniteResponse {
  const results = candidates.map((c) => {
    // Deterministic rules based on pattern
    const isDarkPattern = true;
    const confidence =
      c.pattern === 'fake_urgency'
        ? 0.88
        : c.pattern === 'false_scarcity'
          ? 0.82
          : c.pattern === 'hidden_costs'
            ? 0.9
            : c.pattern === 'obstruction'
              ? 0.85
              : c.pattern === 'confirmshaming'
                ? 0.78
                : c.pattern === 'sneaking'
                  ? 0.91
                  : 0.75;

    const explanations: Record<string, string> = {
      fake_urgency: 'This countdown pushes you to decide quickly.',
      false_scarcity: 'This claim about stock or demand pushes you to buy now.',
      hidden_costs: 'This fee was not shown on the product or cart page.',
      obstruction: 'The cancel option is visually far weaker than the keep option.',
      confirmshaming: 'The decline option uses guilt to steer you towards signing up.',
      sneaking: 'This was ticked for you automatically — you need to untick it.',
      price_bait: 'The price shown may not be what you pay at checkout.',
      trick_wording: 'This choice is worded to make you pick the opposite of what you mean.',
      forced_continuity: 'This button starts a paid subscription mentioned only in small print.',
      disguised_ads: 'This listing is a paid advert labelled too faintly to notice.',
    };

    return {
      id: c.id,
      pattern: c.pattern,
      isDarkPattern,
      confidence,
      explanation: explanations[c.pattern] ?? 'This element puts pressure on your decision.',
    };
  });

  return { results };
}
