// Tripwire – highlights.ts
// Outline highlights on the page and numbered markers in a closed Shadow DOM overlay.
// Bob, Phase 1: the attribute + one stylesheet approach, findHighlightTarget, clean
// removal. Ember, 30 Nov 2026: markers positioned in viewport space with transform
// only (they drifted on scroll before), staggered pop-in, hide off-screen, pulse and
// lift for row interaction, marker hover → row (brief §6.5, §7.5).
import { keepAttached } from './keepAlive.js';
import type { Finding } from '../types.js';

const ATTR = 'data-tripwire';
const HOT_ATTR = 'data-tripwire-hot';
const HOST_ID = 'tripwire-marker-host';
const STYLE_ID = 'tripwire-highlight-style';
const STAGE_ATTR = 'data-tripwire-stage'; // [Ember] on <html> while one finding is in focus

// Outline and box-shadow: no layout shift, and they scroll with the page natively.
const HIGHLIGHT_CSS = `
[${ATTR}] {
  outline: 2px solid #FF3B30 !important;
  outline-offset: 3px !important;
  box-shadow: 0 0 0 6px rgba(255,59,48,0.14) !important;
}
[${ATTR}][${HOT_ATTR}] {
  box-shadow: 0 0 0 7px rgba(255,59,48,0.26) !important;
}
/* [Ember] Stage the focus (motion rule 6): the other findings step back. */
html[${STAGE_ATTR}] [${ATTR}]:not([${HOT_ATTR}]) {
  outline-color: rgba(255,59,48,0.35) !important;
  box-shadow: none !important;
}
`;

const MARKER_CSS = `
/* [Ember, 8 Dec 2026] Gemini's Instrument brief: a thin dark-glass pill with bone
   numerals (01, 02), as in the panel. The outline round the element keeps the red. */
.marker {
  position: absolute; top: 0; left: 0;
  width: 28px; height: 20px; border-radius: 10px;
  background: rgba(14,15,18,0.9); color: #ece8df;
  font: 600 11px/20px ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums; text-align: center; letter-spacing: 0.02em;
  box-shadow: 0 2px 8px rgba(0,0,0,0.35), 0 0 0 1px rgba(236,232,223,0.6);
  pointer-events: auto; cursor: default;
  will-change: transform;
}
.marker > span {
  display: block; border-radius: 10px;
  transform: scale(1); opacity: 1;
}
.marker.enter > span { transform: scale(0.6); opacity: 0; }
.marker.live > span {
  transition: transform var(--pop-dur, 560ms) var(--pop, ease-out), opacity 160ms ease-out;
}
.marker { transition: opacity 180ms cubic-bezier(0.32, 0.72, 0, 1); }
.stage .marker:not(.hot) { opacity: 0.4; }
.marker.off { visibility: hidden; }
.pulse {
  position: absolute; top: 0; left: 0;
  border-radius: 8px; border: 2px solid #FF3B30;
  pointer-events: none; opacity: 0;
  transform-origin: center;
}
.pulse.go { animation: pulse 700ms cubic-bezier(0.32, 0.72, 0, 1) 1; }
@keyframes pulse {
  0% { opacity: 0.9; transform: var(--at) scale(1); }
  100% { opacity: 0; transform: var(--at) scale(1.08); }
}
@media (prefers-reduced-motion: reduce) {
  .marker.live > span { transition: opacity 150ms linear; transform: none; }
  .pulse.go { animation-duration: 1ms; }
}
`;

const POP_SPRING =
  'linear(0, 0.093, 0.287, 0.501, 0.684, 0.833, 0.936, 0.998, 1.031, 1.043, 1.042, 1.036, 1.026, 1.017, 1.01, 1.005, 1.001, 0.999, 0.998, 0.998, 0.998, 0.999, 0.999, 0.999, 1)';

interface Mark {
  finding: Finding;
  target: Element;
  marker: HTMLElement;
  label: HTMLElement;
}

