// [Ember, 30 Nov 2026] The scarcity random-number check (brief §2).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { applyScarcityChangeCheck } from '../extension/src/proof/scarcityChange.js';
import type { Candidate } from '../extension/src/types.js';

let store: Record<string, unknown> = {};
beforeEach(() => {
  store = {};
  vi.stubGlobal('chrome', {
    storage: {
      session: {
        get: (key: string) => Promise.resolve(key in store ? { [key]: store[key] } : {}),
        set: (items: Record<string, unknown>) => {
          Object.assign(store, items);
          return Promise.resolve();
        },
      },
    },
  });
});

function scarcity(text: string): Candidate {
  return {
    id: 'c1',
    pattern: 'false_scarcity',
    text,
    context: '',
    evidence: [],
    proof: false,
    heuristicScore: 0.65,
    el: document.createElement('p'),
  };
}

const URL = 'http://shop.test/product';

describe('applyScarcityChangeCheck', () => {
  it('leaves a first sighting alone', async () => {
    const [c] = await applyScarcityChangeCheck([scarcity('Only 2 left in stock')], URL);
    expect(c?.heuristicScore).toBe(0.65);
    expect(c?.evidence).toEqual([]);
  });

  it('raises the claim one band when its number changes on reload', async () => {
    await applyScarcityChangeCheck([scarcity('30 people are viewing this')], URL);
    const [c] = await applyScarcityChangeCheck([scarcity('27 people are viewing this')], URL);
    expect(c?.heuristicScore).toBe(0.85);
    expect(c?.proof).toBe(false);
    expect(c?.evidence).toEqual(['number-changed-on-reload: was 30, now 27']);
  });

  it('does nothing when the number holds', async () => {
    await applyScarcityChangeCheck([scarcity('Only 2 left')], URL);
    const [c] = await applyScarcityChangeCheck([scarcity('Only 2 left')], URL);
    expect(c?.heuristicScore).toBe(0.65);
  });

  it('keeps pages apart', async () => {
    await applyScarcityChangeCheck([scarcity('Only 2 left')], URL);
    const [c] = await applyScarcityChangeCheck([scarcity('Only 5 left')], 'http://shop.test/other');
    expect(c?.heuristicScore).toBe(0.65);
  });
});
