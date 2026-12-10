import { describe, it, expect } from 'vitest';
import {
  PATTERN_WEIGHTS,
  computeConfidence,
  computeTrustScore,
  confidenceBand,
  trustBandFromScore,
  FALLBACK_EXPLANATIONS,
  merge,
  proofNote,
} from '../extension/src/merge.js';
import type { Candidate } from '../extension/src/types.js';

// ─── PATTERN_WEIGHTS ──────────────────────────────────────────────────────────

describe('merge – PATTERN_WEIGHTS', () => {
  it('defines all six patterns', () => {
    const expected = [
      'hidden_costs',
      'fake_urgency',
      'obstruction',
      'sneaking',
      'false_scarcity',
      'confirmshaming',
    ];
    for (const key of expected) {
      expect(PATTERN_WEIGHTS).toHaveProperty(key);
    }
  });

  it('hidden_costs has the highest weight', () => {
    const weights = Object.values(PATTERN_WEIGHTS) as number[];
    expect(PATTERN_WEIGHTS['hidden_costs']).toBe(Math.max(...weights));
  });
});

// ─── computeConfidence ────────────────────────────────────────────────────────

describe('computeConfidence', () => {
  const baseCandidate: Candidate = {
    id: 'c1',
    pattern: 'fake_urgency',
    text: 'Sale ends in 10:00',
    context: '',
    evidence: ['countdown-pattern:10:00'],
    proof: false,
    heuristicScore: 0.6,
    el: {} as Element,
  };

  it('proof=true gives max(0.85, model.confidence)', () => {
    const candidate = { ...baseCandidate, proof: true };
    const result = computeConfidence(candidate, {
      id: 'c1',
      pattern: 'fake_urgency',
      isDarkPattern: true,
      confidence: 0.95,
      explanation: 'x',
    });
    expect(result).toBe(0.95);
  });

  it('proof=true without model gives 0.85', () => {
    const candidate = { ...baseCandidate, proof: true };
    const result = computeConfidence(candidate, null);
    expect(result).toBe(0.85);
  });

  it('proof=false, model isDarkPattern=false → null (drop)', () => {
    const result = computeConfidence(baseCandidate, {
      id: 'c1',
      pattern: 'fake_urgency',
      isDarkPattern: false,
      confidence: 0.1,
      explanation: 'x',
    });
    expect(result).toBeNull();
  });

  it('proof=false, model ok → 0.35*heuristic + 0.65*model.confidence', () => {
    const result = computeConfidence(baseCandidate, {
      id: 'c1',
      pattern: 'fake_urgency',
      isDarkPattern: true,
      confidence: 0.8,
      explanation: 'x',
    });
    // 0.35*0.6 + 0.65*0.8 = 0.21 + 0.52 = 0.73
    expect(result).toBeCloseTo(0.73, 5);
  });

  it('offline (no model, no proof) → null', () => {
    const result = computeConfidence(baseCandidate, null);
    expect(result).toBeNull();
  });
});

// ─── confidenceBand ───────────────────────────────────────────────────────────

describe('confidenceBand', () => {
  it('≥ 0.80 → high', () => expect(confidenceBand(0.9)).toBe('high'));
  it('0.55–0.79 → medium', () => expect(confidenceBand(0.7)).toBe('medium'));
  it('< 0.55 → low', () => expect(confidenceBand(0.4)).toBe('low'));
  it('exactly 0.80 → high', () => expect(confidenceBand(0.8)).toBe('high'));
  it('exactly 0.55 → medium', () => expect(confidenceBand(0.55)).toBe('medium'));
});

// ─── computeTrustScore ────────────────────────────────────────────────────────

