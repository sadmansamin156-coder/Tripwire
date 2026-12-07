// Tripwire – fake_urgency heuristic
// Finds countdowns, deadlines, and urgency text that may be fake.
import type { Candidate } from '../types.js';
import { getDoc, getDocRoot, trimText, getContext } from './utils.js';

/** Matches MM:SS or HH:MM:SS countdown patterns */
const COUNTDOWN_RE = /\b\d{1,2}:\d{2}(:\d{2})?\b/;
/** Matches verbal urgency cues */
const URGENCY_TEXT_RE =
  /\b(ends?\s+in|expir(es?|ing)|hurry|limited\s+time|today\s+only|act\s+now|last\s+chance)\b/i;

// [Ember, 6 Dec 2026] Field test, three false alarms on live sites, each narrowed here:
// a hotel's check-in time ("From 3:00 PM") and a video's length ("1:25") were read as
// countdowns, and "limited time" in a 600-character legal footnote and "due to expire"
// in a news story were read as urgency.
/** A time of day, which is not a countdown. */
// A time with a time zone (AliExpress: "Dec 13, 11:59 EST") is a stated hour too.
const CLOCK_RE = /\b\d{1,2}:\d{2}(:\d{2})?\s*([ap]\.?m\b\.?|([ECMP][SD]?T|GMT|UTC|BST|CES?T)\b)/gi;
/** What makes a clock a countdown: words of a deadline or an offer beside it. */
const DEADLINE_NEAR_RE =
  /\b(ends?|ending|left|remaining|hurry|expir\w*|offers?|sale|deals?|countdown|timer|reserved?|limited|order within|only)\b/i;
/** Urgency wording presses when it is a label or a banner, not a sentence in prose. */
const PROSE_LENGTH = 200;

/** The element's own text and its two nearest containers', while they stay short. */
function nearbyText(el: Element): string {
  let text = el.textContent;
  for (let up = el.parentElement, i = 0; up && i < 2; up = up.parentElement, i++) {
    const wider = up.textContent;
    if (wider.length > 300) break;
    text = wider;
  }
  return text;
}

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
    const text = (node.textContent ?? '').replace(CLOCK_RE, '');
    if (!COUNTDOWN_RE.test(text) && !URGENCY_TEXT_RE.test(text)) continue;

    const el = node.parentElement;
    if (!el || seen.has(el)) continue;
    // A timer's text is little more than the time. AliExpress: a model car's title,
    // "1:43 Alloy 3 Doors Open…" (its scale), beside "New shoppers only".
    const hasCountdown =
      COUNTDOWN_RE.test(text) && text.trim().length <= 60 && DEADLINE_NEAR_RE.test(nearbyText(el));
    if (!hasCountdown && !URGENCY_TEXT_RE.test(text)) continue;
    if (!hasCountdown && el.textContent.length > PROSE_LENGTH) continue;
    seen.add(el);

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
