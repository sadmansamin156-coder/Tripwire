// [Ember, 6 Dec 2026] The settings module the panel and the settings page share.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CHECKS,
  CHECK_GROUPS,
  readChecksOff,
  readFindingPrefs,
  rememberedSites,
  setCheck,
  setShowLow,
} from '../extension/src/settings.js';

/** chrome.storage.local over a plain object. */
function storage(start: Record<string, unknown>): Record<string, unknown> {
  const data = { ...start };
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (keys: string | string[] | null) => {
          if (keys === null) return { ...data };
          const out: Record<string, unknown> = {};
          for (const k of [keys].flat()) if (k in data) out[k] = data[k];
          return out;
        },
        set: async (patch: Record<string, unknown>) => {
          Object.assign(data, patch);
        },
      },
    },
  });
  return data;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('settings', () => {
  // [Ember, 6 Dec 2026] The settings page draws its switches from this list (Step 12),
  // so there is no second, hand-written list to drift from it.
  it('is the one list of checks: the page holds none of its own, and every group is shown', () => {
    const html = readFileSync('extension/options.html', 'utf8');
    expect(html).not.toMatch(/id="chk-/);
    expect(html).toContain('id="checks"');
    expect([...new Set(CHECKS.map((c) => c.group))]).toEqual([...CHECK_GROUPS]);
    expect(new Set(CHECKS.map((c) => c.id)).size).toBe(CHECKS.length);
  });

  it('keeps the list of checks that are off, so a new check starts on', async () => {
    const data = storage({});
    expect([...(await readChecksOff())]).toEqual(['history']);
    await setCheck('trackers', false);
    await setCheck('deals', false);
    expect(data.checksOff).toEqual(['trackers', 'deals']);
    await setCheck('trackers', true);
    await setCheck('trackers', true);
    expect(data.checksOff).toEqual(['deals']);
    expect((await readChecksOff()).has('deals')).toBe(true);
  });

  // [Ember, 8 Dec 2026] Sir's order: after a scan, nothing is kept unless the buyer asks.
  it('remembering starts off, and is on only when the buyer turned it on', async () => {
    const data = storage({ checksOff: ['history', 'deals'] });
    expect((await readChecksOff()).has('history')).toBe(true);
    await setCheck('history', true);
    expect(data.remember).toBe(true);
    expect([...(await readChecksOff())]).toEqual(['deals']);
    await setCheck('trackers', false);
    expect(data.checksOff).toEqual(['deals', 'trackers']);
    await setCheck('history', false);
    expect((await readChecksOff()).has('history')).toBe(true);
  });

  it('reads the finding preferences, old switch included', async () => {
    storage({});
    expect(await readFindingPrefs()).toEqual({ sensitivity: 'balanced', showLowConfidence: false });
    storage({ showLowConfidence: true });
    expect(await readFindingPrefs()).toEqual({ sensitivity: 'all', showLowConfidence: true });
    storage({ sensitivity: 'strict', showLowConfidence: true });
    expect(await readFindingPrefs()).toEqual({ sensitivity: 'strict', showLowConfidence: false });
  });

  it('showing low-confidence findings is "Everything"; off leaves a stricter choice alone', async () => {
    const data = storage({});
    await setShowLow(true);
    expect(data).toMatchObject({ sensitivity: 'all', showLowConfidence: true });
    await setShowLow(false);
    expect(data).toMatchObject({ sensitivity: 'balanced', showLowConfidence: false });
    const strict = storage({ sensitivity: 'strict' });
    await setShowLow(false);
    expect(strict.sensitivity).toBe('strict');
  });

  it('counts the sites remembered', async () => {
    storage({
      tripwire_site_a: [],
      'tripwire_site_b.shop': [],
      tripwire_price_a: {},
      checksOff: [],
    });
    expect(await rememberedSites()).toBe(2);
  });
});
