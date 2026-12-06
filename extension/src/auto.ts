// Tripwire – automatic scanning marker
// [Ember, 1 Dec 2026] When the shopper turns on "Scan pages as they open", the worker
// registers this file just before content.js. It only tells content.js that it was
// started by a page opening rather than by a click on the toolbar button.
declare global {
  interface Window {
    __tripwireAuto?: boolean;
  }
}

window.__tripwireAuto = true;

export {};
