// Tripwire – ui/keepAlive.ts
// [Ember, 1 Dec 2026] A site can remove Tripwire's panel or outlines with a line of
// script (Sir's order: put the warning back if the site strips it). Each of Tripwire's
// hosts is watched while it is meant to be shown: if the page takes it out, it goes
// straight back where it was. A site that keeps removing it in a loop is given up on
// after a few tries, so the page and Tripwire never fight over the frame.
const MAX_RETURNS = 8;
const WINDOW_MS = 5000;

/** Watches `host` (a child of <html>); returns the stop function to call before
 *  Tripwire removes it itself. */
export function keepAttached(host: Element, onReturn?: () => void): () => void {
  const parent = host.parentNode ?? document.documentElement;
  const returns: number[] = [];
  let stopped = false;
  const observer = new MutationObserver(() => {
    if (stopped || host.isConnected) return;
    const now = performance.now();
    while (returns.length > 0 && now - (returns[0] ?? 0) > WINDOW_MS) returns.shift();
    if (returns.length >= MAX_RETURNS) {
      observer.disconnect();
      return;
    }
    returns.push(now);
    (parent.isConnected ? parent : document.documentElement).appendChild(host);
    onReturn?.();
  });
  observer.observe(document.documentElement, { childList: true });
  if (parent !== document.documentElement) observer.observe(parent, { childList: true });
  return () => {
    stopped = true;
    observer.disconnect();
  };
}
