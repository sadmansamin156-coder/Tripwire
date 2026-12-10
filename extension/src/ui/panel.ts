// Tripwire – panel.ts
// The floating findings panel (brief §7.1, §7.3, §7.4, §7.6).
// Bob, Phase 1: the first plain panel. Ember, 30 Nov 2026: rewritten as the Phase 3
// panel — closed shadow root on <tripwire-root>, one glass layer, score ring, grouped
// rows keyed by finding id (so Granite's results update rows in place), every state
// (scanning, partial, results, none, offline, error), springs, reduced motion and
// transparency, keyboard and screen-reader support.
// [Ember, 6 Dec 2026] One view switch (main, More, report) through data-view on the
// panel, so the remaster's later steps have somewhere to put things. The stat strip
// gives way to the buyer's brief (brief.ts): up to six answers above the findings.
import { keepAttached } from './keepAlive.js';
import { guardTookKey } from './guard.js';
import type { Finding, TrustBand } from '../types.js';
import { icons } from './icons.js';
import { KIND_LINE, type Tracker, type TrackerKind } from '../detect/trackers.js';
import type { RejectView } from '../detect/consentWatch.js';
import TOKENS from './tokens.css';
import { barChart, columnChart, moneyTick, secondsTick, starChart, trendChart } from './charts.js';
import type { TimerView } from '../proof/timerView.js';
import type { JourneyView } from '../proof/priceJourney.js';
import type { SiteTrend } from '../siteHistory.js';
import { formatDay } from '../proof/history.js';
import { REPORT_CSS, type StarData } from '../report.js';
import { calmSummary, type BriefRow, type Point } from '../brief.js';

/** [Ember, 6 Dec 2026] The motion tokens as the script needs them; tokens.css holds the
 *  same three lengths and the same curve. Anything timed here is one of these. */
const MS = { fast: 150, base: 260, spring: 520 } as const;
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
import { renderSettings } from './settingsView.js';
import type { BuyersView } from '../buyers.js';

const HOST_TAG = 'tripwire-root';
const STAGGER_MS = 140;
const RING_R = 50.5;
const RING_C = 2 * Math.PI * RING_R;

/** [Ember, 1 Dec 2026] The dial's scale: 40 ticks inside the arc, every tenth longer. */
const TICKS = Array.from({ length: 40 }, (_, i) => {
  const a = (i / 40) * 2 * Math.PI;
  const outer = 45.5;
  const inner = i % 10 === 0 ? 41.5 : 43.5;
  const p = (r: number): string =>
    `${(52 + r * Math.cos(a)).toFixed(2)} ${(52 + r * Math.sin(a)).toFixed(2)}`;
  return `M${p(inner)}L${p(outer)}`;
}).join('');

export const BAND_LABEL: Record<TrustBand, string> = {
  // [Ember, 6 Dec 2026] The top band with something found; see bandLabel().
  // [Ember, 8 Dec 2026] The score is the average of every area, so the band no longer
  // speaks of pressure alone.
  straightforward: 'Mostly clear',
  some_pressure: 'Some concerns',
  // [Ember, 1 Dec 2026] The band describes the page, not the company's intent.
  manipulative: 'Serious concerns',
};

/** [Ember, 6 Dec 2026] The band as the dial words it. The top band reads "No pressure
 *  tricks" only when that is true (a score of 100 and nothing found); with a finding
 *  on the page and a score of 80 to 99 it reads "Mostly clear". */
export function bandLabel(band: TrustBand, score: number, findings: number): string {
  // [Ember, 8 Dec 2026] The score is the average of every area now, so 100 says more
  // than "no pressure tricks": every area Tripwire checked is clear.
  return band === 'straightforward' && score === 100 && findings === 0
    ? 'All clear'
    : BAND_LABEL[band];
}

