// Tripwire – hidden_costs heuristic
// Finds service/processing/handling fees on cart/checkout pages.
import type { Candidate } from '../types.js';
import { getDoc, getDocRoot, trimText, getContext } from './utils.js';

export const FEE_RE =
  /\b(service|processing|handling|convenience|booking|resort|admin(istration)?)\s+(fee|charge|surcharge)\b/i;

/** URLs / headings that indicate a cart or checkout context */
const CHECKOUT_CONTEXT_RE = /\b(cart|basket|checkout|order|payment|purchase|billing)\b/i;

let candidateCounter = 0;

function nextId(): string {
  return `c${String(++candidateCounter)}`;
}

function isCheckoutContext(doc: Document): boolean {
  const url = doc.URL;
  const title = doc.title;
  const h1 = doc.querySelector('h1')?.textContent ?? '';
  return (
    CHECKOUT_CONTEXT_RE.test(url) || CHECKOUT_CONTEXT_RE.test(title) || CHECKOUT_CONTEXT_RE.test(h1)
  );
}

export function detectHiddenCosts(root: Document | Element): Candidate[] {
  const doc = getDoc(root);
  const candidates: Candidate[] = [];
  const seen = new Set<Element>();

  if (!isCheckoutContext(doc)) return candidates;

  const treeRoot = getDocRoot(root);

  const walker = doc.createTreeWalker(treeRoot, NodeFilter.SHOW_TEXT, null);

  let node: Node | null;
  while ((node = walker.nextNode()) !== null) {
    const text = node.textContent ?? '';
    if (!FEE_RE.test(text)) continue;

    const el = node.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);

    const match = FEE_RE.exec(text);
    candidates.push({
      id: nextId(),
      pattern: 'hidden_costs',
      text: trimText(el),
      context: getContext(el),
      evidence: [`fee-label:${(match?.[0] ?? text).slice(0, 80)}`],
      proof: false,
      heuristicScore: 0.72,
      el,
    });
  }

  return candidates;
}