describe('computeTrustScore', () => {
  function makeFinding(
    pattern: string,
    confidence: number,
    band: 'high' | 'medium' | 'low' = 'high',
  ) {
    return {
      id: 'x',
      pattern: pattern as 'hidden_costs',
      title: '',
      explanation: '',
      confidence,
      band,
      el: {} as Element,
    };
  }

  it('no findings → 100', () => {
    expect(computeTrustScore([])).toBe(100);
  });

  it('one hidden_costs high confidence → 100 - 18*1 = 82', () => {
    const findings = [makeFinding('hidden_costs', 1.0)];
    expect(computeTrustScore(findings)).toBe(82);
  });

  it('caps at 2 findings per pattern', () => {
    // Three hidden_costs at 1.0: penalty should be 18*2=36 not 18*3=54
    const findings = [
      makeFinding('hidden_costs', 1.0),
      makeFinding('hidden_costs', 1.0),
      makeFinding('hidden_costs', 1.0),
    ];
    expect(computeTrustScore(findings)).toBe(100 - 36);
  });

  it('low band findings are excluded from score', () => {
    const findings = [makeFinding('hidden_costs', 1.0, 'low')];
    expect(computeTrustScore(findings)).toBe(100);
  });

  it('score clamps to 0', () => {
    // All six patterns at max weight and confidence=1
    const findings = [
      makeFinding('hidden_costs', 1.0),
      makeFinding('hidden_costs', 1.0),
      makeFinding('fake_urgency', 1.0),
      makeFinding('fake_urgency', 1.0),
      makeFinding('obstruction', 1.0),
      makeFinding('obstruction', 1.0),
      makeFinding('sneaking', 1.0),
      makeFinding('sneaking', 1.0),
      makeFinding('false_scarcity', 1.0),
      makeFinding('false_scarcity', 1.0),
      makeFinding('confirmshaming', 1.0),
      makeFinding('confirmshaming', 1.0),
    ];
    // penalty = 2*(18+15+15+14+10+8) = 2*80 = 160, score = max(0, 100-160) = 0
    expect(computeTrustScore(findings)).toBe(0);
  });
});

// ─── trustBandFromScore ───────────────────────────────────────────────────────

describe('trustBandFromScore', () => {
  it('80–100 → straightforward', () => expect(trustBandFromScore(80)).toBe('straightforward'));
  it('50–79 → some_pressure', () => expect(trustBandFromScore(65)).toBe('some_pressure'));
  it('0–49 → manipulative', () => expect(trustBandFromScore(30)).toBe('manipulative'));
  it('100 → straightforward', () => expect(trustBandFromScore(100)).toBe('straightforward'));
  it('0 → manipulative', () => expect(trustBandFromScore(0)).toBe('manipulative'));
});

// ─── FALLBACK_EXPLANATIONS ────────────────────────────────────────────────────

describe('FALLBACK_EXPLANATIONS', () => {
  it('has an explanation for every pattern', () => {
    const patterns = [
      'fake_urgency',
      'false_scarcity',
      'hidden_costs',
      'obstruction',
      'confirmshaming',
      'sneaking',
    ];
    for (const p of patterns) {
      expect(FALLBACK_EXPLANATIONS).toHaveProperty(p);
      expect(typeof FALLBACK_EXPLANATIONS[p as keyof typeof FALLBACK_EXPLANATIONS]).toBe('string');
    }
  });
});

// ─── merge() ─────────────────────────────────────────────────────────────────

