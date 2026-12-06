// Tripwire – false_scarcity heuristic
// Finds "Only N left", "X people viewing", and similar social-pressure claims.
import type { Candidate } from '../types.js';
import { getDocRoot, getContext } from './utils.js';

const SCARCITY_RE =
  /\b(only\s+\d+\s+(left|remaining|in\s+stock)|(\d+)\s+(people|others|customers?)\s+(are\s+)?(viewing|looking|bought|watching)|selling\s+fast|almost\s+gone|low\s+stock|high\s+demand|limited\s+stock|limited\s+availability)\b/i;

let candidateCounter = 0;

function nextId(): string {
  return `c${String(++candidateCounter)}`;
}

function trimText(el: Element): string {
  return el.textContent.replace(/\s+/g, ' ').trim().slice(0, 280);
}

export function detectFalseScarcity(root: Document | Element): Candidate[] {
  const docRoot = getDocRoot(root);
  const candidates: Candidate[] = [];
  const seen = new Set<Element>();

  // Walk leaf-ish elements and check combined textContent
  // This handles text split across child elements (e.g. <strong> inside a text)
  const walker = docRoot.querySelectorAll(
    'div, p, span, li, [class*="scarcity"], [class*="badge"], [class*="stock"], [class*="viewer"]',
  );

  // Also walk text nodes from the document for direct matches
  const ownerDoc = docRoot.ownerDocument;
  const treeWalker = ownerDoc.createTreeWalker(docRoot, NodeFilter.SHOW_TEXT, null);

  let node: Node | null;
  while ((node = treeWalker.nextNode()) !== null) {
    const text = node.textContent ?? '';
    if (!SCARCITY_RE.test(text)) continue;
    const el = node.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const match = SCARCITY_RE.exec(text);
    candidates.push({
      id: nextId(),
      pattern: 'false_scarcity',
      text: trimText(el),
      context: getContext(el),
      evidence: [`scarcity-claim:${(match?.[0] ?? text).slice(0, 100)}`],
      proof: false,
      heuristicScore: 0.65,
      el,
    });
  }

  // Also scan parent elements whose combined textContent matches (handles split text nodes)
  for (const el of walker) {
    if (seen.has(el)) continue;
    const combined = el.textContent.replace(/\s+/g, ' ');
    if (!SCARCITY_RE.test(combined)) continue;
    // Only if no child was already found
    const childAlreadyCaptured = Array.from(el.children).some((c) => seen.has(c));
    if (childAlreadyCaptured) continue;
    seen.add(el);
    const match = SCARCITY_RE.exec(combined);
    candidates.push({
      id: nextId(),
      pattern: 'false_scarcity',
      text: trimText(el),
      context: getContext(el),
      evidence: [`scarcity-claim:${(match?.[0] ?? combined).slice(0, 100)}`],
      proof: false,
      heuristicScore: 0.65,
      el,
    });
  }

  return candidates;
}
