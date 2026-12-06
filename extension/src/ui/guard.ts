// Tripwire – ui/guard.ts
// [Ember, 1 Dec 2026] "Before you pay" (Sir's order: pause on card-field focus). When
// the shopper first puts the cursor in a card box, on a page where Tripwire found
// something worth knowing, a small card appears beside the box with the reasons in a
// line each. It never blocks typing and never moves focus: the cursor stays in the box,
// and "Got it" or Escape puts the card away for this page. A clean page shows nothing.
//
// Card boxes inside a payment company's own frame (Stripe, PayPal) cannot be watched
// from the page, so focus moving into such a frame counts too. Tripwire never reads
// what is typed: only which box has the cursor.
import TOKENS from './tokens.css';
import { keepAttached } from './keepAlive.js';
import { cardFields, processorsIn } from '../detect/payment.js';

const TAG = 'tripwire-guard';
const GAP = 8;
const EDGE = 16;

export interface GuardVerdict {
  /** One line per reason, most serious first; an empty list shows nothing. */
  reasons: string[];
  /** "warning" when the site check raised a warning or the score is Manipulative. */
  level: 'warning' | 'caution';
}

interface GuardOptions {
  verdict(): GuardVerdict;
  details(): void;
}

const CSS = `
:host { all: initial; }
/* [Ember, 1 Dec 2026] The panel's thick dark glass (what the panel wears over a bright
   site), not the thinner shared token: over a white checkout the thin glass went
   mid-grey and its reasons lost their contrast. The card always sits on page content. */
:host {
  --tw-surface: rgba(14, 14, 18, 0.94);
  --tw-surface-solid: #121216;
}
.card {
  color-scheme: dark;
  position: fixed; top: 0; left: 0; box-sizing: border-box;
  width: 320px; max-width: calc(100vw - ${String(EDGE * 2)}px);
  padding: 14px 14px 12px; border-radius: 16px;
  color: var(--tw-label); font: 13px/1.35 var(--tw-font);
  -webkit-font-smoothing: antialiased;
  background: var(--tw-surface);
  -webkit-backdrop-filter: blur(30px) saturate(180%); backdrop-filter: blur(30px) saturate(180%);
  box-shadow: var(--tw-shadow-rim), inset 0 1px 0 var(--tw-rim), var(--tw-shadow-panel);
  pointer-events: auto;
  transition: opacity 200ms var(--tw-ease-out), transform 200ms var(--tw-ease-out);
}
.card.enter { opacity: 0; transform: var(--from) scale(0.96); }
.card.off { visibility: hidden; }
.head { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; }
.head svg { flex: none; width: 18px; height: 18px; color: var(--tw-amber); }
.card[data-level="warning"] .head svg { color: var(--tw-red); }
ul { margin: 8px 0 0; padding: 0; list-style: none; }
li { position: relative; padding-left: 14px; color: var(--tw-label-2); }
li + li { margin-top: 4px; }
li::before {
  content: ''; position: absolute; left: 2px; top: 0.55em; width: 5px; height: 5px;
  border-radius: 50%; background: currentColor; opacity: 0.7;
}
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
button {
  position: relative; height: 32px; padding: 0 14px; border: 0; border-radius: 16px;
  font: 500 13px var(--tw-font); cursor: pointer;
  transition: transform 160ms var(--tw-ease-out), opacity 180ms var(--tw-ease-out);
}
button::after { content: ''; position: absolute; inset: -6px -2px; }
button:active { transform: scale(0.97); transition-duration: 0ms; }
button:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 2px; }
.ok { background: var(--tw-accent-tint); color: var(--tw-accent); }
.more { background: transparent; color: var(--tw-label-2); }
@media (prefers-reduced-motion: reduce) {
  .card { transition: opacity 200ms linear; }
  .card.enter { transform: none; }
}
@media (prefers-reduced-transparency: reduce) {
  .card { -webkit-backdrop-filter: none; backdrop-filter: none; background: var(--tw-surface-solid); }
}
`;