describe('merge()', () => {
  const fakeEl = {} as Element;

  it('offline mode: only proof-backed candidates shown', () => {
    const candidates: Candidate[] = [
      {
        id: 'c1',
        pattern: 'fake_urgency',
        text: 'x',
        context: '',
        evidence: ['PROOF: timer-reset'],
        proof: true,
        heuristicScore: 0.9,
        el: fakeEl,
      },
      {
        id: 'c2',
        pattern: 'false_scarcity',
        text: 'y',
        context: '',
        evidence: [],
        proof: false,
        heuristicScore: 0.6,
        el: fakeEl,
      },
    ];
    const result = merge(candidates, [], true);
    expect(result.offline).toBe(true);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.pattern).toBe('fake_urgency');
  });

  it('uses fallback explanation when no model result', () => {
    const candidates: Candidate[] = [
      {
        id: 'c1',
        pattern: 'sneaking',
        text: 'x',
        context: '',
        evidence: ['PROOF: defaultChecked=true'],
        proof: true,
        heuristicScore: 0.9,
        el: fakeEl,
      },
    ];
    const result = merge(candidates, [], true);
    expect(result.findings[0]?.explanation).toBe(FALLBACK_EXPLANATIONS.sneaking);
  });

  it('model isDarkPattern=false drops non-proof candidate', () => {
    const candidates: Candidate[] = [
      {
        id: 'c1',
        pattern: 'confirmshaming',
        text: 'No thanks',
        context: '',
        evidence: [],
        proof: false,
        heuristicScore: 0.6,
        el: fakeEl,
      },
    ];
    const result = merge(candidates, [
      {
        id: 'c1',
        pattern: 'confirmshaming',
        isDarkPattern: false,
        confidence: 0.1,
        explanation: 'benign',
      },
    ]);
    expect(result.findings).toHaveLength(0);
  });

  // [Ember, 10 Dec 2026] Recording the demo, Granite wrote "suggesting fake scarcity".
  it("sets aside a sentence that calls something fake, for the device's own", () => {
    const candidates: Candidate[] = [
      {
        id: 'c1',
        pattern: 'false_scarcity',
        text: '21 people are viewing this',
        context: '',
        evidence: [],
        proof: false,
        heuristicScore: 0.6,
        el: fakeEl,
      },
    ];
    const result = merge(candidates, [
      {
        id: 'c1',
        pattern: 'false_scarcity',
        isDarkPattern: true,
        confidence: 0.8,
        explanation: 'This viewer count suggests fake scarcity to rush you.',
      },
    ]);
    expect(result.findings[0]?.explanation).not.toMatch(/fake/i);
    expect(result.findings[0]?.explanation).toBe(FALLBACK_EXPLANATIONS.false_scarcity);
  });
});

// [Ember, 30 Nov 2026] Proof measurements in plain words, for the row tooltip.
describe('proofNote', () => {
  it('describes drip pricing as the brief words it', () => {
    expect(
      proofNote([
        'fee-label:Service fee',
        'PROOF: drip-pricing — advertised $49.00, checkout total $68.36',
      ]),
    ).toBe('Advertised $49.00, now $68.36 at checkout');
  });
  it('describes a reset timer, a moving number and a buried cancel', () => {
    expect(proofNote(['PROOF: timer-reset — was 860s, now 899s after 41s elapsed'])).toBe(
      'Timer went from 14:20 back up to 14:59 after a reload',
    );
    expect(proofNote(['number-changed-on-reload: was 30, now 27'])).toBe(
      'Was 30, now 27 after a reload',
    );
    expect(proofNote(['PROOF: area-ratio=0.18 (< 0.50)', 'PROOF: contrast=2.1:1 (< 3:1)'])).toBe(
      'Cancel is 18% the size of the main button. Cancel text contrast 2.1:1',
    );
  });
  it('says nothing without a measurement', () => {
    expect(proofNote(['urgency-text'])).toBeUndefined();
  });

  // [Ember, 8 Dec 2026] A paid extra added for the buyer: what it adds, and how small.
  it('states what an added extra costs, and the size of its print', () => {
    expect(proofNote(['PROOF: defaultChecked=true', 'added-cost=$6.99'])).toBe(
      'Ticked before you touched it. Adds $6.99 to your order',
    );
    expect(
      proofNote([
        'cart-line-addon=shipping protection',
        'price=$2.98',
        'added-cost=$2.98',
        'switched-on',
        'print=11px',
      ]),
    ).toBe('Adds $2.98 to your order, in 11px print. Already switched on');
  });
});
