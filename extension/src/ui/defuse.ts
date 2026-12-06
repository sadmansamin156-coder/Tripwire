// Tripwire – defuse.ts
// [Ember, 1 Dec 2026] Defuse (Sir's order: something more unusual). One press lays a
// calm cover over each pressure trick Tripwire found: a fake countdown, a stock or
// "people viewing" claim, a guilt-trip button. Each cover says what it hides in plain
// words, and a guilt-trip decline reads simply "No thanks".
//
// The page itself is never touched: the covers live in their own closed shadow overlay,
// fixed to the viewport and repositioned on scroll and resize, and they let every click
// through (pointer-events: none), so the button under "No thanks" still works. Each
// cover takes the colours and type of what it covers, so it reads as part of the page.
// Covers are revealed with a mask (motion rule 5); Reduce Motion gets a fade.

import { keepAttached } from './keepAlive.js';

const TAG = 'tripwire-defuse';
const GAP = 2;

export interface DefuseItem {
  id: string;
  el: Element;
  /** What the cover says. */
  label: string;
}

interface Cover {
  item: DefuseItem;
  box: HTMLElement;
}

const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; overflow: hidden; contain: strict; }
.cover {
  position: absolute; top: 0; left: 0; box-sizing: border-box;
  display: flex; align-items: center; justify-content: center; gap: 6px;
  padding: 0 8px; overflow: hidden; text-align: center;
  font-weight: 500; line-height: 1.2; letter-spacing: 0;
  border: 1px dashed currentColor; will-change: transform;
  clip-path: inset(0 0 0 0);
  transition: clip-path 420ms cubic-bezier(0.32, 0.72, 0, 1), opacity 160ms ease-out;
}
.cover.enter { clip-path: inset(0 100% 0 0); }
.cover.leave { opacity: 0; }
.cover.off { visibility: hidden; }
.cover > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: 0.78; }
.cover svg { flex: none; width: 12px; height: 12px; opacity: 0.7; }
@media (prefers-reduced-motion: reduce) {
  .cover { transition: opacity 200ms linear; }
  .cover.enter { clip-path: inset(0 0 0 0); opacity: 0; }
}
`;

const SHIELD = `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M6 1.25 10 2.75v3c0 2.4-1.7 4.2-4 5-2.3-.8-4-2.6-4-5v-3z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;

let host: HTMLElement | null = null;
let layer: HTMLElement | null = null;
let raf: number | null = null;
let stopKeep: (() => void) | null = null;
const covers = new Map<string, Cover>();

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The colour behind an element: its own, else the nearest ancestor's that is opaque. */
function backdrop(el: Element): string {
  for (let n: Element | null = el; n; n = n.parentElement) {
    const bg = getComputedStyle(n).backgroundColor;
    const m = /rgba?\(([^)]+)\)/.exec(bg);
    const alpha = m ? Number((m[1] ?? '').split(',')[3] ?? '1') : 1;
    if (bg !== 'transparent' && alpha > 0.5) return bg;
  }
  return getComputedStyle(document.body).backgroundColor || '#ffffff';
}

function place(c: Cover): void {
  const r = c.item.el.getBoundingClientRect();
  const off =
    !c.item.el.isConnected ||
    (r.width === 0 && r.height === 0) ||
    r.bottom < 0 ||
    r.top > window.innerHeight;
  c.box.classList.toggle('off', off);
  if (off) return;
  c.box.style.width = `${(r.width + GAP * 2).toFixed(1)}px`;
  c.box.style.height = `${(r.height + GAP * 2).toFixed(1)}px`;
  c.box.style.transform = `translate(${(r.left - GAP).toFixed(1)}px, ${(r.top - GAP).toFixed(1)}px)`;
}

function placeAll(): void {
  for (const c of covers.values()) place(c);
}

function schedule(): void {
  if (raf !== null) return;
  raf = requestAnimationFrame(() => {
    raf = null;
    placeAll();
  });
}

function ensureLayer(): HTMLElement {
  if (layer && host?.isConnected) return layer;
  stopKeep?.();
  host = document.createElement(TAG);
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483645;';
  document.documentElement.appendChild(host);
  stopKeep = keepAttached(host); // [Ember, 1 Dec 2026] a page can't strip the covers
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  layer = document.createElement('div');
  layer.className = 'layer';
  shadow.append(style, layer);
  window.addEventListener('scroll', schedule, { passive: true, capture: true });
  window.addEventListener('resize', schedule, { passive: true });
  return layer;
}

/** Covers these elements (and uncovers any no longer listed). */
export function defuse(items: DefuseItem[]): void {
  const root = ensureLayer();
  const wanted = new Set(items.map((i) => i.id));
  for (const [id, c] of covers) {
    if (wanted.has(id)) continue;
    c.box.remove();
    covers.delete(id);
  }
  const animate = !reducedMotion();
  items.forEach((item, i) => {
    if (covers.has(item.id)) return;
    const box = document.createElement('div');
    box.className = 'cover';
    const cs = getComputedStyle(item.el);
    box.style.background = backdrop(item.el);
    box.style.color = cs.color;
    box.style.fontFamily = cs.fontFamily;
    box.style.fontSize = `${String(Math.min(parseFloat(cs.fontSize) || 14, 15))}px`;
    box.style.borderRadius = `${String((parseFloat(cs.borderTopLeftRadius) || 0) + GAP)}px`;
    box.innerHTML = `${SHIELD}<span></span>`;
    const text = box.querySelector('span');
    if (text) text.textContent = item.label;
    box.title = `Tripwire: ${item.label}`;
    const c: Cover = { item, box };
    covers.set(item.id, c);
    place(c);
    if (animate) {
      box.classList.add('enter');
      box.style.transitionDelay = `${String(i * 60)}ms`;
    }
    root.appendChild(box);
    if (animate) {
      box.getBoundingClientRect(); // commit the start state
      box.classList.remove('enter');
    }
  });
}

export function isDefused(): boolean {
  return covers.size > 0;
}

/** Takes every cover away and leaves nothing behind. */
export function undefuse(): void {
  stopKeep?.();
  stopKeep = null;
  covers.clear();
  window.removeEventListener('scroll', schedule, { capture: true });
  window.removeEventListener('resize', schedule);
  if (raf !== null) cancelAnimationFrame(raf);
  raf = null;
  host?.remove();
  host = null;
  layer = null;
}
