// [Ember, 8 Dec 2026] The score's rules, pinned. The README states them for the buyer;
// this test reads that section and holds the code to it, so neither can drift alone.
// (Gemini's suggestion, taken on Sir's word: "Yes, do both".)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { areaScores, averageScore, buildBrief, type BriefInput } from '../extension/src/brief.js';
import { trustBandFromScore } from '../extension/src/merge.js';
import { BAND_LABEL, bandLabel } from '../extension/src/ui/panel.js';

const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf-8');
const section = readme.slice(
  readme.indexOf('## How the Trust Score is worked out'),
  readme.indexOf('## Privacy'),
);
const input = (over: Partial<BriefInput>): BriefInput =>
  ({
    isShop: false,
    off: [],
    safety: [],
    trackers: [],
    afterReject: 0,
    beforeConsent: false,
    findings: [],
    pending: 0,
    ...over,
  }) as BriefInput;
const scoreOf = (over: Partial<BriefInput>, key: string): number | undefined =>
  areaScores(input(over), []).find((a) => a.key === key)?.score;

describe('the Trust Score, as the README states it', () => {
  it('the README has the section, with every number and word the code uses', () => {
    expect(section.length).toBeGreaterThan(200);
    for (const said of [
      'Clear: 100',
      'A note: 75',
      'A warning: 40',
      'at 79 or below',
      '"All clear"',
      '80 to 99: "Mostly clear"',
      '50 to 79: "Some concerns"',
      'Below 50: "Serious concerns"',
      'called Player on a page to watch',
    ])
      expect(section, said).toContain(said);
  });

  it('an area scores 100 clear, 75 with a note, 40 with a warning', () => {
    expect(scoreOf({}, 'trackers')).toBe(100);
    expect(scoreOf({ trackers: [{ kind: 'ads', company: 'Acme Ads' }] as never }, 'trackers')).toBe(
      75,
    );
    expect(scoreOf({ afterReject: 2 }, 'trackers')).toBe(40);
  });

  it('the score is the plain average of the areas shown', () => {
    const areas = [100, 75, 100].map((score, i) => ({
      key: `k${String(i)}`,
      label: '',
      state: 'clear',
      score,
    }));
    expect(averageScore(areas as never, [])).toEqual({ score: 92, held: 0 });
  });

  it('any trick shown, or a warning in any area, holds it at 79', () => {
    const clean = [100, 100, 100].map((score) => ({ key: 'k', label: '', state: 'clear', score }));
    expect(averageScore(clean as never, [{ id: 't' } as never]).score).toBe(79);
    const warned = [100, 100, 100, 100, 40].map((score, i) => ({
      key: 'k',
      label: '',
      state: i === 4 ? 'warning' : 'clear',
      score,
    }));
    expect(averageScore(warned as never, []).score).toBe(79); // the average is 88
  });

  it('the words change at 80 and at 50, and "All clear" needs 100 with nothing found', () => {
    const word = (score: number, findings = 1): string =>
      bandLabel(trustBandFromScore(score), score, findings);
    expect(word(100, 0)).toBe('All clear');
    expect([word(99), word(80)]).toEqual(['Mostly clear', 'Mostly clear']);
    expect([word(79), word(50)]).toEqual(['Some concerns', 'Some concerns']);
    expect([word(49), word(0)]).toEqual(['Serious concerns', 'Serious concerns']);
    expect(Object.values(BAND_LABEL)).toEqual([
      'Mostly clear',
      'Some concerns',
      'Serious concerns',
    ]);
  });

  it('a page to watch has the same areas as any page: Player is Pressure by another name', () => {
    const watch = buildBrief(input({ stream: { cost: 'free' } }));
    const plain = buildBrief(input({}));
    expect(watch.map((r) => r.key)).toEqual(plain.map((r) => r.key));
    expect(watch.find((r) => r.key === 'pressure')?.label).toBe('Player');
  });
});