const CONFIDENCE_WORD: Record<Finding['band'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export interface PanelCallbacks {
  close(): void;
  rescan(): void;
  activate(id: string): void;
  hover(id: string | null): void;
  toggleLow(): void;
  /** [Ember, 1 Dec 2026] The evidence pack. */
  report(): void;
  reportCopy(): void;
  reportSave(): void;
  reportBack(): void;
  /** [Ember, 1 Dec 2026] The panel shrank to its pill (true) or opened again (false). */
  mini(on: boolean): void;
  /** [Ember, 8 Dec 2026] The buyer dragged Tripwire: where it now sits, from its corner. */
  moved(at: { x: number; y: number }): void;
  /** [Ember, 1 Dec 2026] Defuse pressed: cover the pressure tricks, or uncover them. */
  defuse(): void;
  /** [Ember, 8 Dec 2026] The buyer answered "Still there?". */
  stay(): void;
  /** [Ember, 1 Dec 2026] Stop checking this site automatically. */
  pause(): void;
}

export interface PanelView {
  /** Shown findings, in page order; row n matches on-page marker n. */
  findings: Finding[];
  trustScore: number;
  trustBand: TrustBand;
  offline: boolean;
  /** [Ember, 6 Dec 2026] Which Granite answered: the footer says where it ran. */
  backend?: 'ollama' | 'watsonx' | 'mock' | undefined;
  /** Suspects Granite is still judging; 0 once the scan is final. */
  pending: number;
  /** Granite's answer is still awaited (it also writes the proven findings' lines). */
  waiting: boolean;
  /** Low-confidence findings currently hidden, and whether they are shown. */
  hiddenLow: number;
  showingLow: boolean;
  /** How many suspects the heuristics found (for the "none" summary). */
  checked: number;
  /** False for a replay of a result already seen: it appears at once (rule 7). */
  animate: boolean;
  /** [Ember, 30 Nov 2026] Offers on the page with their real cost. Not tricks: they
   *  never change the score, so they sit in their own section below the findings. */
  deals?: DealView[];
  /** [Ember, 1 Dec 2026] Trackers the page loaded, and whether any loaded while a
   *  cookie banner still waited for an answer. */
  trackers?: Tracker[];
  beforeConsent?: boolean;
  /** [Ember, 1 Dec 2026] What loaded after the shopper pressed Reject, once they have. */
  reject?: RejectView | null;
  /** [Ember, 1 Dec 2026] The review check: measured facts, never a verdict. */
  reviews?: ReviewView[];
  reviewSource?: string | null;
  /** [Ember, 6 Dec 2026] What past buyers' reviews say, as Granite sorted them. */
  buyers?: BuyersView | null;
  /** [Ember, 6 Dec 2026] What the page states on delivery and returns, a row for each
   *  part, and the line that sets its promise beside the times buyers state. */
  delivery?: { stated: { id: string; label: string; line: string }[]; gap: string | null };
  /** Something worth reporting was found, and the scan is final. */
  canReport?: boolean;
  /** [Ember, 1 Dec 2026] Analytics: findings a proof measured, the points each
   *  finding took off the score, the cap's share, and the page's star breakdown. */
  measured?: number;
  /** [Ember, 8 Dec 2026] The findings a proof measured; the rest are a judgement. */
  measuredIds?: string[];
  /** [Ember, 8 Dec 2026] Each area's score out of 100; the Trust Score is their average.
   *  `held`: what the hold at 79 (any trick, any warning) took off that average. */
  areas?: { key: string; label: string; state?: string; score: number }[];
  held?: number;
  stars?: StarData | null;
  /** [Ember, 1 Dec 2026] The countdown check, the price journey and the site's history. */
  timers?: TimerView[];
  journey?: JourneyView | null;
  site?: SiteTrend | null;
  /** Pressure tricks Defuse can cover, and whether they are covered now. */
  defusable?: number;
  defused?: boolean;
  /** [Ember, 1 Dec 2026] The site and payment check, and where to look the site up. */
  safety?: SafetyView[];
  lookups?: LookupLink[];
  /** [Ember, 6 Dec 2026] The buyer's brief: the answers shown above the findings. */
  brief?: BriefRow[];
  /** The verdict sentence: Granite's when it has answered, else the device's own. */
  verdict?: string;
  /** [Ember, 8 Dec 2026] What to check before paying; empty when there is nothing. */
  beforeBuy?: Point[];
  /** [Ember, 8 Dec 2026] A streaming page: the list is headed "Before you watch". */
  watching?: boolean;
  /** [Ember, 8 Dec 2026] On a page of several products: the cheapest, the dearest, the
   *  best and lowest rated, and the shop's sort control, each one press away. */
  find?: Point[];
}

export interface SafetyView {
  id: string;
  level: 'warning' | 'caution' | 'info' | 'ok';
  /** Which check: the site, the payment, or the product's price history. */
  kind: 'site' | 'pay' | 'price';
  title: string;
  line: string;
  /** Places on the page the note points at (0: a fact about the site). */
  count: number;
}

export interface LookupLink {
  label: string;
  href: string;
}

export interface ReviewView {
  id: string;
  title: string;
  line: string;
  /** How many places on the page the note points at. */
  count: number;
}

export interface ReportView {
  phase: 'writing' | 'ready';
  /** The report document (escaped HTML from reportBody); null keeps the one shown. */
  html: string | null;
  byGranite: boolean;
  /** A screenshot was taken for the saved copy. */
  picture: boolean;
  /** A passing message after Copy or Save. */
  toast?: string;
  /** The toast reports a success: a check draws itself beside it. */
  toastOk?: boolean;
}

const KIND_SHORT: Record<TrackerKind, string> = {
  replay: 'Session recording',
  ads: 'Advertising',
  analytics: 'Analytics',
  tags: 'Tag manager',
};

export interface DealView {
  id: string;
  text: string;
  maths: string;
}

// ── Styles ──────────────────────────────────────────────────────────────────

const PANEL_CSS = `
:host { all: initial; }
${REPORT_CSS}
* { box-sizing: border-box; }
.panel {
  position: fixed; top: 16px; right: 16px;
  width: 360px; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px);
  display: flex; flex-direction: column;
  color: var(--tw-label);
  font-family: var(--tw-font); font-size: var(--tw-size-body); line-height: 1.35;
  -webkit-font-smoothing: antialiased;
  background: var(--tw-surface);
  -webkit-backdrop-filter: blur(30px) saturate(180%);
  backdrop-filter: blur(30px) saturate(180%);
  border-radius: var(--tw-radius-panel);
  box-shadow: var(--tw-shadow-rim), inset 0 1px 0 var(--tw-rim), var(--tw-shadow-panel);
  outline: none;
  transform-origin: top right;
  /* [Ember] At rest the clip sits 64px outside the panel (past the 40px shadow), with
     a concentric 22 + 64 = 86px corner, so it clips nothing. Entering, it starts as a
     44px rounded square in the top-right corner, under the toolbar button, and grows
     into the panel: the same element expanding, revealed by a mask (motion rules 2, 5). */
  clip-path: inset(-64px round 86px);
}
.panel.enter {
  transform: scale(0.96); opacity: 0;
  clip-path: inset(0 0 calc(100% - 44px) calc(100% - 44px) round var(--tw-radius-panel));
}
.panel.live {
  transition: transform var(--tw-dur-spring) var(--tw-spring), translate var(--tw-dur-spring) var(--tw-spring),
    clip-path var(--tw-dur-spring) var(--tw-spring), opacity var(--tw-dur-fast) var(--tw-ease-out);
}
.panel.exit {
  transform: scale(0.98); opacity: 0;
  clip-path: inset(0 0 calc(100% - 44px) calc(100% - 44px) round var(--tw-radius-panel));
  transition: transform var(--tw-dur) ease-out, clip-path var(--tw-dur) var(--tw-ease-out),
    opacity var(--tw-dur) ease-in;
}
/* Labels that change crossfade with scale and blur (motion rule 3) from their start. */
.band, .summary, .credit { transform-origin: left center; }

/* Header */
.header { display: flex; align-items: center; gap: var(--tw-s4); padding: var(--tw-s7) var(--tw-s6) var(--tw-s3) var(--tw-s8); min-height: 44px; }
.mark { flex: none; width: 18px; height: 18px; color: var(--tw-label); }
.mark .wire { color: var(--tw-red); }
.name { font-size: var(--tw-size-title); font-weight: 600; letter-spacing: -0.01em; }
.domain {
  flex: 1; min-width: 0; color: var(--tw-label-2);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.close {
  position: relative; flex: none; width: 28px; height: 28px; border-radius: 50%;
  display: grid; place-items: center; border: 0; padding: 0; cursor: pointer;
  background: var(--tw-fill); color: var(--tw-label-2);
}
.close::after { content: ''; position: absolute; inset: -8px; }
/* [Ember, 1 Dec 2026] Shrink: the same glass closes down to a pill in the corner (a
   mask, motion rules 2 and 5); the pill opens it again. */
.shrink {
  position: relative; flex: none; width: 28px; height: 28px; border-radius: 50%;
  display: grid; place-items: center; border: 0; padding: 0; cursor: pointer;
  background: var(--tw-fill); color: var(--tw-label-2);
}
.shrink::after { content: ''; position: absolute; inset: -8px; }
.shrink:active { transform: scale(0.95); }
.pill {
  position: absolute; top: 0; right: 0; z-index: 3; height: 44px;
  display: flex; align-items: center; gap: var(--tw-s4); padding: 0 var(--tw-s8) 0 var(--tw-s7);
  border: 0; border-radius: var(--tw-radius-capsule); background: none; color: var(--tw-label);
  font: 600 13px/1 var(--tw-font); white-space: nowrap; cursor: pointer;
  opacity: 0; pointer-events: none; transition: opacity var(--tw-dur-fast) var(--tw-ease-out);
}
.pill .mark { width: 16px; height: 16px; }
.pill .p-score { font-size: var(--tw-size-title); letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
.pill .p-band { font-weight: 500; color: var(--tw-label-2); }
.pill .p-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--tw-green); }
.pill[data-band='some_pressure'] .p-dot { background: var(--tw-amber); }
.pill[data-band='manipulative'] .p-dot { background: var(--tw-red); }
.pill:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: -4px; }
.pill:active { transform: scale(0.97); }
.pill .p-open { flex: none; color: var(--tw-label-2); }
/* [Ember, 8 Dec 2026] Sir's order: movable by mouse. The capsule and the header are the
   handles; the panel is moved with translate, which the compositor does alone. */
.pill, .header { touch-action: none; }
.header { cursor: grab; -webkit-user-select: none; user-select: none; }
.panel.drag, .panel.drag .pill, .panel.drag .header { cursor: grabbing; }
.panel.drag { transition: none; }
.panel.mini { clip-path: inset(0 0 calc(100% - 44px) calc(100% - var(--pill-w, 168px)) round var(--tw-radius-panel)); }
.panel.mini > :not(.pill) { opacity: 0; transition: opacity var(--tw-dur-fast) var(--tw-ease-out); }
.panel.mini .pill { opacity: 1; pointer-events: auto; transition: opacity var(--tw-dur) var(--tw-ease-out) var(--tw-dur-fast); }

/* Score */
.score { display: flex; align-items: center; gap: var(--tw-s8); padding: var(--tw-s5) var(--tw-s8) var(--tw-s8); }
.ring { position: relative; flex: none; width: 104px; height: 104px; }
.ring svg { position: absolute; inset: 0; transform: rotate(-90deg); }
.ring .track { stroke: var(--tw-fill-2); }
.ring .arc { stroke: var(--tw-green); }
.ring[data-band='some_pressure'] .arc { stroke: var(--tw-amber); }
.ring[data-band='manipulative'] .arc { stroke: var(--tw-red); }
.numeral {
  position: absolute; inset: 0; display: grid; place-items: center;
  font-size: var(--tw-size-score); font-weight: 600; letter-spacing: -0.04em;
  font-variant-numeric: tabular-nums; line-height: 1;
}
/* [Ember, 30 Nov 2026] Odometer digits (idea from SwiftPieces' Odometer, rebuilt for
   the web): each digit rolls on its own reel, units first, so unchanged digits never
   move. The value itself sits in .val for text readers and tests; the reels are drawn. */
.numeral .val { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.slots { display: flex; letter-spacing: 0; }
.slot {
  position: relative; width: 1ch; height: 1em; overflow: hidden;
  transition: width var(--tw-dur) var(--tw-ease-out), opacity var(--tw-dur) ease-out;
}
.slot.off { width: 0; opacity: 0; }
.slot + .slot { margin-left: -0.04em; }
.slots.rolling .slot {
  -webkit-mask-image: linear-gradient(transparent, #000 22%, #000 78%, transparent);
          mask-image: linear-gradient(transparent, #000 22%, #000 78%, transparent);
}
.reel {
  display: block; transform: translateY(calc(var(--d, 0) * -1em));
  transition: transform var(--roll, 0ms) var(--tw-ease-out) var(--lag, 0ms);
  will-change: transform;
}
.reel::before { content: '0\\A 1\\A 2\\A 3\\A 4\\A 5\\A 6\\A 7\\A 8\\A 9'; white-space: pre; display: block; line-height: 1em; }
.verdict { min-width: 0; display: flex; flex-direction: column; gap: var(--tw-s1); }
.band { font-size: var(--tw-size-title); font-weight: 600; letter-spacing: -0.01em; }
.summary { color: var(--tw-label-2); font-variant-numeric: tabular-nums; }

/* [Ember, 6 Dec 2026] The verdict sentence: what matters most and what to do. It is
   the one thing the buyer came for, so it is set a size above the rows; two lines are
   kept for it from the start, so nothing below moves when it arrives. */
.verdict-line {
  flex: none; margin: 0; padding: 0 var(--tw-s8) var(--tw-s7); min-height: calc(2 * 1.35em + 14px);
  font-size: var(--tw-size-title); font-weight: 500; line-height: 1.35; letter-spacing: -0.01em;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
}

/* Body */
.scroll {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 0 var(--tw-s8) var(--tw-s6);
}
/* [Ember] Rubber band past the list's ends (motion rule 4): the content moves, the
   scroller's own clip stays put, so nothing escapes the panel. */
.scroll > *, .more-body > * { transform: translateY(var(--rb, 0px)); }
.group { position: relative; background: var(--tw-group); border-radius: var(--tw-radius-inner); }
/* Stage the focus (motion rule 6): the row in focus stays, its siblings step back. */
.group.staged .row:not(.hot) { opacity: 0.55; }
.row {
  position: relative; display: flex; gap: var(--tw-s5); width: 100%; text-align: left;
  padding: var(--tw-s6) var(--tw-s7); border: 0; margin: 0; background: none; color: inherit;
  font: inherit; cursor: pointer; border-radius: 0;
  -webkit-tap-highlight-color: transparent;
}
.row:first-child { border-top-left-radius: var(--tw-radius-inner); border-top-right-radius: var(--tw-radius-inner); }
.row:last-child { border-bottom-left-radius: var(--tw-radius-inner); border-bottom-right-radius: var(--tw-radius-inner); }
.row + .row::before {
  content: ''; position: absolute; top: 0; left: 50px; right: 0;
  height: 0.5px; background: var(--tw-separator);
}
.row::after {
  content: ''; position: absolute; inset: 0; border-radius: inherit;
  background: var(--tw-fill); opacity: 0; transition: opacity var(--tw-dur-fast) ease-out;
}
.row:hover::after, .row.hot::after { opacity: 1; }
.row > * { position: relative; z-index: 1; }
/* [Ember, 8 Dec 2026] Sir: "change the ui as per gemini". Gemini's Instrument brief: the
   number is a thin dark-glass pill with bone numerals (01, 02), the same on the page
   and in the panel; the page's outline keeps the red. */
.num {
  flex: none; width: 26px; height: 20px; border-radius: var(--tw-radius-capsule); margin-top: 0;
  background: var(--tw-accent-tint); color: var(--tw-accent);
  box-shadow: inset 0 0 0 0.5px var(--tw-accent);
  font: 600 11px/20px var(--tw-mono); text-align: center; letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
}
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--tw-s1); }
.head { display: flex; align-items: center; gap: var(--tw-s3); min-height: 20px; }
.icon { flex: none; display: grid; color: var(--tw-label-2); }
.title { flex: 1; min-width: 0; font-size: var(--tw-size-body); font-weight: 600; }
.conf { flex: none; font-size: var(--tw-size-meta); font-weight: 500; color: var(--tw-label-2); }
.expl { font-size: var(--tw-size-body); color: var(--tw-label-2); }
/* [Ember, 8 Dec 2026] Proof apart from judgement, on every finding: what Tripwire
   measured wears a ruled frame in the instrument's own bone; what Granite (or the
   device's own rules) judged is said in plain grey, with no frame. */
.src { flex: none; font: 500 10px/14px var(--tw-mono); letter-spacing: 0.02em; color: var(--tw-label-2); }
.src[data-src='measured'] { padding: 0 var(--tw-s2); border-radius: 4px; color: var(--tw-accent); box-shadow: inset 0 0 0 0.5px var(--tw-accent); }
/* [Ember, 6 Dec 2026] What a proof measured, in sight under the explanation. */
.note { margin-top: var(--tw-s1); font-size: var(--tw-size-meta); font-weight: 500; color: var(--tw-label-2); font-variant-numeric: tabular-nums; }
.note:empty { display: none; }
/* [Ember, 8 Dec 2026] Gemini's Instrument brief, the part Sir could not see: a
   measurement is a reading, set in the instrument's fixed-width figures inside a ruled
   bone frame; a judgement (Granite's, or the device's own rules) sits in a recessed band
   that says whose reading it is. The two are never set alike. */
.row[data-src='measured'] .note {
  align-self: stretch; margin-top: var(--tw-s2); padding: var(--tw-s2) var(--tw-s3);
  border-left: 1.5px solid var(--tw-accent); border-radius: 0 4px 4px 0;
  background: var(--tw-accent-tint); color: var(--tw-accent);
  font: 500 11px/16px var(--tw-mono); font-variant-numeric: tabular-nums;
}
.row:not([data-src='measured']) .expl {
  align-self: stretch; margin-top: var(--tw-s1); padding: var(--tw-s2) var(--tw-s3);
  border-radius: 6px; background: var(--tw-fill);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.18);
}
.row:not([data-src='measured']) .expl::before {
  content: attr(data-by); display: block; margin-bottom: 2px;
  font: 500 10px/14px var(--tw-mono); letter-spacing: 0.04em; text-transform: uppercase;
  color: var(--tw-label-2); opacity: 0.8;
}
/* Three findings show; "Show all" opens the same list in place. */
.row.over { display: none; }
.all { display: block; margin: var(--tw-s5) auto var(--tw-s2); font-size: var(--tw-size-small); } /* 4px below: its 44 pt target clears the scroll edge now that it ends the view */

/* [Ember, 6 Dec 2026] The instrument (Sir: "the whole panel", direction "Instrument").
   One trace runs across the face, a channel for each answer: flat where the answer is
   clear, a swell at a note, a burst where the site tripped something. Colour is kept
   for signal alone: the housing, the type and the controls are bone on graphite, so
   green, amber and red are only ever a reading. */
.strip { flex: none; position: relative; margin: 0 var(--tw-s8) var(--tw-s7); }
.strip::before {
  content: ''; position: absolute; inset: 0 0 auto; height: 44px; pointer-events: none;
  background: radial-gradient(circle, rgba(235, 235, 245, 0.2) 0.6px, transparent 0.9px) 0 1px / 12px 10px;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent);
          mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent);
}
.trace { position: relative; display: block; width: 100%; height: 44px; overflow: visible; fill: none; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.trace path { vector-effect: non-scaling-stroke; stroke: rgba(235, 235, 245, 0.36); }
.trace .t-clear { stroke: var(--tw-green); opacity: 0.75; }
.trace .t-note { stroke: var(--tw-label); }
.trace .t-warning { stroke: var(--tw-red); stroke-width: 1.75; filter: drop-shadow(0 0 4px var(--tw-red)); }
.trace .t-idle { stroke: rgba(235, 235, 245, 0.2); }
.strip-labels { display: flex; margin-top: var(--tw-s2); }
.strip-labels span { flex: 1; min-width: 0; text-align: center; font-size: var(--tw-size-meta); font-weight: 500; color: var(--tw-label-2); }
.strip-labels [data-state='note'] { color: var(--tw-label); }
.strip-labels [data-state='warning'] { color: var(--tw-red); }
/* While the page is read, a pulse runs the line. */
.strip.reading::after {
  content: ''; position: absolute; top: 25.25px; left: 0; width: 44px; height: 1.5px; border-radius: var(--tw-radius-capsule);
  background: linear-gradient(90deg, transparent, var(--tw-label));
  animation: tw-sweep var(--tw-dur-loop) cubic-bezier(0.4, 0, 0.6, 1) infinite;
}
@keyframes tw-sweep { from { transform: translateX(0); opacity: 0; } 15%, 85% { opacity: 1; } to { transform: translateX(284px); opacity: 0; } }

/* The answers under the trace: the label is the question, the line the answer, and the
   mark is that channel's own piece of the trace. A clear answer sits back in the
   secondary colour; a note or a warning comes forward. */
.brief { margin: 0 calc(-1 * var(--tw-s4)) var(--tw-s5); }
/* [Ember, 8 Dec 2026] Before you buy: what to check or put right, as plain points. The
   mark is a short rule in the accent, the instrument's own tick; no colour of alarm,
   since each row above already carries its state. */
.todo { margin: 0 0 var(--tw-s7); }
.todo .sect { margin: 0 0 var(--tw-s3); }
.todo-list { list-style: none; margin: 0; padding: 0; border-radius: var(--tw-radius-inner); background: var(--tw-group); }
.todo-list { padding: var(--tw-s2) 0; }
.todo-list li + li { border-top: 0.5px solid var(--tw-separator); }
/* [Ember, 8 Dec 2026] Each point is a button: it goes to the place it speaks of. */
.todo-btn {
  position: relative; display: flex; align-items: center; gap: var(--tw-s4); width: 100%; min-height: 44px;
  padding: var(--tw-s4) var(--tw-s6) var(--tw-s4) calc(var(--tw-s7) + var(--tw-s7));
  border: 0; background: none; color: inherit; font: inherit; line-height: 1.4; text-align: left; cursor: pointer;
  overflow-wrap: anywhere; -webkit-tap-highlight-color: transparent;
  transition: opacity var(--tw-dur-fast) var(--tw-ease-out);
}
.todo-btn::before { content: ''; position: absolute; left: var(--tw-s7); top: calc(var(--tw-s4) + 0.65em); width: 8px; height: 1.5px; border-radius: var(--tw-radius-capsule); background: var(--tw-accent); }
.todo-btn > span { flex: 1; min-width: 0; }
.todo-btn .b-go { margin-top: 0; }
.todo-btn:hover .b-go, .todo-btn:focus-visible .b-go { opacity: 0.9; }
.todo-btn:active { opacity: 0.55; transition-duration: 0ms; }
.todo-btn:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: -2px; border-radius: var(--tw-radius-inner); }
.brief-row {
  position: relative; display: flex; align-items: flex-start; gap: var(--tw-s5); width: 100%;
  min-height: 44px; padding: var(--tw-s6) var(--tw-s4); border: 0; margin: 0; border-radius: var(--tw-radius-row);
  background: none; color: inherit; font: inherit; text-align: left; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.brief-row::after {
  content: ''; position: absolute; inset: 0; border-radius: inherit;
  background: var(--tw-fill); opacity: 0; transition: opacity var(--tw-dur-fast) ease-out;
}
.brief-row:hover::after { opacity: 1; }
.brief-row > * { position: relative; z-index: 1; }
.brief > * + * > .brief-row::before, .b-ph + .b-ph::before {
  content: ''; position: absolute; top: 0; left: 36px; right: 8px;
  height: 0.5px; background: var(--tw-separator);
}
.b-glyph { flex: none; display: grid; width: 18px; height: 12px; margin-top: 3px; color: var(--tw-label); }
.b-glyph svg { overflow: visible; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.brief-row[data-state='clear'] .b-glyph { color: var(--tw-green); }
.brief-row[data-state='warning'] .b-glyph { color: var(--tw-red); }
.b-label { flex: none; width: 66px; font-weight: 600; }
.b-line {
  flex: 1; min-width: 0; color: var(--tw-label-2); font-variant-numeric: tabular-nums;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}
.brief-row:not([data-state='clear']) .b-line { color: var(--tw-label); }
.b-go { flex: none; margin-top: var(--tw-s2); color: var(--tw-label-2); opacity: 0.35; transition: opacity var(--tw-dur-fast) ease-out; }
.brief-row:hover .b-go, .brief-row:focus-visible .b-go { opacity: 0.9; }
.b-ph { height: 44px; align-items: center; padding: 0 var(--tw-s4); }
.b-ph .dot { width: 18px; height: 3px; border-radius: var(--tw-radius-capsule); }
.b-ph .bar.short { width: 48px; }
.b-ph .bar.long { width: 46%; height: 10px; margin-left: var(--tw-s7); }

/* Rows arrive (§7.4). [Ember] Each row takes its skeleton's place and is revealed by
   a mask wiping down on the chrome spring, while the skeleton blurs away on top of it
   (motion rules 2, 3, 5). */
.row.enter { clip-path: inset(0 0 100% 0); opacity: 0; }
.row.live {
  clip-path: inset(0 0 0 0);
  transition: clip-path var(--tw-dur-spring) var(--tw-spring), opacity var(--tw-dur-fast) ease-out;
}
.row.leave { opacity: 0; transition: opacity var(--tw-dur-fast) ease-out; }
.ph.leave {
  position: absolute; left: 0; right: 0; z-index: 2; pointer-events: none;
  opacity: 0; filter: blur(3px);
  transition: opacity var(--tw-dur) ease-out, filter var(--tw-dur) ease-out;
}

/* Press feedback (§7.4) */
.row, .close, .text-btn, .tinted, .brief-row {
  transition: transform var(--tw-dur-fast) var(--tw-ease-out), opacity var(--tw-dur-fast) var(--tw-ease-out);
}
.row:active, .close:active, .text-btn:active, .tinted:active {
  transform: scale(0.97); transition-duration: 0ms;
}
.brief-row:active { transform: scale(0.98); transition-duration: 0ms; }

/* Focus (§7.6) */
.row:focus-visible, .close:focus-visible, .text-btn:focus-visible, .tinted:focus-visible {
  outline: 2px solid var(--tw-accent); outline-offset: 2px;
}
.row:focus-visible, .brief-row:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: -2px; }

/* [Ember, 30 Nov 2026] Deal maths: an inset-grouped section of its own. */
.sect {
  margin: var(--tw-s8) var(--tw-s7) var(--tw-s3); font-size: var(--tw-size-meta); font-weight: 400;
  color: var(--tw-label-2);
}
.deals .row { gap: var(--tw-s4); }
.deals .row + .row::before { left: 38px; }
.deals .icon { margin-top: var(--tw-s1); align-self: flex-start; }
.deals .title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* [Ember, 1 Dec 2026] Trackers: information, not controls, so no hover or press. */
.trackers .row { gap: var(--tw-s4); cursor: default; }
.trackers .row + .row::before { left: 38px; }
.trackers .row::after { display: none; }
.trackers .row:active { transform: none; }
.trackers .icon { margin-top: var(--tw-s1); align-self: flex-start; }
.trk-foot, .foot { margin: var(--tw-s3) var(--tw-s7) 0; font-size: var(--tw-size-meta); color: var(--tw-label-2); }
/* [Ember, 1 Dec 2026] Review check: rows that take the shopper to the reviews. */
:is(.reviews, .dlv, .stated) .row { gap: var(--tw-s4); }
:is(.reviews, .dlv, .stated) .row + .row::before { left: 38px; }
:is(.reviews, .dlv, .stated) .icon { margin-top: var(--tw-s1); align-self: flex-start; }
:is(.reviews, .dlv, .stated) .conf { color: var(--tw-accent); }
/* "After you pressed Reject": facts, like the tracker list. */
.reject .row { gap: var(--tw-s4); cursor: default; }
.reject .row + .row::before { left: 38px; }
.reject .row::after { display: none; }
.reject .row:active { transform: none; }
.reject .icon { margin-top: var(--tw-s1); align-self: flex-start; }
.reject .icon.ok { color: var(--tw-green); }
.reject .icon.hit { color: var(--tw-red); }
.reject .row.watch { overflow: hidden; }
.reject .row.watch::after {
  display: block; opacity: 1; background: linear-gradient(100deg, transparent 20%, var(--tw-sheen) 50%, transparent 80%);
  transform: translateX(-100%); animation: sheen var(--tw-dur-loop) cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

/* [Ember, 1 Dec 2026] Analytics: one chart per
   section, each in one hue on a quiet track (dataviz). */
.panel {
  --ch-bar: var(--tw-accent); --ch-track: var(--tw-fill-2); --ch-ink: var(--tw-label); --ch-ink-2: var(--tw-label-2);
  --rp-bar: var(--tw-accent); --rp-line: var(--tw-separator); --rp-ink: var(--tw-label); --rp-ink-2: var(--tw-label-2);
  --rp-fill: var(--tw-fill); --rp-num: var(--tw-red); --rp-accent: var(--tw-accent); --rp-accent-fill: var(--tw-accent-tint);
}
.card { padding: var(--tw-s6) var(--tw-s7); background: var(--tw-group); border-radius: var(--tw-radius-inner); font-size: var(--tw-size-small); }
.card + .group { margin-top: var(--tw-s4); }
.card .ch-note { font-size: var(--tw-size-meta); }

/* [Ember, 6 Dec 2026] One switch for the panel's three views. The panel carries
   data-view; each view's parts are shown by CSS, so nothing is hidden one by one. */
.panel[data-view='main'] > :is(.sheet, .more-view),
.panel[data-view='report'] > :is(.score, .strip, .verdict-line, .scroll, .footer, .more-view),
.panel[data-view='more'] > :is(.score, .strip, .verdict-line, .scroll, .footer, .sheet) { display: none; }

/* The More view: pushed over the first view, as the report sheet is. */
.more-view { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.more-body { flex: 1; min-height: 180px; overflow-y: auto; overscroll-behavior: contain; padding: 0 var(--tw-s8) var(--tw-s7); }
/* [Ember, 6 Dec 2026] The sections under More: a ruled list, each row a title, a count
   and the brief's line; the chevron turns and the body opens to its own height. */
.panel { interpolate-size: allow-keywords; }
.sec + .sec { border-top: 0.5px solid var(--tw-separator); }
.sec > summary {
  display: grid; grid-template-columns: auto 1fr auto; align-items: baseline; column-gap: var(--tw-s4); row-gap: var(--tw-s1);
  min-height: 44px; padding: var(--tw-s5) 0; box-sizing: border-box; list-style: none; cursor: pointer;
  border-radius: var(--tw-radius-control); -webkit-tap-highlight-color: transparent;
}
.sec > summary::-webkit-details-marker { display: none; }
/* [Ember, 6 Dec 2026] A press answers at once (rule 10) and eases back. */
.sec > summary, .set-all { transition: opacity var(--tw-dur-fast) var(--tw-ease-out); }
.sec > summary:active, .set-all:active { opacity: 0.55; transition-duration: 0ms; }
.sec > summary:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 2px; }
.sec-title { font-weight: 600; }
.sec-count { font-family: var(--tw-mono); font-size: var(--tw-size-meta); color: var(--tw-label-2); font-variant-numeric: tabular-nums; }
.sec-go { align-self: center; color: var(--tw-label-2); opacity: 0.6; transition: transform var(--tw-dur) var(--tw-ease-out); }
.sec[open] .sec-go { transform: rotate(90deg); }
.sec-line { grid-column: 1 / -1; font-size: var(--tw-size-meta); color: var(--tw-label-2); }
.sec-line:empty { display: none; }
.sec::details-content { height: 0; overflow: clip; transition: height var(--tw-dur) var(--tw-ease-out), content-visibility var(--tw-dur) allow-discrete; }
.sec[open]::details-content { height: auto; }
.sec.now::details-content { transition: none; }
.sec-body { padding-bottom: var(--tw-s6); }
.sec-body > .sect:first-child { margin-top: var(--tw-s1); }
.sec-body > :is(.group, .card):first-child { margin-top: 0; }
.more-empty { margin: var(--tw-s14) var(--tw-s4); text-align: center; color: var(--tw-label-2); }
/* [Ember, 6 Dec 2026] Past deliveries: each bar is a reading, so it takes its colour. */
.dlv-chart [data-outcome='on_time'] .ch-bar { background: var(--tw-green); }
.dlv-chart [data-outcome='late'] .ch-bar { background: var(--tw-amber); }
.dlv-chart :is([data-outcome='not_arrived'], [data-outcome='damaged']) .ch-bar { background: var(--tw-red); }
.dlv-chart + .dlv { margin-top: var(--tw-s4); }
.stated + .dlv-h { margin-top: var(--tw-s8); }
.row.buyer .expl { font-style: normal; }
/* [Ember, 6 Dec 2026] Settings under More. The switch is the settings page's, in the
   instrument's terms: bone when on, since colour is kept for readings. */
.more-body .sect { margin-left: 0; }
.more-body > .sect:first-child { margin-top: var(--tw-s2); }
.set-row {
  display: flex; align-items: center; justify-content: space-between; gap: var(--tw-s6);
  min-height: 44px; padding: 0 var(--tw-s7); box-sizing: border-box; position: relative;
}
.set-row + .set-row::before { content: ''; position: absolute; top: 0; left: 14px; right: 0; height: 0.5px; background: var(--tw-separator); }
.switch {
  position: relative; flex: none; width: 44px; height: 26px; padding: 0; border: 0; border-radius: var(--tw-radius-capsule);
  background: var(--tw-fill); cursor: pointer; -webkit-tap-highlight-color: transparent;
  transition: background-color var(--tw-dur) var(--tw-ease-out);
}
.switch::after { content: ''; position: absolute; inset: -9px 0; }
.switch[aria-checked='true'] { background: var(--tw-accent); }
.switch .knob {
  position: absolute; top: 2px; left: 2px; width: 22px; height: 22px; border-radius: var(--tw-radius-capsule);
  background: var(--tw-label); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  transition: transform var(--tw-dur) var(--tw-ease-out), width var(--tw-dur-fast) var(--tw-ease-out), background-color var(--tw-dur) ease-out;
}
.switch[aria-checked='true'] .knob { transform: translateX(18px); background: #1c1c1e; }
.switch:active .knob { width: 27px; }
.switch[aria-checked='true']:active .knob { transform: translateX(13px); }
.switch:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 3px; }
/* The footer and its Rescan are out of sight under More, so the way to apply a changed
   check waits here, below the list, whichever tab is showing. */
.set-apply { display: none; flex: none; margin: var(--tw-s5) var(--tw-s8) var(--tw-s7); }
.more-view.changed .set-apply { display: block; }
.set-forget { width: 100%; margin: var(--tw-s4) 0; }
.set-forget:disabled { opacity: 0.5; cursor: default; }
.set-data p { margin: 0; font-size: var(--tw-size-meta); color: var(--tw-label-2); line-height: 1.4; }
.set-data-h { margin: 0 0 var(--tw-s1); font-size: var(--tw-size-meta); font-weight: 600; color: var(--tw-label); }
.set-data p + .set-data-h { margin-top: var(--tw-s5); }
.group.set + .group.set, .set-data + .group.set { margin-top: var(--tw-s6); }
.set-all { width: 100%; border: 0; background: none; color: inherit; font: inherit; font-weight: 600; text-align: left; cursor: pointer; border-radius: inherit; }
.set-all svg { color: var(--tw-label-2); }
.set-all:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: -2px; }
/* Segmented control (apple-web-ui, after options.css): a 32px capsule track, 2px
   padding, the thumb concentric inside it (16 - 2 = 14) and gliding on the chrome
   curve. Each tab's target is extended to 44px (rule 8); the 10px above keeps it
   clear of Back's own 44px target. */
.seg {
  position: relative; flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  height: 32px; margin: var(--tw-s5) var(--tw-s8) var(--tw-s7); padding: var(--tw-s1); border-radius: var(--tw-radius-capsule); background: var(--tw-fill);
}
.seg .thumb {
  position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc((100% - 4px) / 2);
  border-radius: var(--tw-radius-capsule); background: var(--tw-fill-2);
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.1), 0 3px 8px rgba(0, 0, 0, 0.12);
  transform: translateX(calc(var(--i, 0) * 100%));
  transition: transform var(--tw-dur) var(--tw-ease-out);
}
.seg button {
  position: relative; z-index: 1; min-width: 0; height: 28px; padding: 0 var(--tw-s5);
  border: 0; border-radius: var(--tw-radius-capsule); background: none; color: var(--tw-label); cursor: pointer;
  font: inherit; font-weight: 500; white-space: nowrap;
  transition: opacity var(--tw-dur-fast) var(--tw-ease-out);
}
.seg button::after { content: ''; position: absolute; inset: -8px 0; }
.seg button[aria-selected='true'] { font-weight: 600; }
.seg button:active { opacity: 0.5; transition-duration: 0ms; }
.seg button:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: -2px; }

/* The report sheet replaces the panel's body while it is open. */
.sheet { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sheet-head { display: flex; align-items: center; gap: var(--tw-s6); padding: var(--tw-s3) var(--tw-s8) var(--tw-s5); }
.sheet-title { font-size: var(--tw-size-title); font-weight: 600; letter-spacing: -0.01em; }
.sheet-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 var(--tw-s8) var(--tw-s4); }
.sheet-status { margin: 0 0 var(--tw-s4); font-size: var(--tw-size-meta); color: var(--tw-label-2); }
.doc {
  margin: 0; padding: var(--tw-s2) var(--tw-s7) var(--tw-s7); border-radius: var(--tw-radius-inner); background: var(--tw-group);
  font: 12px/1.45 var(--tw-font); word-break: normal; color: var(--tw-label); outline: none;
}
.doc .rp section { padding: var(--tw-s7) 0; }
.doc .rp-head { padding-top: var(--tw-s5); }
.doc .rp-title { font-size: var(--tw-size-title); }
.doc .rp-meta > div { grid-template-columns: 62px minmax(0, 1fr); }
.doc .rp-finding blockquote, .doc .rp-finding p { margin-left: var(--tw-s14); }
.doc:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 2px; }
.doc.writing { padding: var(--tw-s6) var(--tw-s7); min-height: 120px; position: relative; overflow: hidden; color: var(--tw-label-2); }
.doc.writing::after {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(100deg, transparent 20%, var(--tw-sheen) 50%, transparent 80%);
  transform: translateX(-100%); animation: sheen var(--tw-dur-loop) cubic-bezier(0.4, 0, 0.2, 1) infinite;
}
.where { margin: var(--tw-s5) var(--tw-s1) 0; font-size: var(--tw-size-meta); color: var(--tw-label-2); }
.where a { color: var(--tw-accent); text-decoration: none; font-weight: 500; }
.where a:hover { text-decoration: underline; }
.sheet-actions { display: flex; gap: var(--tw-s4); padding: var(--tw-s5) var(--tw-s8) var(--tw-s7); }
.sheet-actions .tinted { flex: 1; height: 44px; border-radius: var(--tw-radius-inner); }
.sheet-actions .tinted[disabled] { opacity: 0.45; cursor: default; }
.actions { display: flex; align-items: center; gap: var(--tw-s10); }

/* [Ember, 1 Dec 2026] Pause automatic checks on this site: the header's third symbol,
   shown only while automatic checks are on. */
.pause {
  position: relative; flex: none; width: 28px; height: 28px; border-radius: 50%;
  display: grid; place-items: center; border: 0; padding: 0; cursor: pointer;
  background: var(--tw-fill); color: var(--tw-label-2);
}
.pause[hidden] { display: none; }
/* Header symbols sit 16px apart, so each one's 44pt target ends where the next begins
   (rule 8): 14px half-width + 8px reach on each side. */
.pause + .shrink, .shrink + .close { margin-left: var(--tw-s4); }
.pause::after { content: ''; position: absolute; inset: -8px; }
.pause:active { transform: scale(0.95); }
.pause:focus-visible, .shrink:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 2px; }
/* Defuse: the one memorable control; full width, 44pt, a shield that fills when on. */
.defuse {
  display: flex; align-items: center; justify-content: center; gap: var(--tw-s4);
  width: 100%; height: 44px; margin: var(--tw-s5) 0 0; border-radius: var(--tw-radius-inner);
}
.defuse[hidden] { display: none; }
.defuse .glyph { width: 15px; height: 15px; }
.defuse .g-fill { fill: currentColor; opacity: 0; transition: opacity var(--tw-dur) var(--tw-ease-out); }
.defuse[aria-pressed='true'] { background: var(--tw-fill); color: var(--tw-label); }
.defuse[aria-pressed='true'] .g-fill { opacity: 0.35; }
/* The countdown check and the price journey: facts in grouped rows. */
.timers .row, .jrn .row { gap: var(--tw-s4); }
.timers .row + .row::before, .jrn .row + .row::before { left: 38px; }
.timers .icon, .jrn .icon { margin-top: var(--tw-s1); align-self: flex-start; }
.timers .icon.hit, .jrn .icon.hit { color: var(--tw-red); }
.timers .icon.ok { color: var(--tw-green); }
.timers .reading, .jrn .amt {
  flex: none; font-size: var(--tw-size-meta); font-weight: 600; font-variant-numeric: tabular-nums;
  color: var(--tw-label-2);
}
.jrn .row { cursor: default; }
.jrn .row::after { display: none; }
.jrn .row:active { transform: none; }
.jrn .amt { color: var(--tw-label); }
.site-chart { --ch-surface: var(--tw-group); }

/* [Ember, 1 Dec 2026] Site check: warnings first, each with its level in words. */
.safety .row { gap: var(--tw-s4); }
.safety .row + .row::before { left: 38px; }
.safety .icon { margin-top: var(--tw-s1); align-self: flex-start; }
.safety .row.fact { cursor: default; }
.safety .row.fact::after { display: none; }
.safety .row.fact:active { transform: none; }
.safety [data-level='warning'] .icon { color: var(--tw-red); }
/* [Ember, 6 Dec 2026] Audit: the word "Warning" at 11 px measured 4.2:1 in the red
   itself; a fifth of white (#ff6a61) brings it past 4.5:1. The icon keeps the red. */
.safety [data-level='warning'] .conf { color: #ff6a61; }
.safety [data-level='caution'] .icon, .safety [data-level='caution'] .conf { color: var(--tw-amber); }
.safety [data-level='ok'] .icon, .safety [data-level='ok'] .conf { color: var(--tw-green); }
.lookups { display: flex; flex-wrap: wrap; align-items: center; gap: var(--tw-s6) var(--tw-s4); margin: var(--tw-s4) var(--tw-s7) 0; }
.lookups[hidden] { display: none; }
.lookups .lk-label { font-size: var(--tw-size-meta); color: var(--tw-label-2); margin-right: var(--tw-s1); }
.lookups a {
  position: relative; display: inline-flex; align-items: center; height: 32px; padding: 0 var(--tw-s6);
  border-radius: var(--tw-radius-capsule); background: var(--tw-fill); color: var(--tw-label);
  font-size: var(--tw-size-meta); font-weight: 500; text-decoration: none;
  transition: transform var(--tw-dur-fast) var(--tw-ease-out), opacity var(--tw-dur-fast) var(--tw-ease-out);
}
/* 32 px chip + 6 px above and below = 44 pt; rows sit 44 pt apart, so no overlap. */
.lookups a::after { content: ''; position: absolute; inset: -6px -3px; }
.lookups a:hover { background: var(--tw-fill-2); }
.lookups a:active { transform: scale(0.97); transition-duration: 0ms; }
.lookups a:focus-visible { outline: 2px solid var(--tw-accent); outline-offset: 2px; }

/* Scanning placeholders: a shimmer, never a spinner (§7.3). */
.ph { position: relative; display: flex; gap: var(--tw-s5); padding: var(--tw-s6) var(--tw-s7); overflow: hidden; }
.ph + .ph::before, .row + .ph::before {
  content: ''; position: absolute; top: 0; left: 44px; right: 0;
  height: 0.5px; background: var(--tw-separator);
}
.ph .dot { flex: none; width: 20px; height: 20px; border-radius: 50%; background: var(--tw-fill-2); }
/* [Ember] Shaped like a row with a two-line explanation (20 + 2 + 2 × 17.5), so a
   skeleton becoming its row barely moves what is below. */
.ph .lines {
  flex: 1; height: 57px; display: flex; flex-direction: column; justify-content: space-between;
  padding: var(--tw-s2) 0;
}
.ph .bar { height: 10px; border-radius: var(--tw-radius-capsule); background: var(--tw-fill-2); }
.ph .bar.short { width: 42%; }
.ph .bar.long { width: 86%; height: 9px; }
.ph .bar.mid { width: 64%; height: 9px; }
.ph::after, .ring.waiting::after {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(100deg, transparent 20%, var(--tw-sheen) 50%, transparent 80%);
  transform: translateX(-100%);
  animation: sheen var(--tw-dur-loop) cubic-bezier(0.4, 0, 0.2, 1) infinite;
}
.ring.waiting::after { border-radius: 50%; }
@keyframes sheen { to { transform: translateX(100%); } }

/* None, error */
.calm {
  display: flex; flex-direction: column; align-items: center; gap: var(--tw-s5);
  padding: var(--tw-s10) var(--tw-s8); text-align: center; color: var(--tw-label-2);
}
.calm svg { color: var(--tw-green); }
.calm.error svg, .calm.held svg { color: var(--tw-label-2); }
.calm p { margin: 0; max-width: 260px; }
.tinted {
  position: relative; border: 0; cursor: pointer; font: inherit; font-weight: 600;
  height: 34px; padding: 0 var(--tw-s8); border-radius: var(--tw-radius-capsule);
  color: var(--tw-accent); background: var(--tw-accent-tint);
}
.tinted::after { content: ''; position: absolute; inset: -5px 0; }

/* [Ember, 8 Dec 2026] Sir's order: after five minutes with no movement Tripwire asks
   once, quietly, and closes itself 30 seconds later. The strip opens under the header
   by a mask (rule 5); the ring runs down once, with no blinking; Stay is a 44 pt target. */
.stay {
  display: grid; grid-template-rows: 0fr; opacity: 0; visibility: hidden;
  transition: grid-template-rows var(--tw-dur) var(--tw-ease-out), opacity var(--tw-dur-fast) var(--tw-ease-out), visibility 0s linear var(--tw-dur);
}
.stay.on { grid-template-rows: 1fr; opacity: 1; visibility: visible; transition-delay: 0s; }
.stay-in { min-height: 0; overflow: hidden; }
.stay-box {
  display: flex; align-items: center; gap: var(--tw-s4);
  margin: var(--tw-s2) var(--tw-s8) var(--tw-s3); padding: var(--tw-s3) var(--tw-s4) var(--tw-s3) var(--tw-s6);
  min-height: 46px; box-sizing: border-box; border-radius: var(--tw-radius-inner); background: var(--tw-group);
}
.stay-ring { flex: none; }
.stay-ring .track { stroke: var(--tw-fill-2); }
.stay-ring .arc { stroke: var(--tw-accent); stroke-dashoffset: 0; }
.stay.on .stay-ring .arc { animation: tw-stay var(--stay, 30s) linear forwards; }
@keyframes tw-stay { to { stroke-dashoffset: 100; } }
.stay-text { flex: 1; min-width: 0; font-weight: 500; }
.stay-n { font-variant-numeric: tabular-nums; }
.stay-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
.stay-btn { flex: none; }

/* Footer */
.footer {
  position: relative; display: flex; align-items: center; justify-content: space-between;
  gap: var(--tw-s6); padding: var(--tw-s5) var(--tw-s8) var(--tw-s6); min-height: 44px;
  font-size: var(--tw-size-meta); font-weight: 500; color: var(--tw-label-2);
}
.footer::before {
  content: ''; position: absolute; top: 0; left: 16px; right: 16px;
  height: 0.5px; background: var(--tw-separator);
}
.text-btn {
  position: relative; border: 0; background: none; padding: 0; cursor: pointer;
  font: inherit; font-size: var(--tw-size-body); font-weight: 500; color: var(--tw-accent);
}
.text-btn::after { content: ''; position: absolute; inset: -14px -12px; } /* ≥ 44 × 44 (rule 8) */
.more { display: block; margin: var(--tw-s5) auto 0; font-size: var(--tw-size-small); }

/* [Ember, 1 Dec 2026] Footer symbols, after SF Symbols' symbol effects and SwiftPieces'
   StatusMorph (ideas only, written for the web). Rescan's arrow turns while the page is
   checked, then gives way to a check that draws itself and lands with one pulse; the
   Report symbol arrives with the result. Occasional actions, so standard motion. */
.footer .text-btn { display: inline-flex; align-items: center; gap: var(--tw-s2); }
.glyph { width: 14px; height: 14px; flex: none; overflow: visible; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.rescan .g-arrow, .rescan .g-check { transform-box: view-box; transform-origin: 8px 8px; }
.rescan .g-arrow { transition: opacity var(--tw-dur-fast) var(--tw-ease-out), transform var(--tw-dur) var(--tw-ease-out), filter var(--tw-dur-fast) var(--tw-ease-out); }
.rescan .g-check { opacity: 0; stroke: var(--tw-green); stroke-dasharray: 1; stroke-dashoffset: 1; }
.rescan.busy .g-arrow { animation: tw-spin var(--tw-dur-loop) linear infinite; }
.rescan.done .g-arrow { opacity: 0; transform: scale(0.5) rotate(120deg); filter: blur(2px); }
.rescan.done .g-check { opacity: 1; animation: tw-draw var(--tw-dur) var(--tw-ease-out) var(--tw-dur-fast) both, tw-pop var(--tw-dur) var(--tw-ease-out) var(--tw-dur); }
.report.arrive { animation: tw-arrive var(--tw-dur) var(--tw-ease-out) both; }
.report.arrive .g-line { stroke-dasharray: 4; animation: tw-line var(--tw-dur) var(--tw-ease-out) var(--tw-dur-fast) both; }
.sheet-status { display: flex; align-items: flex-start; gap: var(--tw-s3); }
.ok-mark { margin-top: 1px; stroke: var(--tw-green); stroke-dasharray: 1; animation: tw-draw var(--tw-dur) var(--tw-ease-out) both, tw-pop var(--tw-dur) var(--tw-ease-out) var(--tw-dur); }
@keyframes tw-spin { to { transform: rotate(360deg); } }
@keyframes tw-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes tw-pop { 50% { transform: scale(1.18); } }
@keyframes tw-arrive { from { opacity: 0; transform: scale(0.95); filter: blur(3px); } to { opacity: 1; transform: none; filter: blur(0); } }
@keyframes tw-line { from { stroke-dashoffset: 4; } to { stroke-dashoffset: 0; } }
/* Numbers that change roll in, as SwiftUI's .numericText() does. */
.ch-stat dd.roll { animation: tw-roll var(--tw-dur) var(--tw-ease-out) both; }
@keyframes tw-roll { from { opacity: 0; transform: translateY(0.45em); filter: blur(3px); } to { opacity: 1; transform: none; filter: blur(0); } }
/* The odometer's reels blur a touch at speed, like a real counter. */
.slots.rolling .reel { animation: tw-reel-blur var(--roll, 0ms) var(--tw-ease-out) var(--lag, 0ms); }
@keyframes tw-reel-blur { 30% { filter: blur(1.2px); } }

.sr {
  position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
}
[hidden] { display: none !important; }

/* [Ember, 1 Dec 2026] The instrument. Tripwire wears its own dark glass on every site
   and in both themes, so it reads as one tool laid over the page rather than part of
   it. The verdict's colour lights the dial and the wire across the top. */
:host {
  --tw-surface: rgba(14, 14, 18, 0.8);
  --tw-surface-boost: rgba(14, 14, 18, 0.94);
  --tw-surface-solid: #121216;
  /* Three digits ("100") sit inside the dial's ticks (inner diameter 83px). */
  --tw-size-score: 40px;
}
.panel {
  /* [Ember, 6 Dec 2026] Bone in place of the stock blue: controls are quiet, so colour
     means a reading. Measurements are set in the system's fixed-width face. */
  --tw-accent: #ece8df; --tw-accent-tint: rgba(236, 232, 223, 0.11);
  --tw-mono: ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace;
  --glow: var(--tw-accent); color-scheme: dark;
}
.note, .domain { font-family: var(--tw-mono); letter-spacing: -0.02em; }
.text-btn { font-weight: 600; }
.where a { text-decoration: underline; text-underline-offset: 2px; }
.panel:has(.ring[data-band='straightforward']) { --glow: var(--tw-green); }
.panel:has(.ring[data-band='some_pressure']) { --glow: var(--tw-amber); }
.panel:has(.ring[data-band='manipulative']) { --glow: var(--tw-red); }
.panel::before {
  content: ''; position: absolute; z-index: 1; top: 0; left: 26px; right: 26px; height: 1px;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, var(--glow) 28%, var(--glow) 72%, transparent);
  box-shadow: 0 0 10px 0 var(--glow);
  transition: opacity var(--tw-dur) var(--tw-ease-out);
}
.panel:has(.ring.waiting)::before { animation: tw-wire var(--tw-dur-loop) ease-in-out infinite; }
.panel.mini::before { opacity: 0; }
@keyframes tw-wire { 50% { opacity: 0.35; } }
.ring::before {
  content: ''; position: absolute; inset: -16px; border-radius: 50%; pointer-events: none;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--glow) 30%, transparent), transparent);
  opacity: 0; transition: opacity var(--tw-dur-spring) var(--tw-ease-out);
}
.ring[data-band]::before { opacity: 1; }
.ring .ticks { stroke: rgba(235, 235, 245, 0.18); }
/* [Ember, 8 Dec 2026] Each area's own score, marked on the dial's scale: the arc ends
   at their average. Bone when the area is clear; the reading's colour when it is not. */
.ring .marks line { stroke: var(--tw-accent); stroke-width: 1.75; stroke-linecap: round; transition: opacity var(--tw-dur) var(--tw-ease-out); }
.ring .marks line[data-state='note'] { stroke: var(--tw-amber); }
.ring .marks line[data-state='warning'] { stroke: var(--tw-red); }
.ring.waiting .marks line { opacity: 0; }
.ring svg { overflow: visible; }
.ring[data-band] .arc { filter: drop-shadow(0 0 4px var(--glow)); }

@media (prefers-reduced-motion: reduce) {
  .reel { transition: none; }
  .slot { transition: none; }
  .panel.enter, .panel.exit, .row.enter { transform: none; clip-path: inset(-64px round 86px); }
  .row.enter { clip-path: none; }
  .panel.live, .row.live { transition: opacity var(--tw-dur-fast) linear; }
  .panel.exit { transition: opacity var(--tw-dur-fast) linear; }
  .panel.mini .pill { transition: opacity var(--tw-dur-fast) linear; }
  .pill:active, .shrink:active { transform: none; opacity: 0.7; }
  .ph.leave { filter: none; transition: opacity var(--tw-dur-fast) linear; }
  .row:active, .close:active, .text-btn:active, .tinted:active, .brief-row:active { transform: none; opacity: 0.7; }
  .stay, .stay.on { transition: opacity var(--tw-dur-fast) linear; }
  .stay.on .stay-ring .arc { animation: none; }
  .ph::after, .ring.waiting::after, .reject .row.watch::after, .doc.writing::after { animation: none; display: none; }
  .rescan.busy .g-arrow { animation: none; opacity: 0.45; }
  .panel:has(.ring.waiting)::before { animation: none; }
  .rescan .g-arrow { transition: opacity var(--tw-dur-fast) linear; }
  .rescan.done .g-arrow { transform: none; filter: none; }
  .rescan.done .g-check, .ok-mark { animation: none; stroke-dashoffset: 0; }
  .report.arrive, .report.arrive .g-line, .ch-stat dd.roll, .slots.rolling .reel { animation: none; }
  .report.arrive .g-line { stroke-dasharray: none; }
  .seg .thumb { transition: none; }
  .strip.reading::after { animation: none; display: none; }
  .sec::details-content, .sec-go { transition: none; }
  .switch, .switch .knob { transition: none; }
}
@media (prefers-reduced-transparency: reduce) {
  .panel { -webkit-backdrop-filter: none; backdrop-filter: none; }
}
@media (prefers-contrast: more) {
  .trace path { stroke: var(--tw-label-2); }
  /* [Ember, 6 Dec 2026] The new parts: hairlines become lines, tracks get an edge. */
  .sec + .sec { border-top: 1px solid var(--tw-label-2); }
  .seg, .switch, .ch-track { box-shadow: inset 0 0 0 1px var(--tw-label-2); }
  .brief-row[data-state='clear'] .b-line, .sec-line, .sec-count, .strip-labels { color: var(--tw-label); }
  .panel { -webkit-backdrop-filter: none; backdrop-filter: none; background: var(--tw-surface-solid); box-shadow: inset 0 0 0 1px var(--tw-label-2), var(--tw-shadow-panel); }
}
`;

// ── Static markup ───────────────────────────────────────────────────────────

/** The Tripwire mark: a ring with a taut wire across it. */
const MARK = `<svg class="mark" viewBox="0 0 18 18" fill="none" aria-hidden="true">
  <circle cx="9" cy="9" r="7.25" stroke="currentColor" stroke-width="1.5"/>
  <path class="wire" d="M1.75 10.5h4.5l1.5-2.25 1.5 2.25h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const CLOSE = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
  <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
</svg>`;

const SHRINK = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
  <path d="M7 1.75V5h3.25M5 10.25V7H1.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/** [Ember, 8 Dec 2026] The capsule's own sign that it opens: the shrink arrows, outward. */
const EXPAND = `<svg class="p-open" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
  <path d="M7 1.75h3.25V5M5 10.25H1.75V7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const PAUSE = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
  <path d="M4 2.5v7M8 2.5v7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const SHIELD = `<svg class="glyph" viewBox="0 0 16 16" aria-hidden="true"><path class="g-fill" d="M8 1.75 13.25 3.6v3.9c0 3.1-2.2 5.45-5.25 6.75C4.95 12.95 2.75 10.6 2.75 7.5V3.6z" stroke="none"/><path d="M8 1.75 13.25 3.6v3.9c0 3.1-2.2 5.45-5.25 6.75C4.95 12.95 2.75 10.6 2.75 7.5V3.6z"/></svg>`;
/** [Ember, 6 Dec 2026] Nothing tripped: the trace lying level between its two posts. */
const CHECK = `<svg width="44" height="32" viewBox="0 0 44 32" fill="none" aria-hidden="true">
  <path d="M5 16h34M5 10v12M39 10v12" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
</svg>`;

const NOTICE = `<svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <circle cx="16" cy="16" r="13.25" stroke="currentColor" stroke-width="1.5"/>
  <path d="M16 9.5v8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
  <circle cx="16" cy="22" r="1.1" fill="currentColor"/>
</svg>`;

/** [Ember, 6 Dec 2026] A section under More, "This page": closed until asked for, its
 *  summary a title, a count and the brief's own line. */
const sec = (id: string, title: string, body: string): string =>
  `<details class="sec" data-sec="${id}" hidden><summary><span class="sec-title" id="tw-sec-${id}">${title}</span><span class="sec-count"></span><svg class="sec-go" width="6" height="10" viewBox="0 0 6 10" fill="none" aria-hidden="true"><path d="M1 1l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="sec-line"></span></summary><div class="sec-body">${body}</div></details>`;

const PANEL_HTML = `
<div class="panel enter" data-view="main" role="dialog" aria-label="Tripwire findings" tabindex="-1">
  <button class="pill" type="button" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" hidden>${MARK}<span class="p-score"></span><span class="p-dot"></span><span class="p-band"></span>${EXPAND}</button>
  <div class="header">
    ${MARK}
    <span class="name">Tripwire</span>
    <span class="domain"></span>
    <button class="pause" type="button" aria-label="Stop checking this site automatically" title="Stop checking this site automatically" hidden>${PAUSE}</button>
    <button class="shrink" type="button" aria-label="Shrink Tripwire">${SHRINK}</button>
    <button class="close" type="button" aria-label="Close Tripwire">${CLOSE}</button>
  </div>
  <div class="stay"><div class="stay-in"><div class="stay-box">
    <svg class="stay-ring" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle class="track" cx="10" cy="10" r="8" fill="none" stroke-width="2"/><circle class="arc" cx="10" cy="10" r="8" fill="none" stroke-width="2" stroke-linecap="round" pathLength="100" stroke-dasharray="100" transform="rotate(-90 10 10)"/></svg>
    <span class="stay-text" aria-hidden="true">Still there? Closing in <span class="stay-n">30</span> s</span>
    <span class="stay-sr" role="status"></span>
    <button class="tinted stay-btn" type="button">Stay</button>
  </div></div></div>
  <div class="score">
    <div class="ring waiting" role="img">
      <svg viewBox="0 0 104 104" width="104" height="104" aria-hidden="true">
        <path class="ticks" d="${TICKS}" fill="none" stroke-width="1" stroke-linecap="round"/>
        <g class="marks"></g>
        <circle class="track" cx="52" cy="52" r="${String(RING_R)}" fill="none" stroke-width="3"/>
        <circle class="arc" cx="52" cy="52" r="${String(RING_R)}" fill="none" stroke-width="3"
          stroke-linecap="round" stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="${RING_C.toFixed(2)}"/>
      </svg>
      <span class="numeral" aria-hidden="true"><span class="val"></span><span class="slots"><span class="slot off"><span class="reel"></span></span><span class="slot off"><span class="reel"></span></span><span class="slot off"><span class="reel"></span></span></span></span>
    </div>
    <div class="verdict">
      <span class="band">Scanning this page</span>
      <span class="summary">Checking for pressure tactics</span>
    </div>
  </div>
  <div class="strip" aria-hidden="true"><svg class="trace" viewBox="0 0 328 44" preserveAspectRatio="none"></svg><div class="strip-labels"></div></div>
  <p class="verdict-line" aria-live="polite"></p>
  <div class="scroll">
    <div class="brief" role="list" aria-label="Summary"></div>
    <section class="todo" aria-labelledby="tw-todo-h" hidden><h3 class="sect" id="tw-todo-h">Before you buy</h3><ul class="todo-list"></ul></section><section class="todo find" aria-labelledby="tw-find-h" hidden><h3 class="sect" id="tw-find-h">Find it on this page</h3><ul class="todo-list"></ul></section>
    <div class="group"></div>
    <button class="text-btn all" type="button" hidden></button>
    <div class="calm" hidden></div>
    <button class="text-btn more" type="button" hidden></button>
    <button class="tinted defuse" type="button" aria-pressed="false" hidden>${SHIELD}<span class="d-label"></span></button>
  </div>
  <div class="sheet">
    <div class="sheet-head">
      <button class="text-btn back" type="button">Back</button>
      <span class="sheet-title">Report draft</span>
    </div>
    <div class="sheet-body">
      <p class="sheet-status" aria-live="polite"><svg class="glyph ok-mark" viewBox="0 0 16 16" aria-hidden="true" hidden><path pathLength="1" d="M4 8.4l2.6 2.6L12 5.4"/></svg><span class="status-text"></span></p>
      <div class="doc" tabindex="0" role="document" aria-label="Report text"></div>
      <p class="where">You send it yourself. Where to: <a href="https://reportfraud.ftc.gov/" target="_blank" rel="noopener noreferrer">FTC (US)</a>, <a href="https://www.citizensadvice.org.uk/consumer/" target="_blank" rel="noopener noreferrer">Citizens Advice (UK)</a>, or for cookies <a href="https://ico.org.uk/make-a-complaint/" target="_blank" rel="noopener noreferrer">ICO (UK)</a>.</p>
    </div>
    <div class="sheet-actions">
      <button class="tinted copy" type="button">Copy text</button>
      <button class="tinted save" type="button">Save report</button>
    </div>
  </div>
  <div class="more-view">
    <div class="sheet-head">
      <button class="text-btn more-back" type="button">Back</button>
      <span class="sheet-title">More</span>
    </div>
    <div class="seg" role="tablist" aria-label="More">
      <span class="thumb" aria-hidden="true"></span>
      <button role="tab" id="tw-tab-page" aria-controls="tw-pane-page" aria-selected="true" data-tab="page" type="button">This page</button>
      <button role="tab" id="tw-tab-settings" aria-controls="tw-pane-settings" aria-selected="false" data-tab="settings" tabindex="-1" type="button">Settings</button>
    </div>
    <div class="more-body" id="tw-pane-page" data-tab="page" role="tabpanel" aria-labelledby="tw-tab-page">
      ${sec(
        'site',
        'Site check',
        `
        <div class="group safety" role="group" aria-labelledby="tw-sec-site" hidden></div>
        <div class="lookups" role="group" aria-label="Look this site up elsewhere" hidden><span class="lk-label">Look it up</span></div>
      `,
      )}${sec(
        'price',
        'Prices and deals',
        `
        <h3 class="sect jrn-h" id="tw-jrn-h" hidden>Price journey</h3>
        <div class="card jrn-chart" hidden></div>
        <div class="group jrn" role="list" aria-labelledby="tw-jrn-h" hidden></div>
        <h3 class="sect deals-h" id="tw-deals-h" hidden>Deal maths</h3>
        <div class="group deals" role="group" aria-labelledby="tw-deals-h" hidden></div>
      `,
      )}${sec(
        'reviews',
        'Reviews',
        `
        <div class="card rev-chart" hidden></div>
        <div class="group reviews" role="group" aria-labelledby="tw-sec-reviews" hidden></div>
        <p class="foot rev-foot" hidden></p>
      `,
      )}${sec(
        'delivery',
        'Delivery',
        `
        <h3 class="sect stated-h" id="tw-stated-h" hidden>What this page states</h3>
        <div class="group stated" role="list" aria-labelledby="tw-stated-h" hidden></div>
        <h3 class="sect dlv-h" id="tw-dlv-h" hidden>How past deliveries went</h3>
        <div class="card dlv-chart" hidden></div>
        <div class="group dlv" role="list" aria-labelledby="tw-dlv-h" hidden></div>
        <p class="foot dlv-foot" hidden></p>
        <p class="foot dlv-gap" hidden></p>
      `,
      )}${sec(
        'trackers',
        'Trackers',
        `
        <div class="card trk-chart" hidden></div>
        <div class="group trackers" role="list" aria-labelledby="tw-sec-trackers" hidden></div>
        <p class="trk-foot" hidden>These loaded before you answered the cookie banner.</p>
        <h3 class="sect rej-h" id="tw-rej-h" hidden>After you pressed Reject</h3>
        <div class="card rej-chart" hidden></div>
        <div class="group reject" role="list" aria-labelledby="tw-rej-h" hidden></div>
        <p class="foot rej-foot" hidden></p>
      `,
      )}${sec(
        'proof',
        'Proof',
        `
        <h3 class="sect parts-h" id="tw-parts-h" hidden>How the score is made</h3>
        <div class="card parts" role="group" aria-labelledby="tw-parts-h" hidden></div>
        <h3 class="sect tim-h" id="tw-tim-h" hidden>Countdown check</h3>
        <div class="group timers" role="group" aria-labelledby="tw-tim-h" hidden></div>
        <h3 class="sect site-h" id="tw-site-h" hidden>This site over time</h3>
        <div class="card site-chart" role="group" aria-labelledby="tw-site-h" hidden></div>
      `,
      )}
      <p class="more-empty" hidden>Nothing more to show for this page.</p>
    </div>
    <div class="more-body" id="tw-pane-settings" data-tab="settings" role="tabpanel" aria-labelledby="tw-tab-settings" hidden></div>
    <button class="tinted set-apply" type="button">Rescan to apply</button>
  </div>
  <div class="footer">
    <span class="credit">Checked by IBM Granite</span>
    <span class="actions">
      <button class="text-btn more-btn" type="button">More</button>
      <button class="text-btn report" type="button" hidden><svg class="glyph" viewBox="0 0 16 16" aria-hidden="true"><path class="g-doc" d="M4.5 1.75h4.75l2.75 2.75v9.75H4.5z"/><path class="g-doc" d="M9.25 1.75V4.5H12"/><path class="g-line" d="M6.5 8h3.5M6.5 10.75h3.5"/></svg>Report</button>
      <button class="text-btn rescan" type="button"><svg class="glyph" viewBox="0 0 16 16" aria-hidden="true"><g class="g-arrow"><path d="M13.5 8a5.5 5.5 0 1 1-1.61-3.89"/><path d="M9.5 4.1h2.4V1.7"/></g><path class="g-check" pathLength="1" d="M4 8.4l2.6 2.6L12 5.4"/></svg>Rescan</button>
    </span>
  </div>
  <div class="sr" aria-live="polite"></div>
</div>`;

/** [Ember, 1 Dec 2026] Stops watching the panel's host (before Tripwire removes it). */
let stopKeep: (() => void) | null = null;

// ── State ───────────────────────────────────────────────────────────────────

interface Refs {
  host: HTMLElement;
  panel: HTMLElement;
  pill: HTMLButtonElement;
  domain: HTMLElement;
  ring: HTMLElement;
  arc: SVGCircleElement;
  numeral: HTMLElement;
  band: HTMLElement;
  summary: HTMLElement;
  scroll: HTMLElement;
  group: HTMLElement;
  calm: HTMLElement;
  more: HTMLButtonElement;
  sect: HTMLElement;
  deals: HTMLElement;
  trackers: HTMLElement;
  trkFoot: HTMLElement;
  rejHead: HTMLElement;
  reject: HTMLElement;
  rejFoot: HTMLElement;
  reviews: HTMLElement;
  revFoot: HTMLElement;
  score: HTMLElement;
  brief: HTMLElement;
  todo: HTMLElement;
  find: HTMLElement;
  verdictLine: HTMLElement;
  strip: HTMLElement;
  all: HTMLButtonElement;
  partsHead: HTMLElement;
  parts: HTMLElement;
  rejChart: HTMLElement;
  revChart: HTMLElement;
  safety: HTMLElement;
  lookups: HTMLElement;
  trkChart: HTMLElement;
  pause: HTMLButtonElement;
  defuse: HTMLButtonElement;
  jrnHead: HTMLElement;
  jrnChart: HTMLElement;
  jrn: HTMLElement;
  timHead: HTMLElement;
  timers: HTMLElement;
  siteHead: HTMLElement;
  siteChart: HTMLElement;
  footer: HTMLElement;
  reportBtn: HTMLButtonElement;
  sheet: HTMLElement;
  sheetStatus: HTMLElement;
  moreView: HTMLElement;
  moreBtn: HTMLButtonElement;
  moreBack: HTMLButtonElement;
  seg: HTMLElement;
  rescanBtn: HTMLButtonElement;
  doc: HTMLElement;
  copy: HTMLButtonElement;
  save: HTMLButtonElement;
  credit: HTMLElement;
  live: HTMLElement;
}

/** [Ember, 6 Dec 2026] The panel's three views; `data-view` on .panel, CSS does the rest. */
type View = 'main' | 'more' | 'report';
type MoreTab = 'page' | 'settings';

let refs: Refs | null = null;
let currentView: View = 'main';
/** The control that opened More, so Back hands focus to it again. */
let moreOpener: HTMLElement | null = null;
let callbacks: PanelCallbacks | null = null;
let returnFocus: Element | null = null;
const rows = new Map<string, HTMLButtonElement>();
const timers = new Set<number>();
let countRaf: number | null = null;
let shownScore: number | null = null;

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function later(fn: () => void, ms: number): void {
  const id = window.setTimeout(() => {
    timers.delete(id);
    fn();
  }, ms);
  timers.add(id);
}

function clearTimers(): void {
  stopAutoMini();
  for (const id of timers) clearTimeout(id);
  timers.clear();
  if (countRaf !== null) cancelAnimationFrame(countRaf);
  countRaf = null;
  stopRubber();
  rbOver = 0;
  rbVel = 0;
  drawRubber(0);
}

function q(root: ParentNode, sel: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(sel); // (an SVG element is cast back by its caller)
  if (!el) throw new Error(`Tripwire panel: missing ${sel}`);
  return el;
}

/** Starts an element's enter transition from its .enter state. */
function enter(el: HTMLElement): void {
  el.classList.add('enter');
  el.getBoundingClientRect(); // commit the start state
  el.classList.add('live');
  el.classList.remove('enter');
}

// ── Contrast (§7.6): thicken the glass over a site of the opposite brightness ──

function parseRgb(value: string): [number, number, number, number] | null {
  const m = /rgba?\(([^)]+)\)/.exec(value);
  if (!m?.[1]) return null;
  const parts = m[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  const [r = 0, g = 0, b = 0, a = 1] = parts;
  return [r, g, b, a];
}

function luminance([r, g, b]: [number, number, number, number]): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Luminance of the site directly behind the panel's top-right area. */
function siteLuminanceBehindPanel(host: Element): number {
  const x = window.innerWidth - 190;
  const ys = [60, 200, 360];
  let total = 0;
  let n = 0;
  for (const y of ys) {
    if (y > window.innerHeight) continue;
    const stack = document.elementsFromPoint(x, y).filter((el) => el !== host);
    let found: number | null = null;
    for (const el of stack) {
      const rgba = parseRgb(getComputedStyle(el).backgroundColor);
      if (rgba && rgba[3] > 0.5) {
        found = luminance(rgba);
        break;
      }
      if (getComputedStyle(el).backgroundImage !== 'none' || el.tagName === 'IMG') {
        found = null; // a picture; judge it as mid-grey
        break;
      }
    }
    total += found ?? 0.5;
    n++;
  }
  return n === 0 ? 1 : total / n;
}

function applyContrast(host: HTMLElement): void {
  // The panel is always dark glass (the instrument), so a bright site thickens it.
  const lum = siteLuminanceBehindPanel(host);
  const opposite = lum > 0.45;
  if (opposite) host.setAttribute('data-contrast', 'boost');
  else host.removeAttribute('data-contrast');
}

// ── Keyboard ────────────────────────────────────────────────────────────────

function focusables(): HTMLElement[] {
  if (!refs) return [];
  return Array.from(
    refs.scroll.querySelectorAll<HTMLElement>(
      '.brief-row, .row:not(.leave):not(.over):not(.tracker):not(.rej):not(.jrow):not(.fact), .all:not([hidden]), .more:not([hidden]), .tinted:not([hidden]), .lookups:not([hidden]) a',
    ),
  );
}

/** [Ember, 8 Dec 2026] The capsule by keyboard: with focus on it, the arrow keys move it
 *  16 px (64 with Shift), held inside the screen as a drag is, and the place is kept as
 *  a drag's is. Enter and Space open it (it is a button); Escape closes Tripwire. */
function movePill(e: KeyboardEvent): boolean {
  const step = e.shiftKey ? 64 : 16;
  const by: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  };
  const d = by[e.key];
  if (!d || !refs || !isMini() || e.target !== refs.pill) return false;
  e.preventDefault();
  home = { x: drawn.x + d[0], y: drawn.y + d[1] };
  settle();
  home = drawn; // what the screen allowed, so the next press starts from what is seen
  callbacks?.moved(home);
  return true;
}

