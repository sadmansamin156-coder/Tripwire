// Tripwire – candidates.ts
// [Ember, 30 Nov 2026] Every detector numbers its own candidates from "c1", so ids
// collided across detectors and Granite's answers were matched to the wrong rows.
// Several detectors also report the same element twice, or both an element and its
// wrapper. This gives each candidate a unique id and keeps one candidate per thing.
import type { Candidate } from './types.js';

function mergeInto(keep: Candidate, drop: Candidate): Candidate {
  return {
    ...keep,
    proof: keep.proof || drop.proof,
    heuristicScore: Math.max(keep.heuristicScore, drop.heuristicScore),
    evidence: [...new Set([...keep.evidence, ...drop.evidence])],
  };
}

/** Text the shopper never sees: script and style source, templates, <head>. */
const UNSEEN = 'script, style, noscript, template, head';

const UPWARD = 2;
const WIDGET_TEXT_LIMIT = 300;

function ancestors(el: Element, depth: number): Element[] {
  const out: Element[] = [];
  let at = el.parentElement;
  while (at && out.length < depth) {
    out.push(at);
    at = at.parentElement;
  }
  return out;
}

/** The small block two elements share within two levels (one countdown widget), if any. */
function sharedWidget(a: Element, b: Element): Element | null {
  const mine = ancestors(a, UPWARD);
  for (const anc of ancestors(b, UPWARD)) {
    if (!mine.includes(anc)) continue;
    if (anc === anc.ownerDocument.body || anc === anc.ownerDocument.documentElement) return null;
    const text = anc.textContent.replace(/\s+/g, ' ').trim();
    return text.length <= WIDGET_TEXT_LIMIT ? anc : null;
  }
  return null;
}

/** "Sale ends in" and its "14:59" are one countdown, not two: keep the stronger
 *  candidate (the timer), with the whole widget's text and both sets of evidence. */
function joinCountdownWidgets(cands: Candidate[]): Candidate[] {
  const out: Candidate[] = [];
  for (const c of cands) {
    const i =
      c.pattern === 'fake_urgency'
        ? out.findIndex((k) => k.pattern === 'fake_urgency' && sharedWidget(k.el, c.el) !== null)
        : -1;
    const k = i === -1 ? undefined : out[i];
    if (!k) {
      out.push(c);
      continue;
    }
    const widget = sharedWidget(k.el, c.el);
    const [keep, drop] = c.heuristicScore > k.heuristicScore ? [c, k] : [k, c];
    out[i] = {
      ...mergeInto(keep, drop),
      text: (widget?.textContent ?? keep.text).replace(/\s+/g, ' ').trim().slice(0, 280),
    };
  }
  return out;
}

/** Drops text the shopper never sees. One candidate per (pattern, element); when one element contains another for the
 *  same pattern, the inner, more specific one is kept; one element keeps one pattern.
 *  Ids become c1…cN. */
export function prepareCandidates(raw: Candidate[]): Candidate[] {
  const kept: Candidate[] = [];
  for (const cand of raw) {
    if (cand.el.closest(UNSEEN)) continue;
    const clash = kept.findIndex(
      (k) => k.pattern === cand.pattern && (k.el.contains(cand.el) || cand.el.contains(k.el)),
    );
    if (clash === -1) {
      kept.push(cand);
      continue;
    }
    const existing = kept[clash];
    if (!existing) continue;
    // Keep the inner element: it is the one to outline on the page.
    kept[clash] =
      existing.el.contains(cand.el) && existing.el !== cand.el
        ? mergeInto(cand, existing)
        : mergeInto(existing, cand);
  }
  // One diagnosis per element: a guilt-trip "No thanks" is not also "hard to cancel".
  // Prefer a proof, then the stronger heuristic, then the earlier detector.
  const best = new Map<Element, Candidate>();
  for (const c of kept) {
    const rival = best.get(c.el);
    if (
      !rival ||
      (c.proof && !rival.proof) ||
      (c.proof === rival.proof && c.heuristicScore > rival.heuristicScore)
    ) {
      best.set(c.el, c);
    }
  }
  return joinCountdownWidgets(kept.filter((c) => best.get(c.el) === c)).map((c, i) => ({
    ...c,
    id: `c${String(i + 1)}`,
  }));
}
