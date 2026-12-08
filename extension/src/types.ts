// Tripwire – shared types (section 3.4 of the brief)

export type PatternId =
  | 'fake_urgency'
  | 'false_scarcity'
  | 'hidden_costs'
  | 'obstruction'
  | 'confirmshaming'
  | 'sneaking'
  /** [Ember, 30 Nov 2026] A price that is not what you pay (detect/pricing.ts). */
  | 'price_bait'
  /** [Ember, 1 Dec 2026] Sir's order: double negatives and mixed-meaning boxes,
   *  a neutral button that starts a subscription, ads labelled too faintly to see. */
  | 'trick_wording'
  | 'forced_continuity'
  | 'disguised_ads';

export interface Candidate {
  /** Stable within a scan, e.g. "c7" */
  id: string;
  /** The heuristic's guess */
  pattern: PatternId;
  /** The visible text, trimmed, ≤ 280 chars */
  text: string;
  /** Nearby text (heading / label / dialog title), ≤ 400 chars */
  context: string;
  /** Machine-readable facts, e.g. "defaultChecked=true", "contrast=2.1:1" */
  evidence: string[];
  /** A deterministic proof fired */
  proof: boolean;
  /** 0–1 */
  heuristicScore: number;
  /** NOT sent to the proxy */
  el: Element;
}

export interface Finding {
  id: string;
  pattern: PatternId;
  /** User-facing name from section 2 */
  title: string;
  /** One-line explanation from Granite, or a local fallback */
  explanation: string;
  /** 0–1, after merge */
  confidence: number;
  band: 'high' | 'medium' | 'low';
  /** [Ember] What a proof measured, in plain words, for the row's tooltip. */
  note?: string | undefined;
  el: Element;
}

export type TrustBand = 'straightforward' | 'some_pressure' | 'manipulative';

export interface ScanResult {
  findings: Finding[];
  trustScore: number;
  trustBand: TrustBand;
  offline: boolean;
}

/** What leaves the browser for the proxy (brief §4.6): nothing else. */
export interface CandidatePayload {
  id: string;
  pattern: PatternId;
  text: string;
  context: string;
  evidence: string[];
}

/** Messages sent between content script and background worker */
export type ExtensionMessage =
  | { type: 'SCAN_REQUEST' }
  | { type: 'CLASSIFY'; candidates: CandidatePayload[] }
  | {
      type: 'SCAN_RESULT';
      result: Omit<ScanResult, 'findings'> & { findings: Omit<Finding, 'el'>[] };
    }
  | { type: 'SCAN_ERROR'; message: string }
  /** [Ember, 1 Dec 2026] The evidence pack: Granite's summary of measured facts, and
   *  a picture of the tab the shopper is looking at. */
  | { type: 'REPORT'; facts: string[] }
  | { type: 'CAPTURE' }
  /** [Ember, 6 Dec 2026] The verdict sentence: the brief's rows as facts, nothing else. */
  | { type: 'VERDICT'; facts: string[] }
  // [Ember, 6 Dec 2026] Reviews from the page, for Granite to label.
  | { type: 'BUYERS'; reviews: string[] }
  /** [Ember, 1 Dec 2026] The domain-age lookup: the bare domain, nothing else. */
  | { type: 'DOMAIN_AGE'; domain: string }
  // [Ember, 6 Dec 2026] The panel's "All settings" row.
  | { type: 'OPEN_OPTIONS' }
  // [Ember, 8 Dec 2026] One click follows the tab: the worker opens the panel on each
  // page it loads; the cross tells the worker to stop.
  | { type: 'FOLLOW_OPEN' }
  | { type: 'FOLLOW_STOP' };

export interface ReportReply {
  summary: string;
  byGranite: boolean;
}