function onPanelKey(e: KeyboardEvent): void {
  // [Ember, 10 Dec 2026] Audit: someone working the panel by keyboard is there. Only keys
  // pressed inside Tripwire's own panel count; the page's keys are still never heard.
  callbacks?.stay();
  if (movePill(e)) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    // [Ember, 6 Dec 2026] Esc goes back one view; on the first view it closes.
    if (currentView === 'more') closeMore();
    else if (currentView === 'report') callbacks?.reportBack();
    else callbacks?.close();
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const tab = (e.target as Element).closest<HTMLElement>('.seg [role="tab"]');
    if (!tab) return;
    e.preventDefault();
    selectTab(e.key === 'ArrowLeft' ? 'page' : 'settings', true);
    return;
  }
  if (currentView !== 'main' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
  const items = focusables();
  if (items.length === 0) return;
  const active = refs ? (refs.panel.getRootNode() as ShadowRoot).activeElement : null;
  const i = active instanceof HTMLElement ? items.indexOf(active) : -1;
  if (e.key === 'ArrowDown' && i === items.length - 1) {
    e.preventDefault();
    nudge(1);
    return;
  }
  if (e.key === 'ArrowUp' && i === 0) {
    e.preventDefault();
    nudge(-1);
    return;
  }
  const next =
    e.key === 'ArrowDown'
      ? items[i < 0 ? 0 : Math.min(i + 1, items.length - 1)]
      : items[i < 0 ? items.length - 1 : Math.max(i - 1, 0)];
  e.preventDefault();
  next?.focus();
  next?.scrollIntoView({ block: 'nearest' });
}