const SHIELD = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.75 13 3.5v3.75c0 3-2.1 5.3-5 6.5-2.9-1.2-5-3.5-5-6.5V3.5L8 1.75Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 5v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="10.5" r=".85" fill="currentColor"/></svg>`;

let opts: GuardOptions | null = null;
let host: HTMLElement | null = null;
let card: HTMLElement | null = null;
let anchor: Element | null = null;
let raf: number | null = null;
let stopKeep: (() => void) | null = null;
/** Put away for this page: it does not come back until the next check. */
let done = false;

const CARD_WORDS = /\b(card|cc|cvv|cvc|csc|expir|security code)/i;

/** A box for card details: by its autocomplete, or by what it is called. */
function isCardBox(el: Element): boolean {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return false;
  const ac = (el.getAttribute('autocomplete') ?? '').toLowerCase();
  if (ac.startsWith('cc-')) return true;
  return cardFields(el.ownerDocument).includes(el);
}

/** A payment company's frame, or a frame named for card details. */
function isCardFrame(el: Element | null): el is HTMLIFrameElement {
  if (!(el instanceof HTMLIFrameElement)) return false;
  if (processorsIn([el.src]).length > 0) return true;
  return CARD_WORDS.test(`${el.name} ${el.title} ${el.id}`);
}

function onFocusIn(e: FocusEvent): void {
  const t = e.target;
  if (t instanceof Element && isCardBox(t)) show(t);
}

/** Focus leaving the page for a frame: a payment frame took the cursor. */
function onWindowBlur(): void {
  window.setTimeout(() => {
    const active = document.activeElement;
    if (isCardFrame(active)) show(active);
  }, 0);
}

/** Escape presses the reminder took, so the panel does not close on the same press. */
const tookKeys = new WeakSet<Event>();

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape' && card) {
    tookKeys.add(e);
    dismiss();
  }
}

/** [Ember, 1 Dec 2026] True when this Escape belongs to the reminder: it is showing, or
 *  it has just been put away by this very press (listeners run in either order). */
export function guardTookKey(e: Event): boolean {
  return card !== null || tookKeys.has(e);
}

function place(): void {
  if (!card || !anchor) return;
  const r = anchor.getBoundingClientRect();
  const gone = !anchor.isConnected || r.bottom < 0 || r.top > window.innerHeight || r.width === 0;
  card.classList.toggle('off', gone);
  if (gone) return;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const above = r.top - GAP - h >= EDGE;
  const top = above ? r.top - GAP - h : Math.min(r.bottom + GAP, window.innerHeight - h - EDGE);
  const left = Math.max(EDGE, Math.min(r.left, window.innerWidth - w - EDGE));
  card.style.setProperty('--from', above ? 'translateY(6px)' : 'translateY(-6px)');
  card.style.translate = `${left.toFixed(1)}px ${Math.max(EDGE, top).toFixed(1)}px`;
}

function schedule(): void {
  if (raf !== null) return;
  raf = requestAnimationFrame(() => {
    raf = null;
    place();
  });
}

function show(target: Element): void {
  if (done || card || !opts) return;
  const verdict = opts.verdict();
  if (verdict.reasons.length === 0) return;
  anchor = target;
  host = document.createElement(TAG);
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  // The instrument's dark glass, as the panel wears it.
  style.textContent = (TOKENS + CSS).replaceAll(
    '@media (prefers-color-scheme: dark)',
    '@media all',
  );
  card = document.createElement('div');
  card.className = 'card enter';
  card.dataset.level = verdict.level;
  card.setAttribute('role', 'alert');
  card.innerHTML =
    `<div class="head">${SHIELD}<span>Before you enter card details</span></div><ul></ul>` +
    '<div class="actions"><button type="button" class="more">Show details</button><button type="button" class="ok">Got it</button></div>';
  const list = card.querySelector('ul');
  for (const reason of verdict.reasons.slice(0, 3)) {
    const li = document.createElement('li');
    li.textContent = reason;
    list?.appendChild(li);
  }
  // Pressing a button must not take the cursor out of the card box.
  card.addEventListener('mousedown', (e) => {
    e.preventDefault();
  });
  card.querySelector('.ok')?.addEventListener('click', dismiss);
  card.querySelector('.more')?.addEventListener('click', () => {
    const o = opts;
    dismiss();
    o?.details();
  });
  shadow.append(style, card);
  document.documentElement.appendChild(host);
  stopKeep = keepAttached(host);
  place();
  card.getBoundingClientRect(); // commit the start state
  card.classList.remove('enter');
  window.addEventListener('scroll', schedule, { passive: true, capture: true });
  window.addEventListener('resize', schedule, { passive: true });
  document.addEventListener('keydown', onKey, true);
}

function hide(): void {
  stopKeep?.();
  stopKeep = null;
  window.removeEventListener('scroll', schedule, { capture: true });
  window.removeEventListener('resize', schedule);
  document.removeEventListener('keydown', onKey, true);
  if (raf !== null) cancelAnimationFrame(raf);
  raf = null;
  host?.remove();
  host = null;
  card = null;
  anchor = null;
}

/** "Got it": put away until the next check. */
function dismiss(): void {
  done = true;
  hide();
}

/** Starts watching card boxes; the verdict is read when a box first takes the cursor,
 *  so it is always the latest. Calling it again re-arms a dismissed reminder. */
export function armGuard(options: GuardOptions): void {
  disarmGuard();
  opts = options;
  done = false;
  document.addEventListener('focusin', onFocusIn, true);
  window.addEventListener('blur', onWindowBlur);
  // The cursor may already be in a card box (an automatic check after it was placed).
  const active = document.activeElement;
  if (active && (isCardBox(active) || isCardFrame(active))) show(active);
}

export function disarmGuard(): void {
  document.removeEventListener('focusin', onFocusIn, true);
  window.removeEventListener('blur', onWindowBlur);
  hide();
  opts = null;
}

export function isGuardShown(): boolean {
  return card !== null;
}
