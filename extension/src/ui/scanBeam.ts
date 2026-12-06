// Tripwire – the scanner beam
// [Ember, 1 Dec 2026] While Tripwire reads a page, a red wire sweeps down what the
// shopper can see, and the findings light up once it has passed. It sits in its own
// closed shadow root, never takes a click (pointer-events: none), and moves by
// transform and opacity only, so it costs the page nothing to draw. Reduce Motion
// skips it.

const TAG = 'tripwire-beam';
const DURATION_MS = 1000;
const TRAIL = 140; // the glow above the wire, in px

const CSS = `
.beam {
  position: absolute; left: 0; right: 0; top: 0; height: ${String(TRAIL)}px;
  transform: translateY(-${String(TRAIL)}px); will-change: transform, opacity;
  background: linear-gradient(180deg, rgba(255, 59, 48, 0) 0%, rgba(255, 59, 48, 0.07) 70%, rgba(255, 59, 48, 0.2) 100%);
}
.wire {
  position: absolute; left: 0; right: 0; bottom: -1px; height: 2px;
  background: linear-gradient(90deg, rgba(255, 59, 48, 0) 0%, #ff3b30 12%, #ff8a80 50%, #ff3b30 88%, rgba(255, 59, 48, 0) 100%);
  box-shadow: 0 0 14px 2px rgba(255, 59, 48, 0.6), 0 0 2px rgba(255, 255, 255, 0.7);
}
`;

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Removes a beam still on the page (a closed panel, a new scan). */
export function stopSweep(): void {
  document.querySelectorAll(TAG).forEach((el) => el.remove());
}

/** Sweeps the beam down the visible page. Resolves when it has passed (at once under
 *  Reduce Motion), so the findings can light up behind it. */
export function sweep(): Promise<void> {
  stopSweep();
  if (reducedMotion()) return Promise.resolve();
  const host = document.createElement(TAG);
  host.style.cssText =
    'all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;contain:strict;overflow:hidden;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>${CSS}</style><div class="beam"><div class="wire"></div></div>`;
  document.documentElement.appendChild(host);
  const beam = root.querySelector('.beam');
  if (!beam) {
    host.remove();
    return Promise.resolve();
  }
  const end = `translateY(${String(window.innerHeight)}px)`;
  const run = beam.animate(
    [
      { transform: `translateY(-${String(TRAIL)}px)`, opacity: 0 },
      { opacity: 1, offset: 0.08 },
      { transform: end, opacity: 1, offset: 0.9 },
      { transform: end, opacity: 0 },
    ],
    { duration: DURATION_MS, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' },
  );
  return new Promise((resolve) => {
    const done = (): void => {
      host.remove();
      resolve();
    };
    run.onfinish = done;
    run.oncancel = done;
  });
}