/** Esc while focus is on the page still dismisses (§6.6). */
function onDocumentKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (guardTookKey(e)) return; // [Ember, 1 Dec 2026] it put the card-box reminder away
  if (isMini()) return; // a page's own Esc (its dialogs) never closes the pill
  if (document.activeElement === refs?.host) return; // the panel handles its own
  callbacks?.close();
}

// ── Mount / unmount ─────────────────────────────────────────────────────────

export function isPanelOpen(): boolean {
  return refs !== null;
}

/** Shows the panel in its scanning state. Appears at once (§6.1). */
export function mountPanel(
  cb: PanelCallbacks,
  opts: { quiet?: boolean; pausable?: boolean } = {},
): void {
  removeNow();
  autoMiniArmed = false;
  pillState.score = null;
  pillState.band = null;
  pillState.shown = false;
  callbacks = cb;
  dealKey = '';
  trackerKey = '';
  rejectKey = '';
  reviewKey = '';
  safetyKey = '';
  timerKey = '';
  journeyKey = '';
  announced = '';
  chartHtml.clear();
  // [Ember, 1 Dec 2026] Opened by a page loading, not a click: the shopper's focus
  // (a search box, a form) stays where it is.
  returnFocus = opts.quiet ? null : document.activeElement;

  const host = document.createElement(HOST_TAG);
  host.style.cssText = 'all:initial;position:fixed;top:0;right:0;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  // [Ember, 1 Dec 2026] The instrument: Tripwire wears its dark glass in both themes.
  style.textContent = (TOKENS + PANEL_CSS).replaceAll(
    '@media (prefers-color-scheme: dark)',
    '@media all',
  );
  shadow.appendChild(style);
  const tpl = document.createElement('template');
  tpl.innerHTML = PANEL_HTML;
  shadow.appendChild(tpl.content);
  document.documentElement.appendChild(host);
  // [Ember, 1 Dec 2026] A page that removes the panel gets it straight back.
  stopKeep?.();
  stopKeep = keepAttached(host);

  refs = {
    host,
    panel: q(shadow, '.panel'),
    pill: q(shadow, '.pill') as HTMLButtonElement,
    domain: q(shadow, '.domain'),
    ring: q(shadow, '.ring'),
    arc: q(shadow, '.arc') as unknown as SVGCircleElement, // q() checks presence
    numeral: q(shadow, '.numeral'),
    band: q(shadow, '.band'),
    summary: q(shadow, '.summary'),
    scroll: q(shadow, '.scroll'),
    group: q(shadow, '.group'),
    calm: q(shadow, '.calm'),
    more: q(shadow, '.more') as HTMLButtonElement,
    sect: q(shadow, '.deals-h'),
    deals: q(shadow, '.deals'),
    trackers: q(shadow, '.trackers'),
    trkFoot: q(shadow, '.trk-foot'),
    rejHead: q(shadow, '.rej-h'),
    reject: q(shadow, '.reject'),
    rejFoot: q(shadow, '.rej-foot'),
    reviews: q(shadow, '.reviews'),
    revFoot: q(shadow, '.rev-foot'),
    score: q(shadow, '.score'),
    brief: q(shadow, '.brief'),
    todo: q(shadow, '.todo:not(.find)'),
    find: q(shadow, '.todo.find'),
    verdictLine: q(shadow, '.verdict-line'),
    strip: q(shadow, '.strip'),
    all: q(shadow, '.all') as HTMLButtonElement,
    partsHead: q(shadow, '.parts-h'),
    parts: q(shadow, '.parts'),
    rejChart: q(shadow, '.rej-chart'),
    revChart: q(shadow, '.rev-chart'),
    safety: q(shadow, '.safety'),
    lookups: q(shadow, '.lookups'),
    trkChart: q(shadow, '.trk-chart'),
    pause: q(shadow, '.pause') as HTMLButtonElement,
    defuse: q(shadow, '.defuse') as HTMLButtonElement,
    jrnHead: q(shadow, '.jrn-h'),
    jrnChart: q(shadow, '.jrn-chart'),
    jrn: q(shadow, '.jrn'),
    timHead: q(shadow, '.tim-h'),
    timers: q(shadow, '.timers'),
    siteHead: q(shadow, '.site-h'),
    siteChart: q(shadow, '.site-chart'),
    footer: q(shadow, '.footer'),
    reportBtn: q(shadow, '.report') as HTMLButtonElement,
    sheet: q(shadow, '.sheet'),
    sheetStatus: q(shadow, '.sheet-status'),
    moreView: q(shadow, '.more-view'),
    moreBtn: q(shadow, '.more-btn') as HTMLButtonElement,
    moreBack: q(shadow, '.more-back') as HTMLButtonElement,
    seg: q(shadow, '.seg'),
    rescanBtn: q(shadow, '.rescan') as HTMLButtonElement,
    doc: q(shadow, '.doc'),
    copy: q(shadow, '.copy') as HTMLButtonElement,
    save: q(shadow, '.save') as HTMLButtonElement,
    credit: q(shadow, '.credit'),
    live: q(shadow, '.sr'),
  };
  refs.domain.textContent = location.hostname.replace(/^www\./, '');
  q(shadow, '.close').addEventListener('click', () => callbacks?.close());
  q(shadow, '.stay-btn').addEventListener('click', () => callbacks?.stay());
  q(shadow, '.shrink').addEventListener('click', () => {
    minimise();
  });
  refs.pill.addEventListener('click', () => {
    if (!dragged) expand(); // the press that ends a drag is not a press to open
  });
  movable(refs.pill);
  movable(q(shadow, '.header'));
  window.addEventListener('resize', settle);
  // Automatic shrink waits while the pointer is on the panel, and stops for good once
  // the shopper presses anything or moves focus into it.
  refs.panel.addEventListener('pointerenter', stopAutoMini);
  refs.panel.addEventListener('pointerleave', () => {
    if (autoMiniArmed) startAutoMini(AUTO_MINI_RESUME_MS);
  });
  refs.panel.addEventListener('pointerdown', disarmAutoMini);
  refs.panel.addEventListener('focusin', (e) => {
    if (e.target !== refs?.panel && e.target !== refs?.pill) disarmAutoMini();
  });
  refs.rescanBtn.addEventListener('click', () => {
    setRescan('busy');
    callbacks?.rescan();
  });
  refs.more.addEventListener('click', () => callbacks?.toggleLow());
  refs.all.addEventListener('click', () => {
    setShowAll(!showAll, true);
  });
  showAll = false;
  briefRows.clear();
  traceKey = '';
  refs.defuse.addEventListener('click', () => callbacks?.defuse());
  refs.pause.addEventListener('click', () => callbacks?.pause());
  refs.pause.hidden = opts.pausable !== true;
  refs.reportBtn.addEventListener('click', () => callbacks?.report());
  refs.copy.addEventListener('click', () => callbacks?.reportCopy());
  refs.save.addEventListener('click', () => callbacks?.reportSave());
  q(shadow, '.back').addEventListener('click', () => callbacks?.reportBack());
  refs.moreBtn.addEventListener('click', () => {
    openMore();
  });
  refs.moreBack.addEventListener('click', closeMore);
  q(refs.moreView, '.set-apply').addEventListener('click', () => callbacks?.rescan());
  refs.seg.addEventListener('click', (e) => {
    const tab = (e.target as Element).closest<HTMLElement>('[role="tab"]');
    if (tab) selectTab(tab.dataset.tab === 'settings' ? 'settings' : 'page', false);
  });
  currentView = 'main';
  moreOpener = null;
  refs.panel.addEventListener('keydown', onPanelKey);
  refs.scroll.addEventListener('wheel', onWheel, { passive: false });
  // [Ember, 6 Dec 2026] The panes under More give at their ends as the main list does.
  for (const pane of shadow.querySelectorAll<HTMLElement>('.more-body'))
    pane.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('keydown', onDocumentKey, true);

  applyContrast(host);
  renderScanning();
  settle(); // where it was left on this page, before it is first drawn
  enter(refs.panel);
  if (!opts.quiet) refs.panel.focus({ preventScroll: true });
}

