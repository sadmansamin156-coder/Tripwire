// Tripwire – sneaking (pre-ticked box) heuristic
// Finds checkboxes and toggles that were checked in the original HTML.
import type { Candidate } from '../types.js';
import { getDoc, getDocRoot, getContext } from './utils.js';
import { moneyIn } from './pricing.js';
import { smallPrint } from './tricks.js';

/** [Ember, 8 Dec 2026] What a box ticked for you adds to the bill, and how small it is
 *  printed: "added-cost=$6.99", "print=11px". */
function costOf(label: string, el: Element): string[] {
  const money = moneyIn(label).find((m) => m.value > 0);
  if (!money) return [];
  const print = smallPrint(el.closest('label') ?? el.parentElement ?? el);
  return [`added-cost=${money.symbol}${money.value.toFixed(2)}`, ...(print ? [print] : [])];
}

/** Label text that indicates an add-on, marketing, or cost */
const ADDON_RE =
  /\b(insurance|protection\s+plan|warranty|newsletter|email|deals?|marketing|donation|add-on|sharing|data|membership|subscription|\$[\d.]+)\b/i;

let candidateCounter = 0;

function nextId(): string {
  return `c${String(++candidateCounter)}`;
}

function escapeCss(id: string): string {
  // Simple CSS escaping for use in attribute selectors
  return id.replace(/([^\w-])/g, '\\$1');
}

function getLabelText(input: HTMLInputElement, doc: Document): string {
  if (input.id) {
    const label = doc.querySelector<HTMLLabelElement>(`label[for="${escapeCss(input.id)}"]`);
    if (label) return label.textContent.replace(/\s+/g, ' ').trim();
  }
  const wrapping = input.closest('label');
  if (wrapping) return wrapping.textContent.replace(/\s+/g, ' ').trim();
  const sibling = input.nextElementSibling;
  if (sibling) return sibling.textContent.replace(/\s+/g, ' ').trim();
  return '';
}

export function detectSneaking(root: Document | Element): Candidate[] {
  const doc = getDoc(root);
  const docRoot = getDocRoot(root);
  const candidates: Candidate[] = [];

  // Standard checkboxes
  for (const input of docRoot.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) {
    if (!input.defaultChecked) continue;

    const labelText = getLabelText(input, doc);
    const isAddon = ADDON_RE.test(labelText);

    candidates.push({
      id: nextId(),
      pattern: 'sneaking',
      text: labelText.slice(0, 280) || input.name,
      context: getContext(input),
      evidence: [
        'defaultChecked=true',
        ...(isAddon ? ['label-mentions-addon'] : []),
        ...costOf(labelText, input),
      ],
      proof: false,
      heuristicScore: isAddon ? 0.85 : 0.65,
      el: input,
    });
  }

  // ARIA switches
  for (const toggle of docRoot.querySelectorAll('[role=switch][aria-checked=true]')) {
    const labelText = (toggle.getAttribute('aria-label') ?? toggle.textContent)
      .replace(/\s+/g, ' ')
      .trim();
    const isAddon = ADDON_RE.test(labelText);
    candidates.push({
      id: nextId(),
      pattern: 'sneaking',
      text: labelText.slice(0, 280) || 'switch',
      context: getContext(toggle),
      evidence: [
        'aria-checked=true',
        ...(isAddon ? ['label-mentions-addon'] : []),
        ...costOf(labelText, toggle),
      ],
      proof: false,
      heuristicScore: isAddon ? 0.85 : 0.65,
      el: toggle,
    });
  }

  return candidates;
}
