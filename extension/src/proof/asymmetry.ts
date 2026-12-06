// Tripwire – visual asymmetry proof
// Compares font size, contrast ratio, and hit area of cancel vs accept buttons.
// If decline option has < 50% of the accept option's area AND < 3:1 contrast,
// it is proof of obstruction.
import type { Candidate } from '../types.js';
import { isShown } from '../visibility.js';

/** WCAG relative luminance of a CSS colour string */
function relativeLuminance(color: string): number {
  // Parse rgb(r, g, b) or rgba(r, g, b, a)
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(color);
  if (!m) return 0.5; // unknown — assume mid
  const toLinear = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(Number(m[1]));
  const g = toLinear(Number(m[2]));
  const b = toLinear(Number(m[3]));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** [Ember] The first non-transparent background up the tree; a transparent parent
 *  reads as rgba(0,0,0,0), which the luminance maths would otherwise treat as black. */
export function effectiveBackground(el: Element): string {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const bg = window.getComputedStyle(node).backgroundColor;
    const alpha = /rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(bg);
    if (bg && bg !== 'transparent' && !(alpha && Number(alpha[1]) === 0)) return bg;
  }
  return 'rgb(255, 255, 255)';
}

const ACCEPT_RE =
  /\b(subscribe|confirm|keep|save|continue|proceed|accept|yes|join|start|activate|enable)\b/i;
const CONTROLS = 'button, a[href], [role=button], input[type=submit], input[type=button]';

function nearestAccept(decline: Element): Element | null {
  let scope = decline.parentElement;
  for (let level = 0; scope && level < 4; level++, scope = scope.parentElement) {
    const found = Array.from(scope.querySelectorAll(CONTROLS)).find(
      (s) =>
        s !== decline &&
        !s.contains(decline) &&
        !decline.contains(s) &&
        ACCEPT_RE.test(s.textContent) &&
        isShown(s),
    );
    if (found) return found;
  }
  return null;
}

function hitArea(el: Element): number {
  const rect = el.getBoundingClientRect();
  return rect.width * rect.height;
}

export function applyAsymmetryProof(candidates: Candidate[]): Candidate[] {
  return candidates.flatMap((c) => {
    const measured = measure(c);
    return measured ? [measured] : [];
  });
}

/** [Ember] Returns null for a decline that is measurably as prominent as its accept
 *  (an honest "No thanks"): it is not obstruction, so it never reaches Granite. */
function measure(c: Candidate): Candidate | null {
  if (c.pattern !== 'obstruction') return c;
  // [Ember, 1 Dec 2026] A pop-up with no way out (tricks.ts) has no Cancel to compare:
  // its proof is its own measurement.
  if (c.evidence.includes('no-close-control')) return c;

  // [Ember, 30 Nov 2026] The claim is "cancel is visually weaker than accept", so it
  // needs both on screen, measured. The nearest visible accept control within a few
  // levels is the one the shopper compares it with. With nothing to measure against,
  // the claim cannot be made, and Granite was only guessing from the word "Cancel".
  const declineEl = c.el;
  const acceptEl = nearestAccept(declineEl);
  if (!acceptEl) return null;

  const declineArea = hitArea(declineEl);
  const acceptArea = hitArea(acceptEl);
  if (acceptArea === 0 || declineArea === 0) return null; // not rendered

  const areaRatio = declineArea / acceptArea;

  // Get computed colours for contrast check
  let contrast = 10; // assume fine if we can't compute
  try {
    const declineStyle = window.getComputedStyle(declineEl);
    contrast = contrastRatio(declineStyle.color, effectiveBackground(declineEl));
  } catch {
    // getComputedStyle unavailable in test env
  }

  // Proof: decline area < 50% of accept AND contrast < 3:1
  if (areaRatio < 0.5 && contrast < 3) {
    return {
      ...c,
      proof: true,
      heuristicScore: Math.max(c.heuristicScore, 0.9),
      evidence: [
        ...c.evidence,
        `PROOF: area-ratio=${areaRatio.toFixed(2)} (< 0.50)`,
        `PROOF: contrast=${contrast.toFixed(1)}:1 (< 3:1)`,
      ],
    };
  }

  // Measured, readable (WCAG 3:1 for UI components) and not tiny: an honest decline.
  if (areaRatio >= 0.3 && contrast >= 3) return null;

  return {
    ...c,
    evidence: [
      ...c.evidence,
      `area-ratio=${areaRatio.toFixed(2)}`,
      `contrast=${contrast.toFixed(1)}:1`,
    ],
  };
}