/** [Ember, 1 Dec 2026] Shows the header's "stop checking this site" symbol while
 *  automatic checks are on. */
export function setPausable(on: boolean): void {
  if (refs) refs.pause.hidden = !on;
}

// ── Shrink to a pill (Ember, 1 Dec 2026) ─────────────────────────────────────

const AUTO_MINI_RESUME_MS = 2500;
let autoMiniArmed = false;
let autoMiniId: number | null = null;

function stopAutoMini(): void {
  if (autoMiniId !== null) clearTimeout(autoMiniId);
  autoMiniId = null;
}

function disarmAutoMini(): void {
  autoMiniArmed = false;
  stopAutoMini();
}

function startAutoMini(ms: number): void {
  stopAutoMini();
  if (!autoMiniArmed || !refs) return;
  if (refs.panel.matches(':hover')) return; // pointerleave starts it again
  autoMiniId = window.setTimeout(() => {
    autoMiniId = null;
    if (!autoMiniArmed) return;
    autoMiniArmed = false;
    minimise();
  }, ms);
}

/** Shrinks the panel to its pill after `ms`, unless the shopper is using it. */
export function autoMinimise(ms: number): void {
  if (!refs) return;
  autoMiniArmed = true;
  startAutoMini(ms);
}

export function isMini(): boolean {
  return refs?.panel.classList.contains('mini') === true;
}

/** What the pill shows: the latest score and verdict, or "Checking" until there is one. */
const pillState: {
  score: number | null;
  band: TrustBand | null;
  findings: number;
  shown: boolean;
} = {
  score: null,
  band: null,
  findings: 0,
  shown: false,
};

function fillPill(): void {
  if (!refs || !pillState.shown) return;
  const { panel, pill } = refs;
  const { score, band } = pillState;
  const verdict = band && score !== null ? bandLabel(band, score, pillState.findings) : 'Checking';
  if (band) pill.dataset.band = band;
  else delete pill.dataset.band;
  q(pill, '.p-score').textContent = score === null ? '' : String(score);
  q(pill, '.p-band').textContent = verdict;
  pill.setAttribute(
    'aria-label',
    score === null
      ? 'Open Tripwire. Checking this page.'
      : `Open Tripwire. Trust Score ${String(score)}, ${verdict}.`,
  );
  pill.hidden = false;
  // The mask closes to the pill's own width, so it follows the verdict's length.
  panel.style.setProperty('--pill-w', `${String(Math.ceil(pill.getBoundingClientRect().width))}px`);
}

/** The panel closes down to a pill in its own top-right corner: score and verdict. */
export function minimise(): void {
  if (!refs || isMini()) return;
  disarmAutoMini();
  const { panel, pill } = refs;
  pillState.shown = true;
  fillPill();
  const root = panel.getRootNode() as ShadowRoot;
  const hadFocus = root.activeElement !== null;
  for (const child of Array.from(panel.children)) {
    if (child !== pill) (child as HTMLElement).inert = true;
  }
  panel.classList.add('mini');
  settle(); // back to where the buyer put the capsule
  if (hadFocus) pill.focus({ preventScroll: true });
  callbacks?.mini(true);
}

/** The pill grows back into the panel. Opened by a check rather than the shopper, it
 *  leaves their focus on the page. */
export function expand(opts: { quiet?: boolean } = {}): void {
  if (!refs || !isMini()) return;
  disarmAutoMini();
  const { panel, pill } = refs;
  for (const child of Array.from(panel.children)) (child as HTMLElement).inert = false;
  panel.classList.remove('mini');
  settle(); // the whole panel must fit on the screen
  if (!opts.quiet) panel.focus({ preventScroll: true });
  later(() => {
    if (refs && !isMini()) {
      pill.hidden = true;
      pillState.shown = false;
    }
  }, MS.base);
  callbacks?.mini(false);
}

// ── Moved by hand (Ember, 8 Dec 2026) ────────────────────────────────────────
// Sir's order: "it should be moveable by mouse". `home` is where the buyer put it, as
// an offset from its corner (top 16, right 16). What is drawn is `home` held inside the
// screen for the shape it has now: the capsule sits where it was left, and the panel it
// opens into slides just far enough to fit, then goes back when it shrinks.

const EDGE = 8;
const CORNER = 16;
let home = { x: 0, y: 0 };
/** Where it is drawn now: a drag starts from here, not from `home`. */
let drawn = { x: 0, y: 0 };
let dragged = false;

function settle(): void {
  if (!refs) return;
  const { panel, pill } = refs;
  const mini = isMini();
  const w = mini ? pill.offsetWidth : panel.offsetWidth;
  const h = mini ? pill.offsetHeight : panel.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const x = Math.min(CORNER - EDGE, Math.max(EDGE + CORNER + w - vw, home.x));
  const y = Math.max(EDGE - CORNER, Math.min(window.innerHeight - EDGE - CORNER - h, home.y));
  panel.style.translate = `${String(x)}px ${String(y)}px`;
  drawn = { x, y };
  if (panel.classList.contains('drag')) home = drawn;
}

/** Puts Tripwire where it was left on the page before this one, with no slide. */
export function placeAt(at: { x: number; y: number }): void {
  home = at;
  if (!refs) return;
  refs.panel.style.transition = 'none';
  settle();
  refs.panel.getBoundingClientRect(); // commit, so the move itself is not animated
  refs.panel.style.transition = '';
}

/** A handle the panel is dragged by. Four pixels of travel make a press a drag. */
function movable(handle: HTMLElement): void {
  let start: { px: number; py: number; x: number; y: number } | null = null;
  handle.addEventListener('pointerdown', (e) => {
    const button = (e.target as Element).closest('button');
    if (e.button !== 0 || (button !== null && button !== handle)) return;
    // Without this the browser starts a drag of its own on whatever the page has under
    // the place the press began (a link, an image) once Tripwire has moved off it, and
    // cancels the pointer. Found by the browser test, over the Demo Shop's cart link.
    e.preventDefault();
    start = { px: e.clientX, py: e.clientY, ...drawn };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!start || !refs) return;
    const dx = e.clientX - start.px;
    const dy = e.clientY - start.py;
    if (!refs.panel.classList.contains('drag')) {
      if (Math.hypot(dx, dy) < 4) return;
      refs.panel.classList.add('drag');
    }
    home = { x: start.x + dx, y: start.y + dy };
    settle();
  });
  const end = (): void => {
    start = null;
    if (!refs?.panel.classList.contains('drag')) return;
    refs.panel.classList.remove('drag');
    dragged = true;
    window.setTimeout(() => {
      dragged = false;
    }, 0);
    callbacks?.moved(home);
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

/** Removes everything at once: no animation, no listeners, no timers left. */
function removeNow(): void {
  clearTimers();
  window.removeEventListener('resize', settle);
  document.removeEventListener('keydown', onDocumentKey, true);
  refs?.host.remove();
  refs = null;
  rows.clear();
  shownScore = null;
}

/** Slides the panel out (200 ms, faster than it came in), then removes it. */
export function unmountPanel(): void {
  if (!refs) return;
  const { host, panel } = refs;
  stopKeep?.();
  stopKeep = null;
  const hadFocus = document.activeElement === host;
  clearTimers();
  window.removeEventListener('resize', settle);
  document.removeEventListener('keydown', onDocumentKey, true);
  panel.classList.remove('live');
  panel.classList.add('exit');
  refs = null;
  rows.clear();
  shownScore = null;
  callbacks = null;
  window.setTimeout(() => host.remove(), (reducedMotion() ? MS.fast : MS.base) + 10);
  if (hadFocus && returnFocus instanceof HTMLElement && returnFocus.isConnected) {
    returnFocus.focus({ preventScroll: true });
  }
  returnFocus = null;
}

// ── States ──────────────────────────────────────────────────────────────────

function placeholder(): HTMLElement {
  const ph = document.createElement('div');
  ph.className = 'ph';
  ph.setAttribute('aria-hidden', 'true');
  ph.innerHTML =
    '<span class="dot"></span><span class="lines"><span class="bar short"></span><span class="bar long"></span><span class="bar mid"></span></span>';
  return ph;
}

/** Skeletons still standing (not those blurring away). */
function standingPlaceholders(): HTMLElement[] {
  return refs ? Array.from(refs.group.querySelectorAll<HTMLElement>('.ph:not(.leave)')) : [];
}

/** How many skeletons the latest render wants once its rows have arrived. */
let placeholderTarget = 0;

function setPlaceholders(count: number): void {
  if (!refs) return;
  const existing = standingPlaceholders();
  if (existing.length === count) return;
  existing.slice(count).forEach((ph) => ph.remove());
  for (let i = existing.length; i < count; i++) refs.group.appendChild(placeholder());
}

/** A skeleton gives way to its row: it lifts out of the flow over the row's place and
 *  blurs away while the row is revealed beneath it. */
function retirePlaceholder(ph: HTMLElement, animate: boolean, top: number): void {
  if (!animate) {
    ph.remove();
    return;
  }
  ph.style.top = `${String(top)}px`;
  ph.classList.add('leave');
  later(() => ph.remove(), MS.base);
}

// ── Motion helpers (Ember, 30 Nov 2026: Sir's ten motion rules) ──────────────

const swapTarget = new WeakMap<HTMLElement, string>();
const swapAnim = new WeakMap<HTMLElement, Animation>();
const BLUR_OUT: Keyframe[] = [
  { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
  { opacity: 0, filter: 'blur(3px)', transform: 'scale(0.96)' },
];
const BLUR_IN: Keyframe[] = [...BLUR_OUT].reverse();

/** Rule 3: a label that changes crossfades through a blur, old face out, new face in,
 *  so the eye reads one thing changing rather than two swapping. */
function swapText(el: HTMLElement, text: string, animate: boolean): void {
  if ((swapTarget.get(el) ?? el.textContent) === text) return;
  swapTarget.set(el, text);
  swapAnim.get(el)?.cancel();
  if (!animate || el.textContent === '') {
    el.textContent = text;
    if (animate) swapAnim.set(el, el.animate(BLUR_IN, { duration: MS.base, easing: EASE }));
    return;
  }
  const out = el.animate(BLUR_OUT, {
    duration: MS.fast,
    easing: 'cubic-bezier(0.4, 0, 1, 1)',
    fill: 'forwards',
  });
  swapAnim.set(el, out);
  out.onfinish = () => {
    el.textContent = swapTarget.get(el) ?? text;
    out.cancel();
    swapAnim.set(el, el.animate(BLUR_IN, { duration: MS.base, easing: EASE }));
  };
}

/** Rule 1: one pulse past full size and back, to say the scan has settled. */
function pulse(el: Element): void {
  el.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.06)', offset: 0.35 },
      { transform: 'scale(1)' },
    ],
    { duration: MS.spring, easing: EASE },
  );
}

/** UIScrollView's rubber band (from Sathey's zoomMath): past an edge the content gives
 *  less and less, never more than `dim`. */
export function rubber(over: number, dim: number): number {
  if (!over || !dim) return 0;
  return (1 - 1 / ((Math.abs(over) * 0.55) / dim + 1)) * dim * Math.sign(over);
}

const RUBBER_DIM = 56;
let rbOver = 0; // raw pull past the edge, in wheel pixels
let rbShown = 0; // what is on screen, in px
let rbVel = 0;
let rbRaf: number | null = null;
let rbRelease: number | null = null;

/** [Ember, 6 Dec 2026] The scroller being pulled: the main list, or a pane under More. */
let rbEl: HTMLElement | null = null;

function drawRubber(px: number): void {
  rbShown = px;
  (rbEl ?? refs?.scroll)?.style.setProperty('--rb', `${px.toFixed(2)}px`);
}

function stopRubber(): void {
  if (rbRaf !== null) cancelAnimationFrame(rbRaf);
  if (rbRelease !== null) clearTimeout(rbRelease);
  rbRaf = null;
  rbRelease = null;
}

/** Critically damped spring home (apple-web-ui: ratio 1, response 0.4 s), starting
 *  from what is on screen, with the velocity it already has. */
function springHome(): void {
  stopRubber();
  rbOver = 0;
  const k = ((2 * Math.PI) / 0.4) ** 2;
  const c = (4 * Math.PI * 1) / 0.4;
  let x = rbShown;
  let v = rbVel;
  let last = performance.now();
  const tick = (now: number): void => {
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      dt -= h;
      v += (-k * x - c * v) * h;
      x += v * h;
    }
    if (Math.abs(x) < 0.2 && Math.abs(v) < 4) {
      rbVel = 0;
      drawRubber(0);
      rbRaf = null;
      return;
    }
    drawRubber(x);
    rbRaf = requestAnimationFrame(tick);
  };
  rbRaf = requestAnimationFrame(tick);
}

function onWheel(e: WheelEvent): void {
  if (!refs || e.ctrlKey) return; // a pinch-zoom is the browser's
  const s = e.currentTarget as HTMLElement;
  if (rbEl !== s) {
    stopRubber();
    drawRubber(0); // the view changed mid-pull: the one left behind goes home
    rbOver = 0;
    rbEl = s;
  }
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  const max = s.scrollHeight - s.clientHeight;
  const pastTop = dy < 0 && s.scrollTop <= 0;
  const pastEnd = dy > 0 && s.scrollTop >= max - 1;
  if (rbOver === 0 && !pastTop && !pastEnd) return; // ordinary scrolling
  e.preventDefault(); // the page behind never scrolls through the panel
  if (reducedMotion()) return;
  const before = rbOver;
  rbOver -= dy;
  if (before !== 0 && Math.sign(rbOver) !== Math.sign(before)) rbOver = 0; // pushed back in
  stopRubber();
  const now = rubber(rbOver, RUBBER_DIM);
  rbVel = (now - rbShown) * 60;
  drawRubber(now);
  // The gesture (and its momentum) has ended: home from rest.
  rbRelease = window.setTimeout(() => {
    rbVel = 0;
    springHome();
  }, 90);
}

