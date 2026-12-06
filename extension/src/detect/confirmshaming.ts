// Tripwire – confirmshaming heuristic
// Finds decline buttons/links in modals whose text shames or guilts the user.
import type { Candidate } from '../types.js';
import { getDocRoot, trimText, getContext } from './utils.js';

/** Must start with one of these phrases and be more than 4 words total */
const SHAME_START_RE =
  /^\s*(no\b|no\s+thanks?|i\s+don'?t|i'?d\s+rather|maybe\s+later|i\s+prefer\s+not)/i;

let candidateCounter = 0;

function nextId(): string {
  return `c${String(++candidateCounter)}`;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function detectConfirmshaming(root: Document | Element): Candidate[] {
  const docRoot = getDocRoot(root);
  const candidates: Candidate[] = [];
  const seen = new Set<Element>();

  const checkEl = (el: Element): void => {
    if (seen.has(el)) return;
    const text = trimText(el);
    if (!SHAME_START_RE.test(text)) return;
    if (wordCount(text) <= 4) return;
    seen.add(el);
    candidates.push({
      id: nextId(),
      pattern: 'confirmshaming',
      text,
      context: getContext(el),
      evidence: [`shame-text:${text.slice(0, 100)}`],
      proof: false,
      heuristicScore: 0.7,
      el,
    });
  };

  // Decline buttons in modals — most common confirmshaming location
  for (const modal of docRoot.querySelectorAll(
    'dialog, [role="dialog"], [class*="modal"], [class*="popup"], [class*="overlay"], form',
  )) {
    for (const el of modal.querySelectorAll(
      'button, a, [role=button], input[type=submit], input[type=button]',
    )) {
      checkEl(el);
    }
  }

  // Also check decline-style links in the full doc near sign-up forms
  for (const el of docRoot.querySelectorAll('button, a[href], [role=button]')) {
    checkEl(el);
  }

  return candidates;
}
