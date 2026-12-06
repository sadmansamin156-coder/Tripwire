// Tripwire – obstruction heuristic
// Finds cancel/decline/unsubscribe options near accept options in the same container.
import type { Candidate } from '../types.js';
import { getDocRoot, trimText, getContext } from './utils.js';

const DECLINE_RE =
  /\b(cancel|unsubscribe|decline|opt.?out|no\s+thanks?|remove|delete\s+account|close\s+account)\b/i;
const ACCEPT_RE =
  /\b(subscribe|confirm|keep|save|continue|proceed|accept|yes|join|start|activate|enable)\b/i;

let candidateCounter = 0;

function nextId(): string {
  return `c${String(++candidateCounter)}`;
}

function findInteractives(container: Element): Element[] {
  return Array.from(
    container.querySelectorAll(
      'button, a[href], input[type=submit], input[type=button], [role=button]',
    ),
  );
}

export function detectObstruction(root: Document | Element): Candidate[] {
  const docRoot = getDocRoot(root);
  const candidates: Candidate[] = [];
  const seen = new Set<Element>();

  // Look in dialogs, forms, card sections for paired actions
  const containers = Array.from(
    docRoot.querySelectorAll(
      'dialog, [role="dialog"], form, .card, [class*="card"], [class*="modal"], [class*="actions"], [class*="membership"]',
    ),
  );

  for (const container of containers) {
    const interactives = findInteractives(container);
    if (interactives.length < 2) continue;

    const declines = interactives.filter((el) => DECLINE_RE.test(el.textContent));
    const accepts = interactives.filter((el) => ACCEPT_RE.test(el.textContent));

    if (declines.length === 0 || accepts.length === 0) continue;

    for (const declineEl of declines) {
      if (seen.has(declineEl)) continue;
      seen.add(declineEl);

      const firstAccept = accepts[0];
      candidates.push({
        id: nextId(),
        pattern: 'obstruction',
        text: trimText(declineEl),
        context: getContext(declineEl),
        evidence: [
          `decline-text:${trimText(declineEl)}`,
          `accept-nearby:${firstAccept ? trimText(firstAccept) : ''}`,
        ],
        proof: false,
        heuristicScore: 0.5,
        el: declineEl,
      });
    }
  }

  // Also walk the whole doc for standalone decline text nodes near an accept
  const allInteractives = findInteractives(docRoot);
  for (const el of allInteractives) {
    if (seen.has(el)) continue;
    if (!DECLINE_RE.test(el.textContent)) continue;

    // Check siblings/neighbours for accept
    const parent = el.parentElement;
    if (!parent) continue;
    const siblings = findInteractives(parent);
    const hasAccept = siblings.some((s) => s !== el && ACCEPT_RE.test(s.textContent));
    if (!hasAccept) continue;

    seen.add(el);
    candidates.push({
      id: nextId(),
      pattern: 'obstruction',
      text: trimText(el),
      context: getContext(el),
      evidence: [`decline-text:${trimText(el)}`, 'accept-nearby'],
      proof: false,
      heuristicScore: 0.45,
      el,
    });
  }

  return candidates;
}