/** Arrow keys past the first or last row: a small give, then home (rule 4). */
function nudge(direction: 1 | -1): void {
  if (reducedMotion()) return;
  stopRubber();
  drawRubber(0);
  rbEl = null; // arrow keys move the main list
  rbVel = -direction * 340;
  springHome();
}

/** Rule 6: the row in focus stays, its siblings step back. */
function stage(id: string | null): void {
  if (!refs) return;
  for (const [key, row] of rows) row.classList.toggle('hot', key === id);
  refs.group.classList.toggle('staged', id !== null && rows.has(id));
}

export function renderScanning(): void {
  if (!refs) return;
  clearTimers();
  pillState.score = null;
  pillState.band = null;
  fillPill();
  for (const row of rows.values()) row.remove();
  rows.clear();
  shownScore = null;
  refs.ring.classList.add('waiting');
  refs.ring.removeAttribute('data-band');
  refs.ring.setAttribute('aria-label', 'Trust score pending');
  refs.arc.style.strokeDashoffset = RING_C.toFixed(2);
  setDigits(null, 0);
  swapText(refs.band, 'Scanning this page', false);
  swapText(refs.summary, 'Checking for pressure tactics', false);
  refs.calm.hidden = true;
  refs.more.hidden = true;
  refs.group.hidden = false;
  renderDeals([]);
  renderTrackers([], false);
  renderReject(null);
  renderReviews([], null);
  renderBuyers(null);
  renderStated(undefined);
  renderTimers([]);
  renderJourney(null);
  renderSite(null);
  renderDefuse(0, false);
  renderSafety([], []);
  renderCharts(null);
  renderBrief(null, false);
  renderTodo([]);
  renderTodo([], 'find');
  syncSections(null, []);
  // A new scan applies the settings: "Rescan to apply" has been done.
  refs.moreView.classList.remove('changed');
  setVerdict('', false);
  setShowAll(false, false);
  setView('main');
  announced = '';
  refs.reportBtn.hidden = true;
  swapText(refs.credit, 'Checked by IBM Granite', false);
  refs.group.querySelectorAll('.leave').forEach((el) => el.remove());
  refs.group.classList.remove('staged');
  setPlaceholders(3);
}

function setScore(value: number): void {
  if (!refs) return;
  const v = Math.round(value);
  refs.arc.style.strokeDashoffset = (RING_C * (1 - v / 100)).toFixed(2);
}

let rollTimer: number | null = null;

/** [Ember] Rolls each reel straight to its digit (units first, 50 ms apart), so a
 *  number that does not change does not move. null clears the numeral. */
function setDigits(value: number | null, durationMs: number): void {
  if (!refs) return;
  const val = q(refs.numeral, '.val');
  const slots = q(refs.numeral, '.slots');
  const cells = Array.from(slots.children) as HTMLElement[];
  val.textContent = value === null ? '' : String(value);
  const str = value === null ? '' : String(value).padStart(3, ' ');
  if (rollTimer !== null) clearTimeout(rollTimer);
  slots.classList.toggle('rolling', durationMs > 0);
  cells.forEach((cell, i) => {
    const ch = str[i] ?? ' ';
    const reel = cell.firstElementChild as HTMLElement;
    reel.style.setProperty('--roll', `${String(durationMs)}ms`);
    reel.style.setProperty('--lag', durationMs > 0 ? `${String((2 - i) * 50)}ms` : '0ms');
    cell.style.transitionDuration = durationMs > 0 ? '' : '0ms';
    cell.classList.toggle('off', ch === ' ');
    if (ch !== ' ') reel.style.setProperty('--d', ch);
  });
  if (durationMs > 0) {
    rollTimer = window.setTimeout(() => {
      slots.classList.remove('rolling');
      rollTimer = null;
    }, durationMs + 120);
  }
}

/** [Ember] The ring wears the final band's colour from the first frame of the count,
 *  so it never reads green while the label already says "Some concerns". */
function setBand(score: number): void {
  refs?.ring.setAttribute(
    'data-band',
    score >= 80 ? 'straightforward' : score >= 50 ? 'some_pressure' : 'manipulative',
  );
}

/** Counts the score from what is shown to the target, in step with the reveal. */
function countTo(target: number, durationMs: number): void {
  if (!refs) return;
  if (countRaf !== null) cancelAnimationFrame(countRaf);
  countRaf = null;
  const from = shownScore ?? 100;
  shownScore = target;
  setBand(target);
  if (durationMs > 0 && q(refs.numeral, '.val').textContent === '') setDigits(from, 0);
  if (durationMs > 0) refs.numeral.getBoundingClientRect(); // commit the start before rolling
  setDigits(target, from === target ? 0 : durationMs);
  if (durationMs <= 0 || from === target) {
    setScore(target);
    return;
  }
  const start = performance.now();
  const tick = (now: number): void => {
    const t = Math.min(1, (now - start) / durationMs);
    const eased = 1 - (1 - t) ** 3;
    setScore(from + (target - from) * eased);
    countRaf = t < 1 ? requestAnimationFrame(tick) : null;
  };
  setScore(from);
  countRaf = requestAnimationFrame(tick);
}

type Source = 'measured' | 'granite' | 'device';
const SOURCE: Record<Source, { tag: string; said: string }> = {
  measured: { tag: 'Measured', said: 'measured on the page' },
  granite: { tag: 'Granite', said: 'judged by IBM Granite' },
  device: { tag: 'On device', said: "judged by this device's own rules" },
};

function rowLabel(f: Finding, n: number, total: number, src: Source): string {
  return `Finding ${String(n)} of ${String(total)}: ${f.title}, ${SOURCE[src].said}, ${CONFIDENCE_WORD[f.band].toLowerCase()} confidence. ${f.explanation}`;
}

function buildRow(f: Finding): HTMLButtonElement {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'row';
  row.dataset.id = f.id;
  row.innerHTML =
    '<span class="num" aria-hidden="true"></span><span class="main"><span class="head">' +
    `<span class="icon" aria-hidden="true">${icons[f.pattern]}</span>` +
    '<span class="title"></span><span class="src"></span><span class="conf"></span></span><span class="expl"></span><span class="note"></span></span>';
  row.addEventListener('click', () => callbacks?.activate(f.id));
  const on = (): void => {
    stage(f.id);
    callbacks?.hover(f.id);
  };
  const off = (): void => {
    stage(null);
    callbacks?.hover(null);
  };
  row.addEventListener('pointerenter', on);
  row.addEventListener('pointerleave', off);
  row.addEventListener('focus', on);
  row.addEventListener('blur', off);
  return row;
}

function fillRow(row: HTMLButtonElement, f: Finding, n: number, total: number, src: Source): void {
  const tag = q(row, '.src');
  tag.dataset.src = src;
  tag.textContent = SOURCE[src].tag;
  row.dataset.src = src;
  q(row, '.num').textContent = String(n).padStart(2, '0');
  q(row, '.title').textContent = f.title;
  const conf = q(row, '.conf');
  conf.textContent = CONFIDENCE_WORD[f.band];
  // Percentages stay in the tooltip (§7.7), with what a proof measured.
  const pct = `Confidence ${String(Math.round(f.confidence * 100))}%`;
  row.title = f.note ? `${f.note}\n${pct}` : pct;
  const expl = q(row, '.expl');
  expl.textContent = f.explanation;
  expl.dataset.by = src === 'granite' ? "Granite's reading" : "Tripwire's reading";
  // [Ember, 6 Dec 2026] The measurement is in sight as well as in the tooltip.
  q(row, '.note').textContent = f.note ?? '';
  row.classList.toggle('over', n > SHOWN_ROWS && !showAll);
  row.setAttribute('aria-label', rowLabel(f, n, total, src));
}

// ── The brief and "Show all" (Ember, 6 Dec 2026) ─────────────────────────────

/** Findings in sight before "Show all". */
const SHOWN_ROWS = 3;
let showAll = false;

/** Opens the list of findings in place, or closes it to the first three. The rows that
 *  come into sight are revealed by the same mask a new row uses (rules 2 and 5). */
function setShowAll(on: boolean, animate: boolean): void {
  showAll = on;
  if (!refs) return;
  order.forEach((id, i) => {
    const row = rows.get(id);
    if (!row || i < SHOWN_ROWS) return;
    const was = row.classList.contains('over');
    row.classList.toggle('over', !on);
    if (!on || !was || !animate || reducedMotion()) return;
    row.classList.add('enter');
    row.getBoundingClientRect(); // commit the start state
    row.classList.add('live');
    row.classList.remove('enter');
    later(() => row.classList.remove('live'), MS.spring);
  });
  syncAll();
}

function syncAll(): void {
  if (!refs) return;
  refs.all.hidden = order.length <= SHOWN_ROWS;
  refs.all.textContent = showAll ? 'Show fewer' : `Show all ${String(order.length)}`;
  refs.all.setAttribute('aria-expanded', String(showAll));
}

/** Each answer's mark is its channel of the trace in small: level, a swell, a burst. */
const mark = (d: string): string =>
  `<svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><path d="${d}"/></svg>`;
const BRIEF_GLYPH: Record<BriefRow['state'], string> = {
  clear: mark('M1 6h16'),
  note: mark('M1 6h3q5-8.5 10 0h3'),
  warning: mark('M1 6h2.5l3-5 3 10 3-7.5 2 2.5H17'),
};

const TRACE_W = 328;
const TRACE_Y = 26;
let traceKey = '';

/** One channel of the trace, from x0 to x1 along the baseline. */
function tracePath(state: BriefRow['state'], x0: number, x1: number): string {
  const c = (x0 + x1) / 2;
  const y = TRACE_Y;
  const at = (dx: number, py: number): string => `${(c + dx).toFixed(1)} ${String(py)}`;
  const mid =
    state === 'clear'
      ? ''
      : state === 'note'
        ? `H${(c - 10).toFixed(1)}Q${at(0, y - 17)} ${at(10, y)}`
        : `H${(c - 14).toFixed(1)}L${at(-9, 7)} ${at(-3, 41)} ${at(2, 14)} ${at(6, 32)} ${at(10, y)}`;
  return `M${x0.toFixed(1)} ${String(y)}${mid}H${x1.toFixed(1)}`;
}

/** The trace across the face. `null`: the page is being read (a level line and a
 *  running pulse). An empty list puts the strip away. Redrawn only when a channel's
 *  state changes; on a new result it is drawn from left to right (a mask, rule 5). */
function renderTrace(list: BriefRow[] | null, animate: boolean): void {
  if (!refs) return;
  const strip = refs.strip;
  const key = list === null ? 'reading' : list.map((b) => `${b.key}:${b.state}`).join(' ');
  if (key === traceKey) return;
  traceKey = key;
  strip.hidden = key === '';
  strip.classList.toggle('reading', list === null);
  const svg = q(strip, '.trace');
  const labels = q(strip, '.strip-labels');
  if (list === null) {
    svg.innerHTML = `<path class="t-idle" d="M0 ${String(TRACE_Y)}H${String(TRACE_W)}"/>`;
    labels.replaceChildren();
    return;
  }
  const w = TRACE_W / Math.max(1, list.length);
  svg.innerHTML = list
    .map(
      (b, i) =>
        `<path class="t-${b.state}" pathLength="1" d="${tracePath(b.state, i * w, (i + 1) * w)}"/>`,
    )
    .join('');
  labels.replaceChildren(
    ...list.map((b) => {
      const span = document.createElement('span');
      span.dataset.state = b.state;
      span.textContent = b.label;
      return span;
    }),
  );
  if (!animate) return;
  svg.querySelectorAll('path').forEach((path, i) => {
    path.animate(
      [
        { strokeDasharray: '1', strokeDashoffset: 1 },
        { strokeDasharray: '1', strokeDashoffset: 0 },
      ],
      { duration: MS.fast, delay: i * MS.fast, easing: 'linear', fill: 'backwards' },
    );
  });
}

/** The verdict sentence. It arrives at once; when Granite's own sentence replaces the
 *  device's, the two crossfade (rule 3). `null` puts the line away (no result). */
function setVerdict(text: string | null, animate: boolean): void {
  if (!refs) return;
  const el = refs.verdictLine;
  el.hidden = text === null;
  swapText(el, text ?? '', animate && text !== '' && el.textContent !== '');
}

const CHEVRON =
  '<svg class="b-go" width="6" height="10" viewBox="0 0 6 10" fill="none" aria-hidden="true"><path d="M1 1l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const briefRows = new Map<BriefRow['key'], HTMLButtonElement>();

/** The brief's rows, keyed and updated in place: when only a line changes (Granite
 *  answered, Reject was pressed) nothing is rebuilt, so nothing flickers. `null` shows
 *  three skeletons while the page is read. */
/** The points to check before paying. Text only, set as text: never markup. */
/** [Ember, 8 Dec 2026] "Still there?": the seconds left before Tripwire closes itself,
 *  or null when the buyer moved or pressed Stay. Said once to a screen reader. */
export function showStay(seconds: number | null): void {
  if (!refs) return;
  const box = q(refs.panel, '.stay');
  const on = seconds !== null;
  if (on && !box.classList.contains('on')) {
    // [Ember, 8 Dec 2026] As its capsule Tripwire cannot ask: it opens, quietly, so the
    // question is seen and Stay can be pressed.
    expand({ quiet: true });
    box.style.setProperty('--stay', `${String(seconds)}s`);
    q(box, '.stay-sr').textContent =
      `Still there? Tripwire closes in ${String(seconds)} seconds. Press Stay to keep it open.`;
  }
  if (!on) q(box, '.stay-sr').textContent = '';
  else q(box, '.stay-n').textContent = String(seconds);
  box.classList.toggle('on', on);
}

const MORE_SEC: Record<string, string> = { pressure: 'proof' };

function renderTodo(points: Point[], which: 'todo' | 'find' = 'todo'): void {
  if (!refs) return;
  const box = which === 'todo' ? refs.todo : refs.find;
  box.hidden = points.length === 0;
  q(box, '.todo-list').replaceChildren(
    ...points.map((p) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'todo-btn';
      const text = document.createElement('span');
      text.textContent = p.text;
      btn.append(text);
      btn.insertAdjacentHTML('beforeend', CHEVRON);
      btn.addEventListener('click', () => {
        if (p.go.startsWith('more:')) openMore(MORE_SEC[p.go.slice(5)] ?? p.go.slice(5));
        else callbacks?.activate(p.go);
      });
      li.append(btn);
      return li;
    }),
  );
}

function renderBrief(list: BriefRow[] | null, animate: boolean): void {
  if (!refs) return;
  const box = refs.brief;
  if (list === null) {
    briefRows.clear();
    box.innerHTML =
      '<div class="ph b-ph" aria-hidden="true"><span class="dot"></span><span class="bar short"></span><span class="bar long"></span></div>'.repeat(
        3,
      );
    box.hidden = false;
    renderTrace(null, false);
    return;
  }
  box.querySelectorAll('.b-ph').forEach((ph) => ph.remove());
  const wanted = new Set(list.map((b) => b.key));
  for (const [key, btn] of briefRows) {
    if (wanted.has(key)) continue;
    briefRows.delete(key);
    btn.parentElement?.remove();
  }
  list.forEach((b, i) => {
    let btn = briefRows.get(b.key);
    const fresh = !btn;
    if (!btn) {
      const item = document.createElement('div');
      item.setAttribute('role', 'listitem');
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'brief-row';
      btn.dataset.key = b.key;
      btn.innerHTML = `<span class="b-glyph" aria-hidden="true"></span><span class="b-label"></span><span class="b-line"></span>${CHEVRON}`;
      q(btn, '.b-label').textContent = b.label;
      // Pressure's detail is the proof behind the score.
      btn.addEventListener('click', () => {
        openMore(b.key === 'pressure' ? 'proof' : b.key);
      });
      item.appendChild(btn);
      briefRows.set(b.key, btn);
    }
    const item = btn.parentElement;
    if (item && box.children[i] !== item) box.insertBefore(item, box.children[i] ?? null);
    if (btn.dataset.state !== b.state) {
      btn.dataset.state = b.state;
      q(btn, '.b-glyph').innerHTML = BRIEF_GLYPH[b.state];
      // New rows follow the trace in, one after the next; a replay arrives still (rule 7).
      if (animate && fresh)
        btn.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: MS.base,
          delay: 120 + i * 70,
          fill: 'backwards',
        });
    }
    swapText(q(btn, '.b-line'), b.line, animate && btn.title !== '');
    btn.title = b.line;
    btn.setAttribute('aria-label', `${b.label}, ${b.state}: ${b.line}`);
  });
  box.hidden = list.length === 0;
  renderTrace(list, animate);
}

let dealKey = '';

/** [Ember, 30 Nov 2026] The deal maths section: one cell per offer, the offer as the
 *  site wrote it and, beneath, what it really costs. Rebuilt only when it changes. */
function renderDeals(deals: DealView[]): void {
  if (!refs) return;
  const key = deals.map((d) => `${d.id}|${d.maths}`).join('\n');
  if (key === dealKey) return;
  dealKey = key;
  refs.deals.replaceChildren();
  refs.sect.hidden = deals.length === 0;
  refs.deals.hidden = deals.length === 0;
  for (const d of deals) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'row deal';
    row.dataset.id = d.id;
    row.innerHTML =
      `<span class="icon" aria-hidden="true">${icons.price_bait}</span>` +
      '<span class="main"><span class="head"><span class="title"></span></span><span class="expl"></span></span>';
    q(row, '.title').textContent = d.text;
    q(row, '.expl').textContent = d.maths;
    row.title = d.text;
    row.setAttribute('aria-label', `Deal: ${d.text}. ${d.maths}`);
    row.addEventListener('click', () => callbacks?.activate(d.id));
    refs.deals.appendChild(row);
  }
}

let trackerKey = '';

/** [Ember, 1 Dec 2026] Who is watching: one cell per company, what that kind of
 *  tracker does beneath. Plain list items; nothing to press. */
function renderTrackers(trackers: Tracker[], beforeConsent: boolean): void {
  if (!refs) return;
  const key = `${trackers.map((t) => `${t.company}|${t.kind}`).join('\n')}|${String(beforeConsent)}`;
  if (key === trackerKey) return;
  trackerKey = key;
  refs.trackers.replaceChildren();
  const none = trackers.length === 0;
  refs.trackers.hidden = none;
  refs.trkFoot.hidden = none || !beforeConsent;
  for (const t of trackers) {
    const row = document.createElement('div');
    row.className = 'row tracker';
    row.setAttribute('role', 'listitem');
    row.innerHTML =
      `<span class="icon" aria-hidden="true">${icons.tracker}</span>` +
      '<span class="main"><span class="head"><span class="title"></span></span><span class="expl"></span></span>';
    q(row, '.title').textContent = t.company;
    q(row, '.expl').textContent = t.forced
      ? 'Opens adverts in new windows when you click'
      : KIND_LINE[t.kind];
    row.title = t.host;
    refs.trackers.appendChild(row);
  }
}

let timerKey = '';

/** [Ember, 1 Dec 2026] The countdown check: what Tripwire measured on each timer.
 *  A row takes the shopper to the countdown. */
function renderTimers(timers: TimerView[]): void {
  if (!refs) return;
  const key = timers.map((t) => `${t.id}|${t.state}|${t.line}`).join('\n');
  if (key === timerKey) return;
  timerKey = key;
  refs.timers.replaceChildren();
  refs.timHead.hidden = timers.length === 0;
  refs.timers.hidden = timers.length === 0;
  for (const t of timers) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'row timer';
    row.dataset.id = t.id;
    row.dataset.state = t.state;
    const tone = t.state === 'honest' ? ' ok' : t.state === 'first' ? '' : ' hit';
    row.innerHTML =
      `<span class="icon${tone}" aria-hidden="true">${icons.fake_urgency}</span>` +
      '<span class="main"><span class="head"><span class="title"></span><span class="reading"></span></span><span class="expl"></span></span>';
    q(row, '.title').textContent = t.title;
    q(row, '.reading').textContent = t.reading;
    q(row, '.expl').textContent = t.line;
    row.setAttribute('aria-label', `Countdown ${t.reading}: ${t.title}. ${t.line}`);
    row.addEventListener('click', () => callbacks?.activate(t.id));
    refs.timers.appendChild(row);
  }
}

let journeyKey = '';

const money = (v: number, symbol: string): string => `${symbol}${v.toFixed(2)}`;

/** [Ember, 1 Dec 2026] The price journey: the price at each step as columns, then each
 *  line added on top, the ones first shown at this step marked as new. */
