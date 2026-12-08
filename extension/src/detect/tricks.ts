// Tripwire – detect/tricks.ts
// [Ember, 1 Dec 2026] Five more pressure tricks (Sir's order, 1 Dec 2026). The brief
// left trick questions, disguised ads and nagging pop-ups out of v1; Sir has now asked
// for them. Each is found on this device, and each proof states only what was measured.
//   - trick_wording: a choice worded with double negatives, or boxes that mean "yes"
//     when ticked beside others that mean "no";
//   - forced_continuity: a neutral button ("Continue") whose small print starts a paid
//     subscription;
//   - disguised_ads: a "Sponsored" label so small or faint it is easy to miss;
//   - obstruction (no way out): a pop-up covering the page with no way to close it;
//   - sneaking (added for you): an add-on such as shipping protection sitting in the
//     cart as a line of its own.
import type { Candidate } from '../types.js';
import { contrastRatio, effectiveBackground } from '../proof/asymmetry.js';
import { pageKind } from '../proof/priceJourney.js';
import { getContext, getDoc, getDocRoot, trimText } from './utils.js';
import { moneyIn } from './pricing.js';
import { buttonValue } from '../visibility.js';

let counter = 0;
const nextId = (): string => `k${String(++counter)}`;

// ── Confusing wording ────────────────────────────────────────────────────────

const NEGATION =
  /\b(not|no|don'?t|do not|never|won'?t|without|unless|uncheck\w*|untick\w*|unsubscrib\w*|opt[- ]?out|decline|stop|exclude)\b/gi;
const TICK_FOR_NO =
  /\b(tick|check|select|mark)\b[^.]{0,40}\b(if you (do not|don'?t|would not|wouldn'?t) (want|wish|like)|to (opt[- ]?out|not receive|stop receiving|unsubscribe|decline))\b/i;
