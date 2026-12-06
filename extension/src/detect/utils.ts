// Tripwire – shared detector utilities
// Cross-JSDOM-safe helpers used by all heuristic detectors.

export function isDocument(root: Document | Element): root is Document {
  return 'createTreeWalker' in root;
}

export function getDoc(root: Document | Element): Document {
  return isDocument(root) ? root : root.ownerDocument;
}

export function getDocRoot(root: Document | Element): Element {
  return isDocument(root) ? root.body : root;
}

export function trimText(el: Element): string {
  return el.textContent.replace(/\s+/g, ' ').trim().slice(0, 280);
}

export function getContext(el: Element): string {
  const heading =
    el.closest('section, article, [id], [data-section]')?.querySelector('h1,h2,h3,h4') ??
    el.closest('header') ??
    el.parentElement?.closest('[class]');
  return (heading?.textContent ?? el.parentElement?.textContent ?? '').trim().slice(0, 400);
}
