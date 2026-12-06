// [Ember, 30 Nov 2026] Unique ids, de-duplication and page-order sorting.
import { describe, it, expect } from 'vitest';
import { prepareCandidates } from '../extension/src/candidates.js';
import { merge } from '../extension/src/merge.js';
import type { Candidate } from '../extension/src/types.js';

function cand(
  el: Element,
  pattern: Candidate['pattern'],
  over: Partial<Candidate> = {},
): Candidate {
  return {
    id: 'c1',
    pattern,
    text: 't',
    context: '',
    evidence: [],
    proof: false,
    heuristicScore: 0.5,
    el,
    ...over,
  };
}

describe('prepareCandidates', () => {
  document.body.innerHTML =
    '<div id="outer"><span id="inner">14:59</span></div><p id="other">Only 2 left</p>';
  const outer = document.getElementById('outer') as Element;
  const inner = document.getElementById('inner') as Element;
  const other = document.getElementById('other') as Element;

  it('gives every candidate a unique id even when detectors reuse c1', () => {
    const out = prepareCandidates([cand(inner, 'fake_urgency'), cand(other, 'false_scarcity')]);
    expect(out.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('keeps the inner element when a wrapper is reported for the same pattern', () => {
    const out = prepareCandidates([
      cand(outer, 'fake_urgency', { evidence: ['a'], heuristicScore: 0.4 }),
      cand(inner, 'fake_urgency', { evidence: ['b'], heuristicScore: 0.75, proof: true }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.el).toBe(inner);
    expect(out[0]?.evidence).toEqual(['b', 'a']);
    expect(out[0]?.proof).toBe(true);
    expect(out[0]?.heuristicScore).toBe(0.75);
  });

  it('keeps one diagnosis per element, preferring a proof then the stronger score', () => {
    const out = prepareCandidates([
      cand(inner, 'obstruction', { heuristicScore: 0.5 }),
      cand(inner, 'confirmshaming', { heuristicScore: 0.7 }),
    ]);
    expect(out.map((c) => c.pattern)).toEqual(['confirmshaming']);
    const proved = prepareCandidates([
      cand(inner, 'confirmshaming', { heuristicScore: 0.7 }),
      cand(inner, 'obstruction', { heuristicScore: 0.5, proof: true }),
    ]);
    expect(proved.map((c) => c.pattern)).toEqual(['obstruction']);
  });
});

describe('prepareCandidates: what the shopper sees', () => {
  it('ignores text inside <script> and <style>', () => {
    document.body.innerHTML =
      '<p id="real">Only 2 left</p><script id="src">// a 14:59 countdown</script><style id="css">/* hurry */</style>';
    const out = prepareCandidates([
      cand(document.getElementById('src') as Element, 'fake_urgency'),
      cand(document.getElementById('css') as Element, 'fake_urgency'),
      cand(document.getElementById('real') as Element, 'false_scarcity'),
    ]);
    expect(out.map((c) => c.el.id)).toEqual(['real']);
  });

  it('joins a countdown label and its timer into one finding', () => {
    document.body.innerHTML =
      '<div id="w"><span class="t"><strong id="label">Sale ends in</strong> hurry</span>' +
      '<span id="timer">14:59</span></div><div><p id="far">Today only</p></div>';
    const label = document.getElementById('label') as Element;
    const timer = document.getElementById('timer') as Element;
    const far = document.getElementById('far') as Element;
    const out = prepareCandidates([
      cand(label, 'fake_urgency', { evidence: ['urgency-text'], heuristicScore: 0.55 }),
      cand(timer, 'fake_urgency', { evidence: ['countdown-pattern:14:59'], heuristicScore: 0.75 }),
      cand(far, 'fake_urgency', { evidence: ['urgency-text'], heuristicScore: 0.55 }),
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]?.el).toBe(timer);
    expect(out[0]?.text).toBe('Sale ends in hurry14:59');
    expect(out[0]?.evidence).toEqual(['countdown-pattern:14:59', 'urgency-text']);
    expect(out.map((c) => c.id)).toEqual(['c1', 'c2']);
  });
});

describe('merge ordering and labelling', () => {
  it('sorts findings by their position on the page', () => {
    document.body.innerHTML = '<p id="a">first</p><p id="b">second</p>';
    const a = document.getElementById('a') as Element;
    const b = document.getElementById('b') as Element;
    const result = merge(
      [
        cand(b, 'sneaking', { id: 'c1', proof: true, text: 'second' }),
        cand(a, 'sneaking', { id: 'c2', proof: true, text: 'first' }),
      ],
      [],
    );
    expect(result.findings.map((f) => f.el)).toEqual([a, b]);
  });

  it('never calls a page with a high-confidence finding Straightforward', () => {
    document.body.innerHTML = '<a id="x">cancel</a>';
    const x = document.getElementById('x') as Element;
    const result = merge([cand(x, 'obstruction', { proof: true })], []);
    expect(result.trustScore).toBeLessThanOrEqual(79);
    expect(result.trustBand).toBe('some_pressure');
  });
});