const TICK_FOR_YES =
  /\b(tick|check|select|mark)\b[^.]{0,40}\b(if you (want|wish|would like)|to (receive|subscribe|sign up|opt[- ]?in|get))\b|\b(yes,? (please|i want|i'?d like|send)|i (want|would like|agree) to receive|keep me (updated|posted|informed)|sign me up)\b/i;

function labelOf(input: Element): { text: string; el: Element } {
  const doc = input.ownerDocument;
  if (input.id) {
    const l = doc.querySelector(`label[for="${CSS.escape(input.id)}"]`);
    if (l) return { text: l.textContent.replace(/\s+/g, ' ').trim(), el: l };
  }
  const wrap = input.closest('label');
  if (wrap) return { text: wrap.textContent.replace(/\s+/g, ' ').trim(), el: wrap };
  const by = input.getAttribute('aria-labelledby');
  const named = by ? doc.getElementById(by.split(/\s+/)[0] ?? '') : null;
  if (named) return { text: named.textContent.replace(/\s+/g, ' ').trim(), el: named };
  const next = input.nextElementSibling;
  const text = (input.getAttribute('aria-label') ?? next?.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return { text, el: input.parentElement ?? input };
}

/** Counts the negatives in a choice: "Uncheck this box if you do not want…" has two. */
export function negatives(text: string): number {
  return (text.match(NEGATION) ?? []).length;
}

export function detectTrickWording(root: Document | Element): Candidate[] {
  const scope = getDocRoot(root);
  const boxes = Array.from(
    scope.querySelectorAll('input[type=checkbox], [role=checkbox], [role=switch]'),
  );
  const labelled = boxes
    .map((b) => ({ box: b, ...labelOf(b) }))
    .filter((b) => b.text.length >= 8 && b.text.length <= 300);
  const meansNo = labelled.filter((b) => TICK_FOR_NO.test(b.text));
  const meansYes = labelled.filter((b) => TICK_FOR_YES.test(b.text) && !TICK_FOR_NO.test(b.text));
  const out: Candidate[] = [];
  for (const b of labelled) {
    const count = negatives(b.text);
    const words = b.text.split(/\s+/).length;
    const evidence: string[] = [];
    let proof = false;
    if (count >= 2 && words <= 45) {
      evidence.push(
        `PROOF: double-negative — ${String(count)} negatives in one ${String(words)}-word choice`,
      );
      proof = true;
    }
    if (meansNo.includes(b) && meansYes.length > 0) {
      evidence.push(
        'PROOF: mixed-polarity — this box means no when ticked; another on the page means yes',
      );
      proof = true;
    } else if (meansNo.includes(b)) {
      evidence.push('tick-to-opt-out');
    }
    if (evidence.length === 0) continue;
    out.push({
      id: nextId(),
      pattern: 'trick_wording',
      text: b.text.slice(0, 280),
      context: getContext(b.el),
      evidence,
      proof,
      heuristicScore: proof ? 0.85 : 0.55,
      el: b.el,
    });
  }
  return out;
}

// ── A neutral button that starts a subscription ──────────────────────────────

const NEUTRAL_BUTTON =
  /^(continue|next|proceed|get started|start( now)?|go|claim( (it|now|offer|deal|reward|gift|discount|my \w+))?|complete( (order|purchase|checkout))?|place order|try (it )?(now|free|for free)|start (my |your )?(free )?trial|confirm|submit|finish|unlock( now)?|get (it|access|my \w+)( now)?|yes,? [\w' ]{1,24})$/i;
const SAYS_PAYING =
  /\b(subscri\w*|pay\w*|buy|purchase|charged?|membership|per month|\/mo|monthly|annually|renew\w*|\$|£|€)/i;
const RECURRING =
  /\b(auto(matically)?[- ]?renew\w*|recurring (charge|payment|billing)|billed (monthly|annually|yearly|weekly|every)|will (then )?be (charged|billed)|then (just |only )?(\$|£|€)\s?[\d.,]+ ?(\/|per|a|every|each) ?(month|mo|year|yr|week|wk)|(\$|£|€)\s?[\d.,]+ ?(\/|per|a|every|each) ?(month|mo|year|yr|week|wk)\b[^.]{0,60}\buntil (you )?cancel|membership (fee|renews|will renew)|subscription (will|renews|starts|begins|continues))/i;

function px(value: string): number {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : NaN;
}

/** The small-print sentence holding the recurring charge, and its element. */
function finePrint(scope: Element, button: Element): { text: string; el: Element } | null {
  const walker = scope.ownerDocument.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    // Whitespace between tags belongs to the whole container, not to any sentence.
    if (!el || !n.textContent?.trim() || button.contains(el) || el.closest('script, style, button'))
      continue;
    const block = el.closest('p, small, li, label, span, div') ?? el;
    const text = block.textContent.replace(/\s+/g, ' ').trim();
    if (text.length > 600) continue;
    const m = RECURRING.exec(text);
    if (!m) continue;
    const at = Math.max(0, m.index - 60);
    return { text: text.slice(at, at + 160).trim(), el: block };
  }
  return null;
}

export function detectForcedContinuity(root: Document | Element): Candidate[] {
  const scope = getDocRoot(root);
  const out: Candidate[] = [];
  const seen = new Set<Element>();
  for (const btn of Array.from(
    scope.querySelectorAll(
      'button, input[type=submit], [role=button], a[class*="btn" i], a[class*="button" i]',
    ),
  )) {
    const label = (buttonValue(btn) || btn.textContent).replace(/\s+/g, ' ').trim();
    if (!label || label.length > 40 || !NEUTRAL_BUTTON.test(label) || SAYS_PAYING.test(label))
      continue;
    // The form or block the button belongs to, small enough to be one offer.
    let box: Element | null = btn.closest('form') ?? btn.parentElement;
    for (let i = 0; box && i < 3 && box.textContent.length < 120; i++) box = box.parentElement;
    if (!box || seen.has(box) || box.textContent.length > 2500) continue;
    const fine = finePrint(box, btn);
    if (!fine) continue;
    seen.add(box);
    const evidence = [`button-says="${label}"`, `fine-print="${fine.text}"`];
    let proof = false;
    const view = getDoc(root).defaultView;
    if (view) {
      const small = px(view.getComputedStyle(fine.el).fontSize);
      const big = px(view.getComputedStyle(btn).fontSize);
      if (small > 0 && big > 0 && small <= 12 && small <= big * 0.8) {
        evidence.push(
          `PROOF: charge-in-small-print — ${String(Math.round(small))}px against the button's ${String(Math.round(big))}px`,
        );
        proof = true;
      }
    }
    out.push({
      id: nextId(),
      pattern: 'forced_continuity',
      text: label,
      context: fine.text.slice(0, 400),
      evidence,
      proof,
      heuristicScore: proof ? 0.85 : 0.65,
      el: btn,
    });
  }
  return out;
}

// ── Ads dressed as listings ──────────────────────────────────────────────────

const AD_LABEL =
  /^(sponsored|ad|ads|advert|advertisement|promoted|paid (placement|partnership|promotion))\s*[·•]?$/i;

export function detectDisguisedAds(root: Document | Element): Candidate[] {
  const scope = getDocRoot(root);
  const view = getDoc(root).defaultView;
  if (!view) return [];
  const out: Candidate[] = [];
  for (const el of Array.from(scope.querySelectorAll('*'))) {
    if (el.children.length > 0) continue;
    const own = el.textContent.replace(/\s+/g, ' ').trim();
    if (!AD_LABEL.test(own)) continue;
    const cs = view.getComputedStyle(el);
    const size = px(cs.fontSize);
    const contrast = contrastRatio(cs.color, effectiveBackground(el));
    const opacity = parseFloat(cs.opacity);
    const faint = Number.isFinite(opacity) ? contrast * opacity : contrast;
    // [Ember, 6 Dec 2026] Field test: the BBC's "Advertisement" label, 10px at 7.6:1, was
    // called a hidden ad. Ten pixels in strong contrast is the trade's ordinary label;
    // small now means under 10px.
    if (!(size > 0) || (size >= 10 && faint >= 3)) continue;
    const card =
      el.closest(
        'li, article, [class*="card" i], [class*="product" i], [class*="item" i], [class*="result" i]',
      ) ??
      el.parentElement ??
      el;
    out.push({
      id: nextId(),
      pattern: 'disguised_ads',
      text: trimText(card),
      context: getContext(card),
      evidence: [
        `PROOF: ad-label-faint — "${own}" in ${String(Math.round(size))}px at ${faint.toFixed(1)}:1 contrast`,
      ],
      proof: true,
      heuristicScore: 0.8,
      el: card,
    });
  }
  return out;
}

// ── A pop-up with no way out ─────────────────────────────────────────────────

// [Ember, 6 Dec 2026] Field test: Amazon's "Choose your Amazon website" was called a
// pop-up with no way out; its way out is "Stay on Amazon.com". Staying is a way out.
// Aldi's "How would you like to shop?" has one button, Confirm, which keeps the store
// already chosen and closes the box: pressing it is the way out.
export const WAY_OUT =
  /\b(close|dismiss|no,? thanks?|not now|maybe later|later|skip|cancel|continue (without|to (the )?(site|shop|store|browsing))|back|exit|reject|decline|no|stay( on| here| in)?|keep (shopping|browsing)|confirm|ok(ay)?|got it)\b|^[×✕✖xX]$/i;

export function detectNagWall(root: Document | Element): Candidate[] {
  const doc = getDoc(root);
  const view = doc.defaultView;
  if (!view) return [];
  const vw = view.innerWidth;
  const vh = view.innerHeight;
  if (vw * vh === 0) return [];
  // What sits on top at the middle of the screen, and the fixed layer holding it: far
  // cheaper than styling every block on the page.
  if (typeof doc.elementsFromPoint !== 'function') return [];
  const layers = new Set<Element>();
  for (const hit of doc.elementsFromPoint(vw / 2, vh / 2)) {
    for (let n: Element | null = hit; n && n !== doc.body; n = n.parentElement) {
      if (view.getComputedStyle(n).position === 'fixed') {
        layers.add(n);
        break;
      }
    }
  }
  const mine = [...layers].filter(
    (el) =>
      doc.body.contains(el) &&
      !el.tagName.startsWith('TRIPWIRE-') &&
      // A cookie banner is the consent check's business.
      !el.closest(
        '[class*="cookie" i], [id*="cookie" i], [class*="consent" i], [id*="consent" i]',
      ) &&
      view.getComputedStyle(el).visibility !== 'hidden' &&
      parseFloat(view.getComputedStyle(el).opacity) >= 0.5,
  );
  const share = (el: Element): number => {
    const r = el.getBoundingClientRect();
    return (
      (Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) *
        Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0))) /
      (vw * vh)
    );
  };
  // The wall covers the screen; the box on it (inside it or beside it) holds the controls.
  const covered = Math.max(0, ...mine.map(share));
  if (covered < 0.7) return [];
  const controls = mine.flatMap((el) =>
    Array.from(el.querySelectorAll('button, a[href], input, [role=button], select')),
  );
  // It is a pop-up: it holds something to act on.
  if (controls.length === 0) return [];
  const named = (c: Element): string =>
    [buttonValue(c) || c.textContent, c.getAttribute('aria-label'), c.getAttribute('title')]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  if (controls.some((c) => WAY_OUT.test(named(c)))) return [];
  // Pressing Escape or clicking outside may still work; Tripwire can't test that
  // without acting, so the proof needs the page's scrolling locked as well.
  const locked = [doc.documentElement, doc.body].some((n) => {
    const cs = view.getComputedStyle(n);
    return cs.overflow === 'hidden' || cs.overflowY === 'hidden';
  });
  const box =
    mine
      .filter((el) => el.querySelector('button, a[href], input, [role=button], select'))
      .sort((a, b) => share(a) - share(b))[0] ?? mine[0];
  if (!box) return [];
  const evidence = [`overlay-covers=${String(Math.round(covered * 100))}%`, 'no-close-control'];
  if (locked)
    evidence.push(
      'PROOF: no-way-out — covers the page, offers no close, and the page cannot scroll',
    );
  return [
    {
      id: nextId(),
      pattern: 'obstruction',
      text: trimText(box),
      context: getContext(box),
      evidence,
      proof: locked,
      heuristicScore: locked ? 0.85 : 0.6,
      el: box,
    },
  ];
}

// ── Add-ons that sit in the cart on their own ───────────────────────────────

const ADDON =
  /\b(shipping protection|package protection|route (package )?protection|order protection|delivery (guarantee|protection)|purchase protection|shipping insurance|insurance|protection plan|extended warranty|accident protection|donation|donate|round(ed)? up|carbon (offset|neutral)|green shipping|priority (processing|handling)|gift wrap(ping)?|tip)\b/i;
const REMOVE = /\b(remove|delete)\b|^[×✕✖xX]$/i;
// [Ember, 8 Dec 2026] Sir's order: the small switch in a corner of the cart, already on,
// that adds shipping protection to the bill. It is no checkbox, so nothing was "ticked".
const SWITCHED_ON =
  '[aria-pressed="true"], [aria-checked="true"], [data-state="on"], [data-state="checked"], [class~="on"], [class~="is-on"], [class~="active"], [class~="is-active"], [class~="checked"], [class~="enabled"]';
/** Print a buyer is not meant to read: under 12 px. Layout only; null where there is none. */
export function smallPrint(el: Element): string | null {
  const px = parseFloat(el.ownerDocument.defaultView?.getComputedStyle(el).fontSize ?? '');
  return px > 0 && px < 12 ? `print=${String(Math.round(px))}px` : null;
}

export function detectCartAddons(root: Document | Element): Candidate[] {
  const doc = getDoc(root);
  const kind = pageKind(doc.location.href, doc.title);
  if (kind !== 'cart' && kind !== 'checkout') return [];
  const out: Candidate[] = [];
  const seen = new Set<Element>();
  // A cart line, or whatever small box holds a switch that is on: such a widget is
  // often a bare <div> in a corner, with no "line" or "row" in its name.
  const docRoot = getDocRoot(root);
  const lines = [
    ...docRoot.querySelectorAll('li, tr, [class*="line" i], [class*="item" i], [class*="row" i]'),
    ...Array.from(docRoot.querySelectorAll(SWITCHED_ON), (el) => el.parentElement).filter(
      (el): el is HTMLElement => el !== null,
    ),
  ];
  for (const line of lines) {
    const text = line.textContent.replace(/\s+/g, ' ').trim();
    if (text.length > 220 || text.length < 6) continue;
    const m = ADDON.exec(text);
    if (!m) continue;
    // A box to tick is the pre-ticked-box check's business.
    if (line.querySelector('input[type=checkbox], [role=checkbox], [role=switch]')) continue;
    const switchedOn = line.matches(SWITCHED_ON) || line.querySelector(SWITCHED_ON) !== null;
    const money = moneyIn(text).filter((x) => x.value > 0);
    if (money.length === 0) continue;
    const hasRemove = Array.from(line.querySelectorAll('button, a, [role=button]')).some((b) =>
      REMOVE.test(`${b.textContent} ${b.getAttribute('aria-label') ?? ''}`.trim()),
    );
    const hasQty =
      line.querySelector('input[type=number], select, [class*="qty" i], [class*="quantity" i]') !==
      null;
    if (!hasRemove && !hasQty && !switchedOn) continue;
    if ([...seen].some((s) => s.contains(line) || line.contains(s))) continue;
    seen.add(line);
    const first = money[0];
    out.push({
      id: nextId(),
      pattern: 'sneaking',
      text: text.slice(0, 280),
      context: getContext(line),
      evidence: [
        `cart-line-addon=${m[1]?.toLowerCase() ?? ''}`,
        `price=${first ? `${first.symbol}${first.value.toFixed(2)}` : ''}`,
        ...(first ? [`added-cost=${first.symbol}${first.value.toFixed(2)}`] : []),
        ...(switchedOn ? ['switched-on'] : []),
        ...[smallPrint(line)].filter((e): e is string => e !== null),
      ],
      proof: false,
      heuristicScore: 0.65,
      el: line,
    });
  }
  return out;
}