let host: HTMLElement | null = null;
let shadow: ShadowRoot | null = null;
let pulseEl: HTMLElement | null = null;
let stageLayer: HTMLElement | null = null; // [Ember] holds the markers, so they can be staged
let rafId: number | null = null;
const marks = new Map<string, Mark>();
const timers = new Set<number>();
let hoverCallback: ((id: string | null) => void) | null = null;

let stopKeep: (() => void) | null = null;

function ensureStylesheet(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = HIGHLIGHT_CSS;
  // A page may have no <head> (e.g. an image or a bare SVG document).
  ((document.head as HTMLHeadElement | null) ?? document.documentElement).appendChild(style);
}

function ensureHost(): HTMLElement {
  if (stageLayer && host?.isConnected) return stageLayer;
  stopKeep?.(); // an old host the page removed is replaced, not brought back as well
  host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText =
    'position:fixed;inset:0;pointer-events:none;z-index:2147483646;overflow:hidden;contain:strict;';
  document.documentElement.appendChild(host);
  stopKeep = keepAttached(host); // [Ember, 1 Dec 2026] a page can't strip the outlines
  shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = MARKER_CSS;
  shadow.appendChild(style);
  pulseEl = document.createElement('div');
  pulseEl.className = 'pulse';
  shadow.appendChild(pulseEl);
  stageLayer = document.createElement('div');
  shadow.appendChild(stageLayer);
  window.addEventListener('scroll', scheduleReposition, { passive: true, capture: true });
  window.addEventListener('resize', scheduleReposition, { passive: true });
  return stageLayer;
}

function position(mark: Mark): void {
  const rect = mark.target.getBoundingClientRect();
  const off =
    (rect.width === 0 && rect.height === 0) ||
    rect.bottom < 0 ||
    rect.top > window.innerHeight ||
    rect.right < 0 ||
    rect.left > window.innerWidth;
  mark.marker.classList.toggle('off', off);
  if (off) return;
  // Centred on the outline's top-right corner (outline-offset 3px), so it covers as
  // little of the element's own text as it can; kept inside the viewport.
  const x = Math.min(Math.max(rect.right + 3 - 14, 4), window.innerWidth - 32);
  const y = Math.min(Math.max(rect.top - 3 - 10, 4), window.innerHeight - 24);
  mark.marker.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
}

function repositionAll(): void {
  for (const mark of marks.values()) position(mark);
}

function scheduleReposition(): void {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    repositionAll();
  });
}

/** Bob's rule (§7.5): a zero-size element is highlighted through its nearest visible ancestor. */
function findHighlightTarget(el: Element): Element {
  const rect = el.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) return el;
  let parent = el.parentElement;
  while (parent) {
    const r = parent.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) return parent;
    parent = parent.parentElement;
  }
  return el;
}

function later(fn: () => void, ms: number): void {
  const id = window.setTimeout(() => {
    timers.delete(id);
    fn();
  }, ms);
  timers.add(id);
}

export interface SyncOptions {
  /** Delay before each new marker pops, by its position among the new ones. */
  stagger: number;
  animate: boolean;
}

/**
 * Makes the page show exactly these findings, numbered 1…n in the order given.
 * New findings pop in (staggered), missing ones are removed, numbers are kept in step.
 */
