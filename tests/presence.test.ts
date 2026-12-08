// [Ember, 8 Dec 2026] Sir's order: Tripwire stays while the buyer is there (told from
// movement alone, read from nothing) and ends by itself after five idle minutes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STAY_DEFAULT_MIN, stayMs, watchPresence } from '../extension/src/presence.js';

const MIN = 60_000;

describe('presence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const start = (idle = 5 * MIN) => {
    const left: (number | null)[] = [];
    const end = vi.fn();
    const p = watchPresence(
      () => idle,
      (s) => left.push(s),
      end,
    );
    return { left, end, p };
  };

  it('ends after five minutes with no movement, asking over the last 30 seconds', () => {
    const { left, end } = start();
    vi.advanceTimersByTime(4 * MIN + 29_000);
    expect(left).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(left).toEqual([30]);
    vi.advanceTimersByTime(29_000);
    expect(left.at(-1)).toBe(1);
    expect(end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(end).toHaveBeenCalledTimes(1);
    // Ended: nothing more is asked and nothing is listened for.
    const asked = left.length;
    vi.advanceTimersByTime(10 * MIN);
    expect(left).toHaveLength(asked);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it.each(['pointermove', 'pointerdown', 'wheel', 'touchstart'])(
    'a %s is the buyer being there: the time starts again',
    (type) => {
      const { left, end } = start();
      vi.advanceTimersByTime(4 * MIN);
      window.dispatchEvent(new Event(type));
      vi.advanceTimersByTime(4 * MIN);
      expect(left).toEqual([]);
      expect(end).not.toHaveBeenCalled();
      vi.advanceTimersByTime(MIN);
      expect(end).toHaveBeenCalledTimes(1);
    },
  );

  it('movement while it is asking takes the question away', () => {
    const { left, end } = start();
    vi.advanceTimersByTime(4 * MIN + 40_000);
    expect(left.at(-1)).toBe(20);
    window.dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(1000);
    expect(left.at(-1)).toBeNull();
    vi.advanceTimersByTime(4 * MIN);
    expect(end).not.toHaveBeenCalled();
  });

  it('Stay answers at once and gives the whole time again', () => {
    const { left, end, p } = start();
    vi.advanceTimersByTime(4 * MIN + 50_000);
    p.stay();
    expect(left.at(-1)).toBeNull(); // no wait for the next second (under 400 ms)
    vi.advanceTimersByTime(4 * MIN + 29_000);
    expect(left.at(-1)).toBeNull();
    expect(end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(31_000);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('a key is not listened for, and stop removes every listener', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { end, p } = start();
    const types = add.mock.calls.map((c) => c[0]);
    expect(types).toEqual(['pointermove', 'pointerdown', 'wheel', 'touchstart']);
    vi.advanceTimersByTime(4 * MIN);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    p.stop();
    expect(remove.mock.calls.map((c) => c[0])).toEqual(types);
    vi.advanceTimersByTime(10 * MIN);
    expect(end).not.toHaveBeenCalled();
    add.mockRestore();
    remove.mockRestore();
  });

  it('reads nothing from a movement: the listener takes no argument', () => {
    const src = readFileSync(join(__dirname, '..', 'extension', 'src', 'presence.ts'), 'utf-8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    expect(src).toContain('const seen = (): void =>');
    expect(src).not.toMatch(
      /\bkey(down|up|press)?\b|clientX|clientY|pageX|screenX|\.target\b|\.code\b|\.data\b|input/i,
    );
  });

  it('five minutes unless the buyer chose otherwise', () => {
    expect(STAY_DEFAULT_MIN).toBe(5);
    expect(stayMs(undefined)).toBe(5 * MIN);
    expect(stayMs('2')).toBe(2 * MIN);
    expect(stayMs('15')).toBe(15 * MIN);
    expect(stayMs('0')).toBe(5 * MIN);
    expect(stayMs('nonsense')).toBe(5 * MIN);
  });
});