function renderJourney(j: JourneyView | null): void {
  if (!refs) return;
  const key = j ? JSON.stringify(j) : '';
  if (key === journeyKey) return;
  journeyKey = key;
  const r = refs;
  r.jrnHead.hidden = !j;
  r.jrn.replaceChildren();
  r.jrn.hidden = !j || j.added.length === 0;
  if (!j) {
    setChart(r.jrnChart, '');
    return;
  }
  const first = j.steps[0];
  const pct = Math.round(j.share * 100);
  const said =
    j.rise > 0.005 && first
      ? `Up ${money(j.rise, j.symbol)} (${String(pct)}%) from the ${money(first.amount, j.symbol)} on the product page.`
      : 'The total still matches the price on the product page.';
  setChart(
    r.jrnChart,
    columnChart(
      j.steps.map((st, i) => ({
        label: st.label,
        value: st.amount,
        shown: money(st.amount, j.symbol),
        title: `${st.label}: ${money(st.amount, j.symbol)}`,
        slot: i === j.steps.length - 1 && j.rise > 0.005 ? 2 : 1,
      })),
      'The price at each step of this purchase',
      moneyTick(j.symbol),
    ) + `<p class="ch-note">${said.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`,
  );
  for (const a of j.added) {
    const row = document.createElement('div');
    row.className = 'row jrow';
    row.setAttribute('role', 'listitem');
    row.innerHTML =
      `<span class="icon${a.isNew ? ' hit' : ''}" aria-hidden="true">${icons.hidden_costs}</span>` +
      '<span class="main"><span class="head"><span class="title"></span><span class="amt"></span></span><span class="expl"></span></span>';
    q(row, '.title').textContent = a.label;
    q(row, '.amt').textContent = `+${money(a.amount, j.symbol)}`;
    q(row, '.expl').textContent = a.isNew
      ? a.fee
        ? 'A fee shown for the first time at this step.'
        : 'First shown at this step.'
      : 'Shown before this step too.';
    r.jrn.appendChild(row);
  }
}

/** [Ember, 1 Dec 2026] The site's trust score across the shopper's visits. */
function renderSite(site: SiteTrend | null): void {
  if (!refs) return;
  const r = refs;
  r.siteHead.hidden = !site;
  if (!site) {
    setChart(r.siteChart, '');
    return;
  }
  const n = site.visits.length;
  const last = site.visits[n - 1];
  const note =
    `${String(n)} checks since ${formatDay(site.since)}. ` +
    `Lowest ${String(site.low)}, average ${String(site.average)}.`;
  setChart(
    r.siteChart,
    trendChart(
      site.visits.map((v, i) => ({
        value: v.s,
        shown: String(v.s),
        title: `${formatDay(v.t)}${v.p && v.p !== '/' ? `, ${v.p}` : ''}: trust score ${String(v.s)}${i === n - 1 ? ' (this check)' : ''}`,
      })),
      'Trust score on each check of this site',
      formatDay(site.since),
      last ? 'Now' : '',
    ) + `<p class="ch-note">${note}</p>`,
  );
}

let safetyKey = '';

const LEVEL_WORD: Record<SafetyView['level'], string> = {
  warning: 'Warning',
  caution: 'Caution',
  info: 'Note',
  ok: 'Good',
};

/** [Ember, 1 Dec 2026] The site and payment check: one row per fact, warnings first.
 *  A row that points at the page takes the shopper there; the rest are facts. */
function renderSafety(notes: SafetyView[], lookups: LookupLink[]): void {
  if (!refs) return;
  const key = `${notes.map((n) => `${n.id}|${n.title}|${String(n.count)}`).join('\n')}|${lookups.map((l) => l.href).join(' ')}`;
  if (key === safetyKey) return;
  safetyKey = key;
  const r = refs;
  r.safety.replaceChildren();
  r.safety.hidden = notes.length === 0;
  for (const n of notes) {
    const row = document.createElement(n.count > 0 ? 'button' : 'div');
    if (row instanceof HTMLButtonElement) row.type = 'button';
    row.className = n.count > 0 ? 'row safe' : 'row safe fact';
    row.dataset.id = n.id;
    row.dataset.level = n.level;
    const icon =
      n.kind === 'pay' && n.level !== 'ok'
        ? icons.card
        : n.kind === 'price'
          ? icons.history
          : n.level === 'ok'
            ? icons.shieldOk
            : n.level === 'info'
              ? icons.info
              : icons.shieldAlert;
    row.innerHTML =
      `<span class="icon" aria-hidden="true">${icon}</span>` +
      '<span class="main"><span class="head"><span class="title"></span><span class="conf"></span></span><span class="expl"></span></span>';
    q(row, '.title').textContent = n.title;
    q(row, '.expl').textContent = n.line;
    q(row, '.conf').textContent = LEVEL_WORD[n.level];
    const where = n.count > 0 ? ' Shows it on the page.' : '';
    row.setAttribute('aria-label', `${LEVEL_WORD[n.level]}: ${n.title}. ${n.line}${where}`);
    if (n.count > 0) row.addEventListener('click', () => callbacks?.activate(n.id));
    else row.setAttribute('role', 'note');
    r.safety.appendChild(row);
  }
  r.lookups.querySelectorAll('a').forEach((a) => a.remove());
  r.lookups.hidden = lookups.length === 0;
  for (const l of lookups) {
    const a = document.createElement('a');
    a.href = l.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = l.label;
    a.setAttribute('aria-label', `${l.label} (opens a new tab)`);
    r.lookups.appendChild(a);
  }
}

/** [Ember, 1 Dec 2026] Brings the site check into view (from the card-box reminder). */
export function revealSafety(): void {
  if (!refs || q(refs.moreView, 'details[data-sec="site"]').hidden) return;
  openMore('site');
}

/** [Ember, 1 Dec 2026] The Defuse button: how many tricks it would cover, or that it has. */
function renderDefuse(count: number, on: boolean): void {
  if (!refs) return;
  const b = refs.defuse;
  b.hidden = count === 0;
  b.setAttribute('aria-pressed', String(on));
  q(b, '.d-label').textContent = on
    ? 'Show the page as it was'
    : `Defuse ${plural(count, 'pressure trick', 'pressure tricks')}`;
}

let rejectKey = '';
let announced = '';

/** [Ember, 1 Dec 2026] "After you pressed Reject": watching, then what loaded. */
function renderReject(view: RejectView | null): void {
  if (!refs) return;
  const key = view
    ? `${view.state}|${view.trackers.map((t) => `${t.company}|${t.kind}|${String(t.afterMs)}`).join(',')}|${String(view.skipped)}`
    : '';
  if (key === rejectKey) return;
  rejectKey = key;
  const r = refs;
  r.reject.replaceChildren();
  r.rejHead.hidden = view === null;
  r.reject.hidden = view === null;
  r.rejFoot.hidden = view === null;
  if (!view) return;

  const cell = (
    iconClass: string,
    icon: string,
    title: string,
    line: string,
    extra = '',
  ): HTMLElement => {
    const row = document.createElement('div');
    row.className = `row rej ${extra}`.trim();
    row.setAttribute('role', 'listitem');
    row.innerHTML =
      `<span class="icon ${iconClass}" aria-hidden="true">${icon}</span>` +
      '<span class="main"><span class="head"><span class="title"></span></span><span class="expl"></span></span>';
    q(row, '.title').textContent = title;
    q(row, '.expl').textContent = line;
    return row;
  };
  for (const t of view.trackers) {
    const secs = (t.afterMs / 1000).toFixed(1);
    r.reject.appendChild(
      cell(
        'hit',
        icons.tracker,
        t.company,
        `${KIND_SHORT[t.kind]}: contacted ${secs} s after you pressed Reject.`,
      ),
    );
  }
  if (view.state === 'watching') {
    r.reject.appendChild(
      cell('', icons.reject, 'Watching what loads', 'For a few seconds after your click.', 'watch'),
    );
  } else if (view.trackers.length === 0) {
    r.reject.appendChild(
      cell(
        'ok',
        icons.reject,
        'Nothing loaded',
        'No advertising, analytics or recording service was contacted after you pressed Reject.',
      ),
    );
  }
  const skipped =
    view.skipped > 0
      ? ` ${plural(view.skipped, 'Google Consent Mode ping', 'Google Consent Mode pings')} that said you refused ${view.skipped === 1 ? 'was' : 'were'} not counted.`
      : '';
  r.rejFoot.textContent = `Tripwire lists what loaded, not whether it was allowed: some services may run without consent.${skipped}`;
  if (view.state === 'done') {
    r.live.textContent =
      view.trackers.length === 0
        ? 'After you pressed Reject, no trackers loaded.'
        : `After you pressed Reject, ${plural(view.trackers.length, 'tracker', 'trackers')} loaded.`;
  }
}

let reviewKey = '';

/** [Ember, 1 Dec 2026] The review check: one row per measured fact; a click takes the
 *  shopper to the reviews it is about, one by one. */
function renderReviews(notes: ReviewView[], source: string | null): void {
  if (!refs) return;
  const key = `${notes.map((n) => `${n.id}|${n.title}`).join('\n')}|${source ?? ''}`;
  if (key === reviewKey) return;
  reviewKey = key;
  const r = refs;
  r.reviews.replaceChildren();
  const none = notes.length === 0 && source === null;
  r.reviews.hidden = notes.length === 0;
  r.revFoot.hidden = none;
  for (const n of notes) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'row review';
    row.dataset.id = n.id;
    row.innerHTML =
      `<span class="icon" aria-hidden="true">${icons.review}</span>` +
      '<span class="main"><span class="head"><span class="title"></span><span class="conf"></span></span><span class="expl"></span></span>';
    q(row, '.title').textContent = n.title;
    q(row, '.expl').textContent = n.line;
    q(row, '.conf').textContent = n.count > 1 ? `View ${String(n.count)}` : 'View';
    row.setAttribute('aria-label', `Review check: ${n.title}. ${n.line} Shows it on the page.`);
    row.addEventListener('click', () => callbacks?.activate(n.id));
    r.reviews.appendChild(row);
  }
  const host = source ? `Reviews on this page come from ${source}. ` : '';
  r.revFoot.textContent =
    notes.length === 0
      ? `${host}Nothing unusual that Tripwire could measure.`
      : `${host}Tripwire can't tell whether any single review is genuine; these are the facts it could measure.`;
}

/** Shows which of a note's places the page is now showing, e.g. "2 of 3". */
export function setReviewStep(id: string, step: number, count: number): void {
  const row = refs?.moreView.querySelector<HTMLElement>(
    `:is(.reviews, .dlv, .stated) [data-id="${CSS.escape(id)}"] .conf`,
  );
  if (row) row.textContent = count > 1 ? `${String(step)} of ${String(count)}` : 'Shown';
}

let statedKey = '';

/** [Ember, 6 Dec 2026] What the page itself states on delivery and returns: a row for
 *  each part found, which goes to the place that states it. */
function renderStated(view: PanelView['delivery']): void {
  if (!refs) return;
  const key = JSON.stringify(view ?? null);
  if (key === statedKey) return;
  statedKey = key;
  const head = q(refs.moreView, '.stated-h');
  const list = q(refs.moreView, '.stated');
  const gap = q(refs.moreView, '.dlv-gap');
  const stated = view?.stated ?? [];
  head.hidden = list.hidden = stated.length === 0;
  gap.hidden = !view?.gap;
  gap.textContent = view?.gap ?? '';
  list.replaceChildren();
  for (const f of stated) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'row stated-row';
    btn.dataset.id = f.id;
    btn.setAttribute('role', 'listitem');
    btn.innerHTML =
      `<span class="icon" aria-hidden="true">${icons.info}</span>` +
      '<span class="main"><span class="head"><span class="title"></span><span class="conf">View</span></span><span class="expl"></span></span>';
    q(btn, '.title').textContent = f.line;
    q(btn, '.expl').textContent = f.label;
    btn.setAttribute('aria-label', `${f.label}: the page states ${f.line}. Shows it on the page.`);
    btn.addEventListener('click', () => callbacks?.activate(f.id));
    list.appendChild(btn);
  }
}

let buyersKey = '';

/** [Ember, 6 Dec 2026] How past buyers' deliveries went, under Delivery: a bar for each
 *  outcome the reviews report, the times they state, and one of their own sentences for
 *  each. A press visits the reviews. */
function renderBuyers(view: BuyersView | null): void {
  if (!refs) return;
  const key = JSON.stringify(view);
  if (key === buyersKey) return;
  buyersKey = key;
  const more = refs.moreView;
  const chart = q(more, '.dlv-chart');
  const list = q(more, '.dlv');
  const foot = q(more, '.dlv-foot');
  const sorted = view?.delivery ?? [];
  for (const el of [q(more, '.dlv-h'), chart, list, foot]) el.hidden = sorted.length === 0;
  list.replaceChildren();
  if (!view || sorted.length === 0) return;
  chart.innerHTML =
    barChart(
      sorted.map((d) => ({
        label: d.label,
        value: d.count,
        shown: String(d.count),
        title: `${d.label}: ${plural(d.count, 'review', 'reviews')}`,
      })),
      'How past deliveries went',
    ) + (view.times ? `<p class="ch-note">${view.times}</p>` : '');
  chart.querySelectorAll<HTMLElement>('.ch-row').forEach((li, i) => {
    li.dataset.outcome = sorted[i]?.id.slice(4) ?? '';
  });
  for (const d of sorted) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'row buyer';
    btn.dataset.id = d.id;
    btn.setAttribute('role', 'listitem');
    btn.innerHTML =
      `<span class="icon" aria-hidden="true">${icons.review}</span>` +
      '<span class="main"><span class="head"><span class="title"></span><span class="conf"></span></span><span class="expl"></span></span>';
    q(btn, '.title').textContent = d.label;
    q(btn, '.conf').textContent = d.count > 1 ? `View ${String(d.count)}` : 'View';
    q(btn, '.expl').textContent = d.quote ? `“${d.quote}”` : '';
    btn.setAttribute(
      'aria-label',
      `Delivery: ${d.label}. A buyer wrote: ${d.quote} Shows it on the page.`,
    );
    btn.addEventListener('click', () => callbacks?.activate(d.id));
    list.appendChild(btn);
  }
  foot.textContent = `Sorted from ${String(view.mention)} of ${String(view.total)} reviews on this page that mention delivery, by IBM Granite.`;
}

// ── Views (Ember, 6 Dec 2026) ───────────────────────────────────────────────

function setView(next: View): void {
  currentView = next;
  if (refs) refs.panel.dataset.view = next;
}

/** A view arriving: through the blur the report sheet has always used; under Reduce
 *  Motion a plain 150 ms fade, with no transform. */
function viewIn(el: HTMLElement): void {
  if (reducedMotion()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MS.fast });
  else el.animate(BLUR_IN, { duration: MS.base, easing: EASE });
}

function selectTab(tab: MoreTab, focus: boolean): void {
  if (!refs) return;
  refs.seg.style.setProperty('--i', tab === 'page' ? '0' : '1');
  for (const btn of refs.seg.querySelectorAll<HTMLElement>('[role="tab"]')) {
    const on = btn.dataset.tab === tab;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
    if (on && focus) btn.focus({ preventScroll: true });
  }
  for (const body of refs.moreView.querySelectorAll<HTMLElement>('.more-body'))
    body.hidden = body.dataset.tab !== tab;
  // [Ember, 6 Dec 2026] The settings are built the first time the tab is opened. A
  // changed check says what it takes to apply it: the page was scanned with the old one.
  const pane = q(refs.moreView, '.more-body[data-tab="settings"]');
  if (tab !== 'settings' || pane.dataset.built) return;
  pane.dataset.built = 'true';
  const more = refs.moreView;
  void renderSettings(pane, () => {
    more.classList.add('changed');
  });
}

/** The brief row each section answers to: its line is the section's line. */
const SEC_ROW: Record<string, BriefRow['key']> = {
  site: 'site',
  price: 'price',
  reviews: 'reviews',
  delivery: 'delivery',
  trackers: 'trackers',
  proof: 'pressure',
};
const secsSet = new Set<string>();

/** [Ember, 6 Dec 2026] The sections under More follow the result: one with nothing in
 *  it is put away; its count and line come from what the brief used; and one whose
 *  answer is a warning starts open, once per scan, so the buyer's own opening and
 *  closing stand. `null`: no result (scanning, blocked, failed), everything closed. */
function syncSections(view: PanelView | null, brief: BriefRow[]): void {
  if (!refs) return;
  if (!view) secsSet.clear();
  const counts: Record<string, number> = {
    site: view?.safety?.length ?? 0,
    price: view?.deals?.length ?? 0,
    reviews: view?.reviews?.length ?? 0,
    delivery: (view?.buyers?.mention ?? 0) + (view?.delivery?.stated.length ?? 0),
    trackers: view?.trackers?.length ?? 0,
  };
  let any = false;
  for (const el of refs.moreView.querySelectorAll<HTMLDetailsElement>('details.sec')) {
    const id = el.dataset.sec ?? '';
    el.hidden = [...q(el, '.sec-body').children].every((c) => (c as HTMLElement).hidden);
    if (!view) el.open = false;
    if (el.hidden || !view) continue;
    any = true;
    const row = brief.find((b) => b.key === SEC_ROW[id]);
    const n = counts[id] ?? 0;
    q(el, '.sec-count').textContent = n > 0 ? String(n) : '';
    q(el, '.sec-line').textContent =
      id === 'proof'
        ? `How the score of ${String(view.trustScore)} was reached`
        : (row?.line ?? '');
    if (view.waiting || secsSet.has(id)) continue;
    secsSet.add(id);
    if (row?.state === 'warning') el.open = true;
  }
  q(refs.moreView, '.more-empty').hidden = any;
}

/** Opens More on "This page"; with a section's `data-sec`, opens and shows that one. */
export function openMore(section?: string): void {
  if (!refs) return;
  const r = refs;
  if (currentView !== 'more') {
    const active = (r.panel.getRootNode() as ShadowRoot).activeElement;
    moreOpener = active instanceof HTMLElement && active !== r.panel ? active : r.moreBtn;
    setView('more');
    viewIn(r.moreView);
  }
  selectTab('page', false);
  r.moreBack.focus({ preventScroll: true });
  if (section === undefined) return;
  const sec = r.moreView.querySelector<HTMLDetailsElement>(
    `details[data-sec="${CSS.escape(section)}"]`,
  );
  if (!sec) return;
  // [Ember, 6 Dec 2026] Opened whole, not grown: while a section is still growing the
  // pane cannot scroll far enough, and the section asked for was left below the fold.
  // The view itself is arriving, so there is no jump to see.
  sec.classList.add('now');
  sec.open = true;
  sec.scrollIntoView({ block: 'start' });
  requestAnimationFrame(() => sec.classList.remove('now'));
}

/** Back to the first view; focus returns to the control that opened More. */
export function closeMore(): void {
  if (!refs || currentView !== 'more') return;
  setView('main');
  viewIn(refs.scroll);
  (moreOpener?.isConnected ? moreOpener : refs.moreBtn).focus({ preventScroll: true });
  moreOpener = null;
}

/** [Ember, 1 Dec 2026] The report sheet: it replaces the body; Back returns. */
export function renderReport(view: ReportView): void {
  if (!refs) return;
  const r = refs;
  const opening = currentView !== 'report';
  setView('report');
  const writing = view.phase === 'writing';
  r.doc.classList.toggle('writing', writing);
  if (writing) r.doc.textContent = 'IBM Granite is writing the summary…';
  else if (view.html !== null) r.doc.innerHTML = view.html; // reportBody escapes every piece of text
  r.copy.disabled = writing;
  r.save.disabled = writing;
  r.save.textContent = view.picture ? 'Save with screenshot' : 'Save report';
  const okMark = q(r.sheetStatus, '.ok-mark');
  okMark.toggleAttribute('hidden', view.toastOk !== true); // an SVG has no .hidden property
  if (view.toastOk) {
    // Restart the draw for each new success.
    okMark.replaceWith(okMark.cloneNode(true));
  }
  q(r.sheetStatus, '.status-text').textContent =
    view.toast ??
    (writing
      ? 'Only the facts Tripwire measured are sent to Granite, never the page address.'
      : view.byGranite
        ? 'Summary written by IBM Granite from the facts below. Read it before you send it.'
        : 'Granite was not available, so the summary was written on this device.');
  if (opening) {
    viewIn(r.sheet);
    q(r.sheet, '.back').focus({ preventScroll: true });
  }
}