export function syncHighlights(findings: Finding[], opts: SyncOptions): void {
  if (findings.length === 0 && marks.size === 0) return;
  ensureStylesheet();
  const root = ensureHost();
  const wanted = new Set(findings.map((f) => f.id));

  for (const [id, mark] of marks) {
    if (wanted.has(id)) continue;
    mark.target.removeAttribute(ATTR);
    mark.target.removeAttribute(HOT_ATTR);
    mark.marker.remove();
    marks.delete(id);
  }

  let fresh = 0;
  findings.forEach((finding, i) => {
    const number = String(i + 1);
    const existing = marks.get(finding.id);
    if (existing) {
      existing.finding = finding;
      existing.label.textContent = number.padStart(2, '0');
      existing.target.setAttribute(ATTR, number);
      return;
    }
    const target = findHighlightTarget(finding.el);
    const marker = document.createElement('div');
    marker.className = 'marker';
    marker.style.setProperty('--pop', POP_SPRING);
    const label = document.createElement('span');
    label.textContent = number.padStart(2, '0');
    marker.appendChild(label);
    marker.addEventListener('pointerenter', () => hoverCallback?.(finding.id));
    marker.addEventListener('pointerleave', () => hoverCallback?.(null));
    const mark: Mark = { finding, target, marker, label };
    marks.set(finding.id, mark);
    position(mark);

    const reveal = (): void => {
      target.setAttribute(ATTR, number);
      root.appendChild(marker);
      position(mark);
      if (!opts.animate) return;
      marker.classList.add('enter');
      // Force the start state, then let the spring run.
      marker.getBoundingClientRect();
      marker.classList.add('live');
      marker.classList.remove('enter');
    };
    const delay = fresh * opts.stagger;
    fresh++;
    if (opts.animate && delay > 0) later(reveal, delay);
    else reveal();
  });
}

/** One soft pulse around a finding's element (after the row scrolls to it). */
export function pulseHighlight(id: string): void {
  const mark = marks.get(id);
  if (!mark || !pulseEl) return;
  const rect = mark.target.getBoundingClientRect();
  const pad = 5;
  // [Ember] Concentric around the element (corner rule): its own radius plus the gap,
  // less half the 2px stroke.
  const own = parseFloat(getComputedStyle(mark.target).borderTopLeftRadius) || 0;
  pulseEl.style.borderRadius = `${String(Math.max(own + pad - 1, 2))}px`;
  pulseEl.style.width = `${String(rect.width + pad * 2)}px`;
  pulseEl.style.height = `${String(rect.height + pad * 2)}px`;
  pulseEl.style.setProperty(
    '--at',
    `translate(${String(rect.left - pad)}px, ${String(rect.top - pad)}px)`,
  );
  pulseEl.classList.remove('go');
  pulseEl.getBoundingClientRect(); // restart the animation
  pulseEl.classList.add('go');
}

/** Lifts one highlight (row hover); null lifts none. */
export function liftHighlight(id: string | null): void {
  const staged = id !== null && marks.has(id);
  for (const [key, mark] of marks) {
    if (key === id) mark.target.setAttribute(HOT_ATTR, '');
    else mark.target.removeAttribute(HOT_ATTR);
    mark.marker.classList.toggle('hot', key === id);
  }
  if (staged) document.documentElement.setAttribute(STAGE_ATTR, '');
  else document.documentElement.removeAttribute(STAGE_ATTR);
  stageLayer?.classList.toggle('stage', staged);
}

/** Marker hover reports the finding id (or null on leave). */
export function onMarkerHover(cb: ((id: string | null) => void) | null): void {
  hoverCallback = cb;
}

/** Restores the page exactly: attributes, stylesheet, overlay, listeners, timers. */
export function removeHighlights(): void {
  for (const id of timers) clearTimeout(id);
  timers.clear();
  document.querySelectorAll(`[${ATTR}], [${HOT_ATTR}]`).forEach((el) => {
    el.removeAttribute(ATTR);
    el.removeAttribute(HOT_ATTR);
  });
  document.getElementById(STYLE_ID)?.remove();
  document.documentElement.removeAttribute(STAGE_ATTR);
  stopKeep?.();
  stopKeep = null;
  host?.remove();
  host = null;
  shadow = null;
  pulseEl = null;
  stageLayer = null;
  window.removeEventListener('scroll', scheduleReposition, { capture: true });
  window.removeEventListener('resize', scheduleReposition);
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  marks.clear();
  hoverCallback = null;
}
