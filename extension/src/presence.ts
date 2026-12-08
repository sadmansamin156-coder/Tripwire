// Tripwire – presence.ts
// [Ember, 8 Dec 2026] Sir's order: Tripwire stays while the buyer is there and ends its
// work by itself when they are not. "There" is told from movement alone: the pointer
// moving or pressing, the wheel, a touch, the tab coming back into view. The listener
// takes no argument, so it cannot read where the pointer is or what was pressed; keys
// are not listened to at all. One number is kept, in this page's memory: when the last
// movement was. After `idleMs()` without one, `onEnd` runs; over the last 30 seconds
// `onLeft` counts down, so the panel can ask, and `stay` (or any movement) starts again.

const SIGNS = ['pointermove', 'pointerdown', 'wheel', 'touchstart'] as const;
export const WARN_MS = 30_000;
export const STAY_DEFAULT_MIN = 5;

export interface Presence {
  /** The buyer pressed Stay: the time starts again. */
  stay(): void;
  stop(): void;
}

/** The minutes to stay without movement, from the stored setting. */
export function stayMs(stored: unknown): number {
  const n = Number(stored);
  return (Number.isFinite(n) && n >= 1 && n <= 60 ? n : STAY_DEFAULT_MIN) * 60_000;
}

export function watchPresence(
  idleMs: () => number,
  onLeft: (seconds: number | null) => void,
  onEnd: () => void,
  win: Window = window,
  now: () => number = Date.now,
): Presence {
  let last = now();
  let asking = false;
  const seen = (): void => {
    last = now();
  };
  const back = (): void => {
    if (win.document.visibilityState === 'visible') seen();
  };
  const stop = (): void => {
    win.clearInterval(timer);
    for (const s of SIGNS) win.removeEventListener(s, seen, true);
    win.document.removeEventListener('visibilitychange', back);
  };
  const tick = (): void => {
    const left = idleMs() - (now() - last);
    if (left <= 0) {
      stop();
      onEnd();
      return;
    }
    const ask = left <= WARN_MS;
    if (ask || asking) onLeft(ask ? Math.ceil(left / 1000) : null);
    asking = ask;
  };
  for (const s of SIGNS) win.addEventListener(s, seen, { capture: true, passive: true });
  win.document.addEventListener('visibilitychange', back);
  const timer = win.setInterval(tick, 1000);
  return {
    stay: () => {
      seen();
      tick(); // the question goes at once, not a second later
    },
    stop,
  };
}
