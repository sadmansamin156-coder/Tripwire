// Tripwire – "Reject means reject?"
// [Ember, 1 Dec 2026] While the panel is open and a cookie banner is waiting, Tripwire
// listens for the shopper's own click on it. After a click on Reject (or "Essential
// only", "Decline" and the like), it watches the browser's resource list for a few
// seconds and reports which trackers the page contacted afterwards. A click on Accept
// ends the watch. Tripwire never clicks anything itself.
//
// It states what loaded and when, not whether that was lawful: some services may run
// without consent, and Google's Consent Mode pings that declare the refusal
// (gcs=G100) are not counted. Nothing leaves the device.
import {
  ACCEPT_WORDS,
  REJECT_WORDS,
  buttonText,
  findTrackers,
  isConsentModePing,
  type Tracker,
} from './trackers.js';

export const WATCH_MS = 8000;

export interface RejectTracker extends Tracker {
  /** Milliseconds after the click when the first request to it started. */
  afterMs: number;
}

export interface RejectView {
  state: 'watching' | 'done';
  /** Advertising, analytics and session-recording services contacted after Reject. */
  trackers: RejectTracker[];
  /** Cookieless Consent Mode pings left out of the count. */
  skipped: number;
  /** Wall-clock time of the click, for the report. */
  pressedAt: number;
}

const CONTROL = 'button, a, [role="button"], input[type="button"], input[type="submit"], label';

/** What the click after `t0` (a performance.now() time) has led the page to load. */
export function afterReject(
  entries: { name: string; startTime: number }[],
  t0: number,
  pageHost: string,
): { trackers: RejectTracker[]; skipped: number } {
  const later = entries.filter((e) => e.startTime >= t0);
  const pings = later.filter((e) => isConsentModePing(e.name));
  const counted = later.filter((e) => !isConsentModePing(e.name));
  const first = new Map<string, number>();
  const found = findTrackers(
    counted.map((e) => e.name),
    pageHost,
  ).filter((t) => t.kind !== 'tags');
  for (const t of found) {
    const hit = counted.find((e) =>
      findTrackers([e.name], pageHost).some((x) => x.company === t.company && x.kind === t.kind),
    );
    first.set(t.id, Math.max(0, Math.round((hit?.startTime ?? t0) - t0)));
  }
  return {
    trackers: found.map((t) => ({ ...t, afterMs: first.get(t.id) ?? 0 })),
    skipped: pings.length,
  };
}

/**
 * Starts listening. `onUpdate` is called when Reject is pressed (state "watching"),
 * as trackers appear, and once the watch ends ("done"). Returns the stop function.
 */
export function watchConsent(
  doc: Document,
  banners: Element[],
  onUpdate: (view: RejectView) => void,
): () => void {
  const view = doc.defaultView;
  if (!view || banners.length === 0) return () => undefined;
  let observer: PerformanceObserver | null = null;
  let timer: number | null = null;
  let t0 = 0;
  let pressedAt = 0;
  let finished = false;

  const report = (state: RejectView['state']): void => {
    const entries = view.performance.getEntriesByType('resource');
    onUpdate({ state, ...afterReject(entries, t0, view.location.hostname), pressedAt });
  };

  const stop = (): void => {
    doc.removeEventListener('click', onClick, true);
    observer?.disconnect();
    observer = null;
    if (timer !== null) view.clearTimeout(timer);
    timer = null;
  };

  function onClick(e: Event): void {
    const target = e.target instanceof Element ? e.target.closest(CONTROL) : null;
    if (!target || !banners.some((b) => b.contains(target))) return;
    const words = buttonText(target);
    if (ACCEPT_WORDS.test(words) && !REJECT_WORDS.test(words)) {
      stop(); // the shopper agreed: nothing to check
      return;
    }
    if (!REJECT_WORDS.test(words) || t0 !== 0) return;
    // The click itself is the start: whatever began loading before it is not counted.
    t0 = view?.performance.now() ?? 0;
    pressedAt = Date.now();
    doc.removeEventListener('click', onClick, true);
    try {
      view?.performance.setResourceTimingBufferSize(2000);
    } catch {
      /* the default buffer will do */
    }
    report('watching');
    try {
      observer = new PerformanceObserver(() => {
        if (!finished) report('watching');
      });
      observer.observe({ type: 'resource', buffered: false });
    } catch {
      observer = null;
    }
    timer =
      view?.setTimeout(() => {
        finished = true;
        report('done');
        stop();
      }, WATCH_MS) ?? null;
  }

  doc.addEventListener('click', onClick, true);
  return stop;
}
