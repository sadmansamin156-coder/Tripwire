// Tripwire – fake_urgency heuristic
// Finds countdowns, deadlines, and urgency text that may be fake.
import type { Candidate } from '../types.js';
import { getDoc, getDocRoot, trimText, getContext } from './utils.js';

/** Matches MM:SS or HH:MM:SS countdown patterns */
const COUNTDOWN_RE = /\b\d{1,2}:\d{2}(:\d{2})?\b/;
/** Matches verbal urgency cues */
const URGENCY_TEXT_RE =
  /\b(ends?\s+in|expir(es?|ing)|hurry|limited\s+time|today\s+only|act\s+now|last\s+chance)\b/i;

let candidateCounter = 0;

function nextId(): string {
  return `c${String(++candidateCounter)}`;
}

export function detectFakeUrgency(root: Document | Element): Candidate[] {
  const doc = getDoc(root);
  const treeRoot = getDocRoot(root);
  const candidates: Candidate[] = [];
  const seen = new Set<Element>();

  const walker = doc.createTreeWalker(treeRoot, NodeFilter.SHOW_TEXT, null);

  let node: Node | null;
  while ((node = walker.nextNode()) !== null) {
    const text = node.textContent ?? '';
    if (!COUNTDOWN_RE.test(text) && !URGENCY_TEXT_RE.test(text)) continue;

    const el = node.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);

    const hasCountdown = COUNTDOWN_RE.test(text);
    const heuristicScore = hasCountdown ? 0.75 : 0.55;
    const countdownMatch = COUNTDOWN_RE.exec(text);

    candidates.push({
      id: nextId(),
      pattern: 'fake_urgency',
      text: trimText(el),
      context: getContext(el),
      evidence: [hasCountdown ? `countdown-pattern:${countdownMatch?.[0] ?? ''}` : 'urgency-text'],
      proof: false,
      heuristicScore,
      el,
    });
  }

  return candidates;
}
