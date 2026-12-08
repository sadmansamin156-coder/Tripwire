// Tripwire – visibility.ts
// [Ember, 30 Nov 2026] A trick the shopper cannot see is not a trick on this page.
// Field test: a marketplace keeps several closed dialogs in the page, each with its own
// "Cancel", and Tripwire flagged every one as "Hard to cancel". Only what is
// rendered on screen now may become a finding.

/** Hidden by markup alone (testable without layout): aria-hidden, inert, the hidden
 *  attribute, or inside a <dialog> that is not open. */
export function hiddenByMarkup(el: Element): boolean {
  if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return true;
  const dialog = el.closest('dialog');
  return dialog !== null && !dialog.hasAttribute('open');
}

function rendered(el: Element): boolean {
  if (typeof el.checkVisibility === 'function') {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
  }
  const r = el.getBoundingClientRect();
  if (r.width * r.height < 4) return false;
  // Parked off-screen (left: -9999px), as screen-reader-only and stashed widgets are.
  const doc = el.ownerDocument.documentElement;
  return (
    r.right > 0 &&
    r.bottom > -doc.scrollHeight &&
    r.left < Math.max(doc.scrollWidth, window.innerWidth)
  );
}

/** True when the shopper can see the element now. A styled checkbox hides the real
 *  input and shows its label, so for checkboxes and switches the label counts. */
export function isShown(el: Element): boolean {
  if (hiddenByMarkup(el)) return false;
  if (rendered(el)) return true;
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    const labels: Element[] = Array.from(el.labels ?? []);
    const wrap = el.closest('label');
    if (wrap) labels.push(wrap);
    const next = el.nextElementSibling;
    if (next) labels.push(next);
    return labels.some((l) => !hiddenByMarkup(l) && rendered(l));
  }
  return false;
}

/** [Ember, 8 Dec 2026] Sir's order: nothing a buyer typed is read. An input's value is
 *  taken only when the input is a button (its value is the button's words); a text,
 *  email, password or card field answers with nothing. Every detector reads through
 *  this, and a test keeps any other read of a field's value out of the code. */
export function buttonValue(el: Element): string {
  return el instanceof HTMLInputElement && /^(submit|button|reset)$/.test(el.type) ? el.value : '';
}
