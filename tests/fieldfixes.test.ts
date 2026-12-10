// [Ember, 30 Nov 2026] Fixes from the field test on real shops (five fragrance and
// jewellery shops and a marketplace; names left out of the public repo).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  merge,
  proofNote,
  FALLBACK_EXPLANATIONS,
  type ModelResult,
} from '../extension/src/merge.js';
import { hiddenByMarkup } from '../extension/src/visibility.js';
import { applyTimerResetProof } from '../extension/src/proof/timerReset.js';
import { isUsableExplanation } from '../proxy/src/granite.js';
import type { Candidate, CandidatePayload, PatternId } from '../extension/src/types.js';

function cand(
  id: string,
  pattern: PatternId,
  text: string,
  extra: Partial<Candidate> = {},
): Candidate {
  const el = document.createElement('span');
  el.textContent = text;
  document.body.append(el);
  return {
    id,
    pattern,
    text,
    context: '',
    evidence: [],
    proof: false,
    heuristicScore: 0.7,
    el,
    ...extra,
  };
}
const yes = (
  id: string,
  pattern: PatternId,
  explanation: string,
  confidence = 0.95,
): ModelResult => ({
  id,
  pattern,
  isDarkPattern: true,
  confidence,
  explanation,
});

describe('hiddenByMarkup: only what the shopper can see', () => {
  it('skips closed dialogs, aria-hidden, inert and hidden', () => {
    document.body.innerHTML = `
      <dialog><button id="a">Cancel</button></dialog>
      <dialog open><button id="b">Cancel</button></dialog>
      <div aria-hidden="true"><button id="c">Cancel</button></div>
      <div inert><button id="d">Cancel</button></div>
      <div hidden><button id="e">Cancel</button></div>
      <button id="f">Cancel</button>`;
    const hidden = (id: string): boolean => hiddenByMarkup(document.getElementById(id) as Element);
    expect(['a', 'b', 'c', 'd', 'e', 'f'].map(hidden)).toEqual([
      true,
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe('merge: one row per distinct trick', () => {
  it('collapses copies of the same pattern and words (a marketplace: six identical Cancel rows)', () => {
    const cands = [1, 2, 3].map((n) => cand(`c${String(n)}`, 'obstruction', 'Cancel'));
    const out = merge(
      cands,
      cands.map((c) => yes(c.id, 'obstruction', '')),
    );
    expect(out.findings).toHaveLength(1);
  });
  it('keeps different words apart', () => {
    const cands = [
      cand('c1', 'confirmshaming', 'No thanks, I hate saving'),
      cand('c2', 'confirmshaming', 'No, I like paying more'),
    ];
    const out = merge(cands, [
      yes('c1', 'confirmshaming', 'This shames you for declining.'),
      yes('c2', 'confirmshaming', 'This guilts you into staying.'),
    ]);
    expect(out.findings).toHaveLength(2);
  });
});

describe('merge: claims only what was measured', () => {
  it('replaces an unmeasured reset claim (a jewellery shop)', () => {
    const c = cand('c1', 'fake_urgency', 'Sale ends in 04:12:09', {
      evidence: ['countdown-pattern:04:12:09'],
    });
    const [f] = merge(
      [c],
      [yes('c1', 'fake_urgency', 'Countdown resets when you refresh the page.')],
    ).findings;
    expect(f?.explanation).toBe(FALLBACK_EXPLANATIONS.fake_urgency);
    expect(f?.explanation).not.toMatch(/reset|reload|refresh/i);
  });
  it('does not let a frozen timer be described as restarting (a perfume shop)', () => {
    const c = cand('c1', 'fake_urgency', 'Ends in 11:16:42', {
      proof: true,
      evidence: ['PROOF: timer-frozen — showed 40602s both times, 30s apart'],
    });
    const [f] = merge(
      [c],
      [
        yes(
          'c1',
          'fake_urgency',
          "The timer restarts after a short time, so the deadline isn't real.",
        ),
      ],
    ).findings;
    expect(f?.explanation).toBe(
      "This timer never moved between checks, so its deadline can't be trusted.",
    );
  });
  it('keeps an unproven finding below High', () => {
    const c = cand('c1', 'fake_urgency', 'Ends in 11:16:42', { heuristicScore: 0.75 });
    const [f] = merge(
      [c],
      [yes('c1', 'fake_urgency', 'This deadline pushes you to hurry.', 1)],
    ).findings;
    expect(f?.band).toBe('medium');
  });
  it('lets a proven reset say so, at High', () => {
    const c = cand('c1', 'fake_urgency', 'Ends in 14:59', {
      proof: true,
      evidence: ['PROOF: timer-reset — was 860s, now 899s after 41s elapsed'],
    });
    const [f] = merge(
      [c],
      // [Ember, 10 Dec 2026] No "fake" in the sample: merge now sets such sentences aside.
      [yes('c1', 'fake_urgency', 'This timer restarts when you reload, so its deadline is not real.')],
    ).findings;
    expect(f?.band).toBe('high');
    expect(f?.explanation).toMatch(/restarts/);
  });
  it('lets Granite rate guilt-trip wording High: Granite is the judge there', () => {
    const c = cand('c1', 'confirmshaming', 'No thanks, I prefer paying full price');
    const [f] = merge(
      [c],
      [yes('c1', 'confirmshaming', 'This shames you for declining.', 1)],
    ).findings;
    expect(f?.band).toBe('high');
  });
  it('drops a "yes" that explains why it is not a trick (a perfume shop)', () => {
    const c = cand('c1', 'fake_urgency', 'Free shipping over $50');
    expect(
      merge([c], [yes('c1', 'fake_urgency', 'No countdown is shown, only a shipping offer.')])
        .findings,
    ).toHaveLength(0);
  });
  it('does not mistake a quoted "No thanks" for a denial', () => {
    const c = cand('c1', 'confirmshaming', "No thanks, I'd rather pay more");
    expect(
      merge([c], [yes('c1', 'confirmshaming', 'No thanks link shames you for saving money.')])
        .findings,
    ).toHaveLength(1);
  });
  it('blanks a timer explanation on a pre-ticked box (a jewellery shop)', () => {
    const c = cand('c1', 'sneaking', 'Add protection $15', {
      proof: true,
      evidence: ['PROOF: defaultChecked=true'],
    });
    const [f] = merge(
      [c],
      [yes('c1', 'sneaking', "This timer restarts when you reload, so the deadline isn't real.")],
    ).findings;
    expect(f?.explanation).toBe(FALLBACK_EXPLANATIONS.sneaking);
  });
});

describe('isUsableExplanation: weighs the words', () => {
  const sneak = (): CandidatePayload => ({
    id: 'c1',
    pattern: 'sneaking',
    text: 'Add protection',
    context: '',
    evidence: [],
  });
  it('rejects a countdown line that merely says "automatically"', () => {
    expect(
      isUsableExplanation('This countdown timer resets automatically to rush you.', sneak()),
    ).toBe(false);
  });
  it('keeps a pre-ticked line that mentions a cost', () => {
    expect(isUsableExplanation('This box was ticked for you, adding a cost.', sneak())).toBe(true);
  });
});

describe('timer proof: a frozen deadline', () => {
  let store: Record<string, unknown> = {};
  beforeEach(() => {
    store = {};
    vi.stubGlobal('chrome', {
      storage: {
        session: {
          get: (k: string) => Promise.resolve(k in store ? { [k]: store[k] } : {}),
          set: (items: Record<string, unknown>) => {
            Object.assign(store, items);
            return Promise.resolve();
          },
        },
      },
    });
  });
  const timer = (id: string, text: string, value: string): Candidate =>
    cand(id, 'fake_urgency', text, { evidence: [`countdown-pattern:${value}`] });

  it('proves a deadline that did not move in 30 s (a perfume shop)', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    await applyTimerResetProof([timer('c1', 'Ends in 11:16:42', '11:16:42')]);
    vi.setSystemTime(1_030_000);
    // Renumbered on the next scan: the reading must still be found.
    const [c] = await applyTimerResetProof([timer('c7', 'Ends in 11:16:42', '11:16:42')]);
    vi.useRealTimers();
    expect(c?.proof).toBe(true);
    expect(proofNote(c?.evidence ?? [])).toBe('Timer stuck at 11:16:42 for 0:30');
    expect(merge([c as Candidate], [], true).findings[0]?.explanation).toMatch(/never moved/);
  });
  it('never calls a shop clock frozen', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    await applyTimerResetProof([timer('c1', 'Store hours 9:00', '9:00')]);
    vi.setSystemTime(1_030_000);
    const [c] = await applyTimerResetProof([timer('c1', 'Store hours 9:00', '9:00')]);
    vi.useRealTimers();
    expect(c?.proof).toBe(false);
  });
  it('notes an honest countdown, and proves nothing', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    await applyTimerResetProof([timer('c1', 'Sale ends in 4:12:00', '4:12:00')]);
    vi.setSystemTime(1_030_000);
    const [c] = await applyTimerResetProof([timer('c1', 'Sale ends in 4:11:30', '4:11:30')]);
    vi.useRealTimers();
    expect(c?.proof).toBe(false);
    expect(c?.evidence).toContain('timer-counted-down-normally');
  });

  it('proves a timer that restarts at the same value on reload (Demo Shop)', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    await applyTimerResetProof([timer('c1', 'Sale ends in 14:59', '14:59')]);
    vi.setSystemTime(1_004_000);
    const live = timer('c1', 'Sale ends in 14:59', '14:59');
    const tick = setTimeout(() => {
      live.el.textContent = 'Sale ends in 14:58';
    }, 500);
    const [c] = await applyTimerResetProof([live]);
    clearTimeout(tick);
    vi.useRealTimers();
    expect(c?.proof).toBe(true);
    expect(proofNote(c?.evidence ?? [])).toBe(
      'Timer read 14:59 after a reload; a real one would read 14:55',
    );
  });
  it('does not accuse an hours-and-minutes deadline that rightly held still', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    await applyTimerResetProof([timer('c1', 'Sale ends in 04:12', '04:12')]);
    vi.setSystemTime(1_010_000);
    const [c] = await applyTimerResetProof([timer('c1', 'Sale ends in 04:12', '04:12')]);
    vi.useRealTimers();
    expect(c?.proof).toBe(false);
  });
});
