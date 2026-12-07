// [Ember, 6 Dec 2026] The settings module the panel and the settings page share.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CHECKS,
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
  it('lists every check the settings page has a switch for, with its label', () => {
    const html = readFileSync('extension/options.html', 'utf8').replace(/\s+/g, ' ');
    const ids = [...html.matchAll(/id="chk-([a-z_]+)"/g)].map((m) => m[1]);
    expect(CHECKS.map((c) => c.id).sort()).toEqual([...ids].sort());
    for (const c of CHECKS)
      expect(html, c.id).toMatch(new RegExp(`for="chk-${c.id}" ?> ?${c.label} ?</label`));
  });

  it('keeps the list of checks that are off, so a new check starts on', async () => {
    const data = storage({});
    expect([...(await readChecksOff())]).toEqual([]);
    await setCheck('trackers', false);
    await setCheck('deals', false);
    expect(data.checksOff).toEqual(['trackers', 'deals']);
    await setCheck('trackers', true);
    await setCheck('trackers', true);
    expect(data.checksOff).toEqual(['deals']);
    expect((await readChecksOff()).has('deals')).toBe(true);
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