/** Back to the findings. */
export function closeReport(): void {
  if (!refs || currentView !== 'report') return;
  const r = refs;
  setView('main');
  viewIn(r.scroll);
  r.reportBtn.focus({ preventScroll: true });
}

/** [Ember, 1 Dec 2026] A block or error page: nothing to check, so no score. */
export function renderBlocked(): void {
  if (!refs) return;
  setView('main');
  setRescan('idle');
  clearTimers();
  for (const row of rows.values()) row.remove();
  rows.clear();
  setPlaceholders(0);
  refs.ring.classList.remove('waiting');
  refs.ring.removeAttribute('data-band');
  refs.ring.setAttribute('aria-label', 'No trust score: this page could not be checked');
  refs.arc.style.strokeDashoffset = RING_C.toFixed(2);
  setDigits(null, 0);
  swapText(refs.band, 'Not checked', false);
  swapText(refs.summary, 'No score for this page', false);
  refs.group.querySelectorAll('.leave').forEach((el) => el.remove());
  refs.group.hidden = true;
  renderDeals([]);
  renderTrackers([], false);
  renderReject(null);
  renderReviews([], null);
  renderBuyers(null);
  renderStated(undefined);
  renderTimers([]);
  renderJourney(null);
  renderSite(null);
  renderDefuse(0, false);
  renderSafety([], []);
  renderCharts(null);
  renderBrief([], false);
  renderTodo([]);
  renderTodo([], 'find');
  syncSections(null, []);
  setVerdict(null, false);
  setShowAll(false, false);
  refs.reportBtn.hidden = true;
  refs.more.hidden = true;
  refs.calm.hidden = false;
  refs.calm.classList.add('error');
  refs.calm.classList.remove('held');
  delete refs.calm.dataset.kind;
  refs.calm.innerHTML = `${NOTICE}<p></p>`;
  q(refs.calm, 'p').textContent =
    'This looks like a block or error page, not the shop itself, so there is nothing to score. Open the page normally, then scan again.';
  swapText(refs.credit, 'Nothing was sent to Granite', false);
  refs.live.textContent = 'This page could not be checked: it looks like a block or error page.';
}

function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/** Puts every placed row in page order (rows not yet revealed are skipped). */
function orderRows(order: string[]): void {
  if (!refs) return;
  const group = refs.group;
  let anchor: Element | null = null;
  for (const id of order) {
    const row = rows.get(id);
    if (!row?.isConnected) continue;
    const after: Element | null = anchor ? anchor.nextElementSibling : group.firstElementChild;
    if (after !== row) group.insertBefore(row, after);
    anchor = row;
  }
  // Standing skeletons always sit after the rows.
  for (const ph of standingPlaceholders()) group.appendChild(ph);
}

let order: string[] = [];

/** Reveals one new row in the first skeleton's place (rules 2, 3, 5). */
function revealRow(id: string, row: HTMLButtonElement, animate: boolean): void {
  if (!refs || rows.get(id) !== row) return; // gone meanwhile
  const ph = standingPlaceholders()[0];
  const top = ph?.offsetTop ?? 0;
  refs.group.insertBefore(row, ph ?? null);
  orderRows(order);
  if (ph) retirePlaceholder(ph, animate, top);
  if (!animate) return;
  row.classList.add('enter');
  row.getBoundingClientRect(); // commit the start state
  row.classList.add('live');
  row.classList.remove('enter');
  later(() => row.classList.remove('live'), MS.spring);
}

/** The "no tricks" mark arrives: blur in, the tick draws, one pulse (rules 1, 3, 5). */
function revealCalm(animate: boolean): void {
  if (!refs) return;
  const svg = refs.calm.querySelector('svg');
  const tick = refs.calm.querySelector<SVGPathElement>('svg path');
  if (!animate || !svg || !tick) return;
  svg.animate(
    [
      { opacity: 0, filter: 'blur(3px)', transform: 'scale(0.8)' },
      { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
    ],
    { duration: MS.base, easing: EASE },
  );
  const len = tick.getTotalLength();
  tick.style.strokeDasharray = String(len);
  tick.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], {
    duration: MS.base,
    delay: 140,
    easing: EASE,
    fill: 'backwards',
  });
  later(() => pulse(svg), MS.spring);
}

/**
 * Shows findings. Called once with the proof-backed findings while Granite works
 * (pending > 0), then again with the final result; rows are keyed by id, so the
 * second call only adds, removes or rewrites what changed. A replay of a cached
 * result comes with animate false: what is seen often moves least (rule 7).
 */
const chartHtml = new Map<HTMLElement, string>();

/** Fills a chart box, or hides it when there is nothing to draw. Unchanged charts
 *  are left alone, so a redraw never restarts anything. */
function setChart(el: HTMLElement, html: string): void {
  if (chartHtml.get(el) === html) return;
  chartHtml.set(el, html);
  el.innerHTML = html; // charts.ts escapes every piece of text
  el.hidden = html === '';
}

// [Ember, 1 Dec 2026] Fixed order = fixed colour: Advertising blue, Analytics orange, Session recording aqua.
let rescanTimer: number | null = null;

/** [Ember, 1 Dec 2026] Rescan's symbol: turning while the page is checked, a check for
 *  1.6 s once it is, then the arrow again. */
function setRescan(state: 'idle' | 'busy' | 'done'): void {
  if (!refs) return;
  const b = refs.rescanBtn;
  if (rescanTimer !== null) clearTimeout(rescanTimer);
  rescanTimer = null;
  b.classList.toggle('busy', state === 'busy');
  b.classList.toggle('done', state === 'done');
  if (state === 'done') {
    rescanTimer = window.setTimeout(() => {
      b.classList.remove('done');
      rescanTimer = null;
    }, 1600);
  }
}

const KIND_ORDER: TrackerKind[] = ['ads', 'analytics', 'replay'];

/** [Ember, 1 Dec 2026] The analytics: where the score
 *  went, trackers by type, the Reject bars and the star breakdown. */
function renderCharts(view: PanelView | null): void {
  if (!refs) return;
  const r = refs;
  if (!view || view.waiting) {
    for (const el of [r.parts, r.rejChart, r.revChart, r.trkChart]) setChart(el, '');
    r.partsHead.hidden = true;
    return;
  }
  // [Ember, 8 Dec 2026] One bar for each area; the score is their average.
  const areas = view.areas ?? [];
  let partsHtml = '';
  if (areas.length > 0) {
    partsHtml = barChart(
      areas.map((a) => ({
        label: a.label,
        value: a.score,
        shown: String(a.score),
        title: `${a.label}: ${String(a.score)} of 100`,
      })),
      'The score of each area, out of 100',
      100,
    );
    const held =
      (view.held ?? 0) > 0
        ? ` A trick or a warning holds it at 79 or below (−${String(view.held)}).`
        : '';
    partsHtml += `<p class="ch-note">The score is the average of ${areas.length === 1 ? 'this area' : `these ${String(areas.length)} areas`}.${held}</p>`;
  }
  setChart(r.parts, partsHtml);
  r.partsHead.hidden = partsHtml === '';

  const watching = (view.trackers ?? []).filter((t) => t.kind !== 'tags');
  const kinds = KIND_ORDER.map((k) => ({
    k,
    n: watching.filter((t) => t.kind === k).length,
  })).filter((x) => x.n > 0);
  setChart(
    r.trkChart,
    kinds.length > 1
      ? columnChart(
          kinds.map(({ k, n }) => ({
            label: KIND_SHORT[k],
            value: n,
            shown: String(n),
            title: `${KIND_SHORT[k]}: ${String(n)}`,
            slot: KIND_ORDER.indexOf(k) + 1,
          })),
          'Trackers by type',
          (v) => String(v),
        )
      : '',
  );

  const rj = view.reject;
  setChart(
    r.rejChart,
    rj && rj.trackers.length > 0
      ? columnChart(
          rj.trackers.map((t) => ({
            label: t.company,
            value: t.afterMs / 1000,
            shown: `${(t.afterMs / 1000).toFixed(1)} s`,
            slot: KIND_ORDER.indexOf(t.kind) + 1,
            title: `${t.company}, ${KIND_SHORT[t.kind]}: contacted ${(t.afterMs / 1000).toFixed(1)} s after you pressed Reject`,
          })),
          'Seconds after you pressed Reject until each service was contacted',
          secondsTick,
          KIND_ORDER.filter((k) => rj.trackers.some((t) => t.kind === k)).map((k) => ({
            slot: KIND_ORDER.indexOf(k) + 1,
            name: KIND_SHORT[k],
          })),
        ) +
          '<p class="ch-note">Seconds after you pressed Reject until each service was first contacted.</p>'
      : '',
  );

  setChart(r.revChart, view.stars ? starChart(view.stars) : '');
}

export function renderResults(view: PanelView): void {
  if (!refs) return;
  const r = refs;
  const animate = view.animate && !reducedMotion();
  const total = view.findings.length;
  const wanted = new Set(view.findings.map((f) => f.id));
  order = view.findings.map((f) => f.id);

  r.ring.classList.remove('waiting');
  r.group.hidden = false;
  pillState.score = view.waiting ? null : view.trustScore;
  pillState.band = view.waiting ? null : view.trustBand;
  pillState.findings = total;
  fillPill();

  // Leaving rows fade, then go.
  for (const [id, row] of rows) {
    if (wanted.has(id)) continue;
    rows.delete(id);
    if (!animate || !row.isConnected) {
      row.remove();
      continue;
    }
    row.classList.add('leave');
    later(() => row.remove(), MS.fast + 10);
  }

  // Known rows are rewritten in place; new ones wait for their turn.
  const fresh: [string, HTMLButtonElement][] = [];
  view.findings.forEach((f, i) => {
    let row = rows.get(f.id);
    if (!row) {
      row = buildRow(f);
      rows.set(f.id, row);
      fresh.push([f.id, row]);
    }
    fillRow(
      row,
      f,
      i + 1,
      total,
      view.measuredIds?.includes(f.id) ? 'measured' : view.offline ? 'device' : 'granite',
    );
  });
  orderRows(order);

  // Skeletons: one per row still to come, plus one while Granite judges the rest.
  // Extra ones blur away where they stand.
  const keepForGranite = view.pending > 0 ? 1 : 0;
  // [Ember, 1 Dec 2026] A settle still queued from an earlier render (Granite answered
  // inside its stagger) must apply today's count, not bring back a finished skeleton.
  placeholderTarget = keepForGranite;
  const standing = standingPlaceholders();
  const keep = animate ? Math.min(standing.length, fresh.length + keepForGranite) : 0;
  for (const ph of standing.slice(keep)) retirePlaceholder(ph, animate, ph.offsetTop);

  // New rows arrive one by one, 140 ms apart, each taking a skeleton's place.
  fresh.forEach(([id, row], k) => {
    if (animate && k > 0) later(() => revealRow(id, row, true), k * STAGGER_MS);
    else revealRow(id, row, animate);
  });
  const settle = (): void => setPlaceholders(placeholderTarget);
  if (animate && fresh.length > 1) later(settle, (fresh.length - 1) * STAGGER_MS + 1);
  else settle();

  const none = total === 0 && !view.waiting;
  const wasCalm = !r.calm.hidden;
  r.group.hidden = none;
  renderDeals(view.deals ?? []);
  renderTrackers(view.trackers ?? [], view.beforeConsent === true);
  renderReject(view.reject ?? null);
  renderReviews(view.reviews ?? [], view.reviewSource ?? null);
  renderBuyers(view.buyers ?? null);
  renderStated(view.delivery);
  renderTimers(view.waiting ? [] : (view.timers ?? []));
  renderJourney(view.waiting ? null : (view.journey ?? null));
  renderSite(view.waiting ? null : (view.site ?? null));
  renderDefuse(view.waiting ? 0 : (view.defusable ?? 0), view.defused === true);
  renderSafety(view.safety ?? [], view.lookups ?? []);
  renderCharts(view);
  const brief = view.brief ?? [];
  renderBrief(brief, animate);
  q(r.todo, '.sect').textContent = view.watching ? 'Before you watch' : 'Before you buy';
  renderTodo(view.waiting ? [] : (view.beforeBuy ?? []));
  renderTodo(view.find ?? [], 'find');
  syncSections(view, brief);
  // The sentence waits for the final result: it never advises on half a scan.
  setVerdict(view.waiting ? '' : (view.verdict ?? ''), !reducedMotion());
  syncAll();
  const reportWas = r.reportBtn.hidden;
  r.reportBtn.hidden = view.canReport !== true || view.waiting;
  if (reportWas && !r.reportBtn.hidden && animate) {
    r.reportBtn.classList.remove('arrive');
    r.reportBtn.getBoundingClientRect(); // commit, so the entrance restarts
    r.reportBtn.classList.add('arrive');
  }
  if (!view.waiting && r.rescanBtn.classList.contains('busy')) setRescan(animate ? 'done' : 'idle');
  r.calm.hidden = !none;
  // [Ember, 1 Dec 2026] Findings hidden by the sensitivity setting are never passed off
  // as a clean page: the calm line says they are there.
  // [Ember, 1 Dec 2026] Nor is a page whose site check raised warnings.
  const siteWarnings = (view.safety ?? []).filter((n) => n.level === 'warning').length;
  const briefClear = brief.every((b) => b.state === 'clear');
  const calmLine =
    view.hiddenLow > 0
      ? `Nothing Tripwire is sure of. ${plural(view.hiddenLow, 'less certain finding is', 'less certain findings are')} hidden.`
      : siteWarnings > 0
        ? `${view.watching ? 'Nothing found on the player' : 'No pressure tricks found'}, but the site check raised ${plural(siteWarnings, 'warning', 'warnings')}.`
        : briefClear
          ? 'Nothing to flag on this page.'
          : `${view.watching ? 'Nothing found on the player' : 'No pressure tricks found'}. The other things to know are above.`;
  // A green tick means a clean page; with findings hidden, the quiet notice mark.
  // [Ember, 6 Dec 2026] Nor does the tick sit under a brief row that warns.
  const calmKind = view.hiddenLow > 0 || siteWarnings > 0 || !briefClear ? 'held' : 'clean';
  if (none && (!wasCalm || r.calm.dataset.kind !== calmKind)) {
    r.calm.classList.remove('error');
    r.calm.classList.toggle('held', calmKind === 'held');
    r.calm.dataset.kind = calmKind;
    r.calm.innerHTML = `${calmKind === 'held' ? NOTICE : CHECK}<p></p>`;
    if (!wasCalm) revealCalm(animate);
  }
  if (none) q(r.calm, 'p').textContent = calmLine;

  r.more.hidden = view.hiddenLow === 0 && !view.showingLow;
  r.more.textContent = view.showingLow
    ? 'Hide less certain findings'
    : `Show ${plural(view.hiddenLow, 'less certain finding', 'less certain findings')}`;

  // Score, band, summary.
  const firstScore = r.numeral.textContent === '';
  const countMs = animate ? Math.min(1600, 500 + fresh.length * STAGGER_MS) : 0;
  countTo(view.trustScore, countMs);
  if (firstScore && animate) {
    r.numeral.animate(BLUR_IN, { duration: MS.base, easing: EASE });
  }
  // The scan has settled: the ring pulses once as the count lands (rule 1).
  if (animate && !view.waiting) later(() => pulse(r.ring), countMs);
  // [Ember, 8 Dec 2026] One mark on the scale for each area, at its own score.
  const SVG = 'http://www.w3.org/2000/svg';
  q(r.ring, '.marks').replaceChildren(
    ...(view.waiting ? [] : (view.areas ?? [])).map((a) => {
      const t = (a.score / 100) * 2 * Math.PI;
      const line = document.createElementNS(SVG, 'line');
      line.dataset.state = a.state ?? 'clear';
      for (const [k, rad] of [
        ['1', 40],
        ['2', 46.5],
      ] as const) {
        line.setAttribute(`x${k}`, (52 + rad * Math.cos(t)).toFixed(2));
        line.setAttribute(`y${k}`, (52 + rad * Math.sin(t)).toFixed(2));
      }
      const title = document.createElementNS(SVG, 'title');
      title.textContent = `${a.label}: ${String(a.score)}`;
      line.appendChild(title);
      return line;
    }),
  );
  r.ring.setAttribute(
    'aria-label',
    `Trust score ${String(view.trustScore)} of 100, the average of ${(view.areas ?? []).map((a) => `${a.label} ${String(a.score)}`).join(', ')}`,
  );
  swapText(r.band, bandLabel(view.trustBand, view.trustScore, total), animate);
  let summary: string;
  if (view.pending > 0) {
    summary = `Granite is checking ${plural(view.pending, 'more suspect', 'more suspects')}`;
  } else if (total > 0 && siteWarnings > 0) {
    summary = `${plural(total, 'finding', 'findings')} and ${plural(siteWarnings, 'site warning', 'site warnings')}`;
  } else if (total > 0) {
    summary = `${plural(total, 'finding', 'findings')} on this page`;
  } else if (view.hiddenLow > 0) {
    summary = `${plural(view.hiddenLow, 'less certain finding', 'less certain findings')} hidden`;
  } else {
    // [Ember, 6 Dec 2026] No findings: the dial never says "nothing" over a brief row
    // that has something to say.
    summary = calmSummary(brief);
  }
  swapText(r.summary, summary, animate);

  swapText(
    r.credit,
    view.waiting
      ? 'IBM Granite is reviewing'
      : // [Ember, 6 Dec 2026] The proxy or Granite could not be reached, or the proxy is
        // giving fixed answers in Granite's place: said plainly, never "Checked by Granite".
        // The plan's "Checked on this device. Granite is not running." took three lines and
        // made the footer taller; the first half is the tooltip.
        view.offline || view.backend === 'mock'
        ? 'Granite is not running'
        : // [Ember, 6 Dec 2026] Shorter than the plan's wording: "Checked by IBM Granite on
          // this computer" ran to three lines and made the footer 10 px taller.
          view.backend === 'ollama'
          ? 'IBM Granite, on this computer'
          : view.backend === 'watsonx'
            ? 'IBM Granite, on watsonx.ai'
            : 'Checked by IBM Granite',
    animate,
  );
  r.credit.title =
    view.offline || view.backend === 'mock'
      ? 'Checked on this device. Granite is not running, so the explanations are the ones written here.'
      : '';

  if (!view.waiting) {
    // [Ember, 1 Dec 2026] Said once per result: a later redraw (after Reject, say)
    // must not talk over its own announcement.
    const line = `Scan complete: ${plural(total, 'finding', 'findings')}, trust score ${String(view.trustScore)}.`;
    if (line !== announced) r.live.textContent = line;
    announced = line;
  }
}

export function renderError(): void {
  if (!refs) return;
  setView('main');
  setRescan('idle');
  clearTimers();
  for (const row of rows.values()) row.remove();
  rows.clear();
  setPlaceholders(0);
  refs.ring.classList.remove('waiting');
  refs.ring.removeAttribute('data-band');
  refs.ring.setAttribute('aria-label', 'Trust score unavailable');
  refs.arc.style.strokeDashoffset = RING_C.toFixed(2);
  setDigits(null, 0);
  swapText(refs.band, 'Scan stopped', false);
  swapText(refs.summary, 'Nothing was flagged', false);
  refs.group.querySelectorAll('.leave').forEach((el) => el.remove());
  refs.group.hidden = true;
  renderDeals([]);
  renderTrackers([], false);
  renderReject(null);
  renderReviews([], null);
  renderBuyers(null);
  renderStated(undefined);
  renderTimers([]);
  renderJourney(null);
  renderSite(null);
  renderDefuse(0, false);
  renderSafety([], []);
  renderCharts(null);
  renderBrief([], false);
  renderTodo([]);
  renderTodo([], 'find');
  syncSections(null, []);
  setVerdict(null, false);
  setShowAll(false, false);
  refs.reportBtn.hidden = true;
  refs.more.hidden = true;
  refs.calm.hidden = false;
  refs.calm.classList.add('error');
  refs.calm.classList.remove('held');
  delete refs.calm.dataset.kind;
  refs.calm.innerHTML = `${NOTICE}<p></p><button class="tinted" type="button">Retry</button>`;
  q(refs.calm, 'p').textContent = 'Tripwire couldn’t finish scanning this page.';
  q(refs.calm, '.tinted').addEventListener('click', () => callbacks?.rescan());
  refs.live.textContent = 'Scan failed. Retry is available.';
}

/** Marker hover on the page focuses its row (§6.5). */
export function highlightRow(id: string | null): void {
  if (id && rows.get(id)?.classList.contains('over')) setShowAll(true, false);
  stage(id);
  if (id)
    rows
      .get(id)
      ?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
}
