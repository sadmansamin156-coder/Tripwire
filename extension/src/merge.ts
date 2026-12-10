// Tripwire – merge.ts
// Combines heuristic + proof + model result into Finding[], computes Trust Score.
import type { Candidate, Finding, PatternId, ScanResult, TrustBand } from './types.js';
import { historyNote } from './proof/history.js';

/** Weights per pattern for Trust Score calculation (section 5.2) */
export const PATTERN_WEIGHTS: Record<PatternId, number> = {
  hidden_costs: 18,
  fake_urgency: 15,
  obstruction: 15,
  sneaking: 14,
  false_scarcity: 10,
  confirmshaming: 8,
  price_bait: 14,
  trick_wording: 10,
  forced_continuity: 16,
  disguised_ads: 6,
};

// [Ember, 1 Dec 2026] Titles say what was seen, not what the site meant by it:
// "Countdown pressure" rather than "Fake countdown". The proof line says the rest.
export const PATTERN_TITLES: Record<PatternId, string> = {
  fake_urgency: 'Countdown pressure',
  false_scarcity: 'Pressure tactic',
  hidden_costs: 'Hidden fee',
  obstruction: 'Hard to cancel',
  confirmshaming: 'Guilt-trip wording',
  sneaking: 'Pre-ticked box',
  price_bait: 'Price catch',
  trick_wording: 'Confusing wording',
  forced_continuity: 'Hidden subscription',
  disguised_ads: 'Hidden ad',
};

/** [Ember, 8 Dec 2026] The streaming check's two tricks: "Before you watch" knows them
 *  by these titles. */
export const STREAM_TITLES = {
  layer: 'Invisible layer over the player',
  control: 'A Play button that leads elsewhere',
} as const;

/** [Ember, 1 Dec 2026] A closer title when the evidence says which form the trick
 *  took: a pop-up with no way out is obstruction, but not "hard to cancel". */
const EVIDENCE_TITLES: { test: RegExp; title: string }[] = [
  { test: /^no-close-control$/, title: 'No way out' },
  { test: /^switched-on$/, title: 'Switched on for you' },
  { test: /^cart-line-addon=/, title: 'Added for you' },
  // [Ember, 8 Dec 2026] The streaming check's two tricks: named for what was measured.
  { test: /click-layer/, title: STREAM_TITLES.layer },
  { test: /fake-control=/, title: STREAM_TITLES.control },
];

function titleFor(candidate: Candidate): string {
  for (const t of EVIDENCE_TITLES) {
    if (candidate.evidence.some((e) => t.test.test(e))) return t.title;
  }
  return PATTERN_TITLES[candidate.pattern];
}

/** Fallback explanations when Granite is unavailable, keyed by pattern */
export const FALLBACK_EXPLANATIONS: Record<PatternId, string> = {
  // [Ember, 30 Nov 2026] Unproven wording claims nothing that was not measured.
  fake_urgency:
    'This countdown pushes you to decide fast, and its deadline could not be confirmed.',
  false_scarcity:
    'This stock or demand claim pushes you to buy now, and it could not be confirmed.',
  hidden_costs: 'This fee was not shown earlier in the checkout process.',
  obstruction: 'The cancel option is visually much harder to find than the accept option.',
  confirmshaming: 'The decline option uses guilt or shame to discourage you from saying no.',
  sneaking: 'This was ticked for you automatically — you need to untick it to opt out.',
  price_bait: 'The price shown is not what you will actually pay.',
  trick_wording: 'This choice is worded so that it is easy to pick the opposite of what you mean.',
  forced_continuity:
    "Pressing this button starts a paid subscription that its label doesn't mention.",
  disguised_ads: 'This is a paid advert, labelled so faintly it looks like an ordinary listing.',
};

/** [Ember, 30 Nov 2026] What a proof established, in the shopper's words, used when
 *  Granite's own line is missing, rejected, or claims something nobody measured. */
const PROVEN_EXPLANATIONS: { test: RegExp; text: string }[] = [
  {
    test: /PROOF: timer-reset/,
    text: "This timer restarted when the page reloaded, so its deadline can't be trusted.",
  },
  {
    test: /PROOF: deadline-passed/,
    text: 'This countdown ran out on an earlier visit, then started again with a new deadline.',
  },
  {
    test: /PROOF: timer-frozen/,
    text: "This timer never moved between checks, so its deadline can't be trusted.",
  },
  {
    test: /^number-changed-on-reload/,
    text: "This number changed on reload with no purchase, so it can't be trusted.",
  },
  {
    test: /PROOF: multibuy-no-saving/,
    text: 'Buying several costs the same or more per item than buying one.',
  },
  {
    test: /PROOF: from-price-other-item/,
    text: 'The low price is for a different, cheaper item, not this one.',
  },
  {
    test: /PROOF: price-after-rebate/,
    text: 'You pay more at checkout; the low price needs a rebate claimed later.',
  },
  {
    test: /PROOF: double-negative/,
    text: 'This choice stacks negatives, so ticking it may mean the opposite of what you think.',
  },
  {
    test: /PROOF: mixed-polarity/,
    text: 'Ticking this box means no, while another box on the page means yes.',
  },
  {
    test: /PROOF: charge-in-small-print/,
    text: 'The button just says to go on; the repeat charge sits in much smaller print.',
  },
  {
    test: /PROOF: ad-label-faint/,
    text: 'This listing is a paid advert, but its label is too small or faint to notice.',
  },
  {
    test: /PROOF: no-way-out/,
    text: 'This pop-up covers the page and offers no way to close it.',
  },
  {
    test: /^no-close-control$/,
    text: 'This pop-up covers the page and shows no button to close it.',
  },
  {
    test: /^switched-on$/,
    text: 'This paid extra was already switched on; switch it off if you did not choose it.',
  },
  {
    test: /^cart-line-addon=/,
    text: 'This extra sits in your cart as its own line; check you meant to add it.',
  },
  {
    test: /PROOF: click-layer/,
    text: 'A see-through element lies over the player, so your click on the film goes to it instead.',
  },
  {
    test: /PROOF: fake-control=/,
    text: "It is worded like one of the player's controls, but it is a link to another site.",
  },
  {
    test: /PROOF: price-condition/,
    text: 'This price only applies under conditions tucked into the small print.',
  },
];

function fallbackFor(candidate: Candidate): string {
  for (const p of PROVEN_EXPLANATIONS) {
    if (candidate.evidence.some((e) => p.test.test(e))) return p.text;
  }
  return FALLBACK_EXPLANATIONS[candidate.pattern];
}

/** Claims about what happens on a reload, which only a measurement can support. */
const RELOAD_CLAIM =
  /\b(random\w*|not (from )?real inventory|reset\w*|restart\w*|reload\w*|refresh\w*|starts? (over|again)|changes? (each|every|on))\b/i;

function measuredOnReload(candidate: Candidate): boolean {
  return candidate.evidence.some(
    // A frozen timer was measured, but it did not restart: "restarts" would be false.
    (e) =>
      e.startsWith('PROOF: timer-reset') ||
      e.startsWith('PROOF: deadline-passed') ||
      e.startsWith('number-changed-on-reload'),
  );
}

/** [Ember, 1 Dec 2026] Claims about a mechanism the page does not have: a cart line
 *  with no box was not "ticked for you", and a pop-up with no close control has no
 *  weaker Cancel. Such wording gives way to what was measured. */
const TICK_CLAIM =
  /\b(un)?tick\w*|\bpre-?(selected|checked|ticked)\b|\bcheck ?box\w*|\bopt(ed)? (you )?in\b/i;
const CANCEL_CLAIM =
  /\b(cancel|decline|keep|reject|no thanks)\b[^.]{0,30}\b(option|button|link)\b|\bweaker\b/i;

function wrongMechanism(candidate: Candidate, explanation: string): boolean {
  // A switch that was on may fairly be called pre-selected; a plain cart line may not.
  if (candidate.evidence.includes('switched-on')) return false;
  if (candidate.evidence.some((e) => e.startsWith('cart-line-addon=')))
    return TICK_CLAIM.test(explanation);
  if (candidate.evidence.includes('no-close-control')) return CANCEL_CLAIM.test(explanation);
  // [Ember, 8 Dec 2026] Granite knows this pattern as a faintly labelled advert, which
  // is another thing: what was measured here is said in the device's own sentence.
  if (candidate.evidence.some((e) => /PROOF: (click-layer|fake-control=)/.test(e))) return true;
  return false;
}

/** [Ember, 10 Dec 2026] Recording the demo: Granite wrote "suggesting fake scarcity".
 *  Tripwire says what it measured, never what a shop is: a sentence with one of these
 *  words is set aside for the device's own, as the verdict and the report already are. */
const UNSAID =
  /\b(fake\w*|scam\w*|fraud\w*|illegal\w*|unlawful\w*|malware|pirat\w*|deliberately|intentionally|lie[sd]?|lying)\b/i;

/** Granite sometimes answers "yes" and then explains why it is not a trick
 *  ("No countdown is present…"). The words win over the flag. */
const DENIAL =
  /^\s*(there (is|are) )?no\b(?!\s+thanks)|\bnot (a |an )?(dark pattern|deceptive|manipulative|trick|fake)\b|\b(is|are|appears?|seems?) (legitimate|genuine|honest|normal|fine)\b|\bno (countdown|timer|fee|trick|pressure|deception)\b/i;

/** Patterns Tripwire can prove on the device. Unproven, they stay below High. */
const PROVABLE = new Set<PatternId>([
  'fake_urgency',
  'false_scarcity',
  'hidden_costs',
  'obstruction',
  'sneaking',
  'price_bait',
  'trick_wording',
  'forced_continuity',
  'disguised_ads',
]);
const UNPROVEN_CEILING = 0.79;

function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const ss = String(seconds % 60).padStart(2, '0');
  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${ss}` : `${String(m)}:${ss}`;
}

/** [Ember] The proofs' measurements in plain words (brief §10 Phase 4: the row's
 *  tooltip says "Advertised $49.00, now $61.45"). */
export function proofNote(evidence: string[]): string | undefined {
  const notes: string[] = [];
  for (const e of evidence) {
    let m = /drip-pricing — advertised (\$[\d.]+), checkout total (\$[\d.]+)/.exec(e);
    if (m) notes.push(`Advertised ${m[1] ?? ''}, now ${m[2] ?? ''} at checkout`);
    m = /timer-reset — was (\d+)s, now (\d+)s after (\d+)s/.exec(e);
    if (m) {
      const [was, now, gone] = [Number(m[1]), Number(m[2]), Number(m[3])];
      notes.push(
        now > was
          ? `Timer went from ${clock(was)} back up to ${clock(now)} after a reload`
          : `Timer read ${clock(now)} after a reload; a real one would read ${clock(Math.max(0, was - gone))}`,
      );
    }
    m = /timer-frozen — showed (\d+)s both times, (\d+)s apart/.exec(e);
    if (m) notes.push(`Timer stuck at ${clock(Number(m[1]))} for ${clock(Number(m[2]))}`);
    if (e === 'timer-counted-down-normally') notes.push('Counted down normally between checks');
    m = /number-changed-on-reload: was ([\d,]+), now ([\d,]+)/.exec(e);
    if (m) notes.push(`Was ${m[1] ?? ''}, now ${m[2] ?? ''} after a reload`);
    m = /area-ratio=([\d.]+)/.exec(e);
    if (m)
      notes.push(
        `Cancel is ${String(Math.round(Number(m[1]) * 100))}% the size of the main button`,
      );
    m = /contrast=([\d.]+):1/.exec(e);
    if (m) notes.push(`Cancel text contrast ${m[1] ?? ''}:1`);
    if (e === 'PROOF: defaultChecked=true') notes.push('Ticked before you touched it');
    // [Ember, 8 Dec 2026] A paid extra already on: what it adds, and how small it is printed.
    if (e === 'switched-on') notes.push('Already switched on');
    m = /^added-cost=(\S+)$/.exec(e);
    if (m) {
      const print = /^print=(\d+)px$/.exec(evidence.find((x) => x.startsWith('print=')) ?? '');
      notes.push(
        `Adds ${m[1] ?? ''} to your order${print ? `, in ${print[1] ?? ''}px print` : ''}`,
      );
    }
    // [Ember, 1 Dec 2026] Proof over days.
    const days = historyNote(e);
    if (days) notes.push(days);
    // [Ember, 30 Nov 2026] Price catches: the arithmetic, as measured.
    m = /multibuy-no-saving — (.+)$/.exec(e);
    if (m) notes.push(m[1] ?? '');
    m = /from-price-other-item — (\S+) is "([^"]+)"; "([^"]+)" is (\S+)/.exec(e);
    if (m)
      notes.push(`${m[1] ?? ''} is the price of ${m[2] ?? ''}; ${m[3] ?? ''} costs ${m[4] ?? ''}`);
    m = /price-after-rebate — (.+)$/.exec(e);
    if (m) notes.push(`Shows ${(m[1] ?? '').replace(/^shows /, '')}`);
    m = /price-condition — (.+)$/.exec(e);
    if (m) notes.push(`Small print: ${m[1] ?? ''}`);
    // [Ember, 1 Dec 2026] The new tricks' measurements.
    m = /double-negative — (\d+) negatives in one (\d+)-word choice/.exec(e);
    if (m) notes.push(`${m[1] ?? ''} negatives in one ${m[2] ?? ''}-word choice`);
    if (e.startsWith('PROOF: mixed-polarity'))
      notes.push('One box means no when ticked; another means yes');
    m = /charge-in-small-print — (\d+)px against the button's (\d+)px/.exec(e);
    if (m) notes.push(`Charge in ${m[1] ?? ''}px print beside a ${m[2] ?? ''}px button`);
    m = /^fine-print="(.+)"$/.exec(e);
    if (m) notes.push(`Small print: ${m[1] ?? ''}`);
    m = /ad-label-faint — "([^"]+)" in (\d+)px at ([\d.]+):1/.exec(e);
    if (m) notes.push(`"${m[1] ?? ''}" label in ${m[2] ?? ''}px at ${m[3] ?? ''}:1 contrast`);
    m = /click-layer — covers (\d+)% of the player, [^,]+, (links to (\S+)|takes the click)/.exec(
      e,
    );
    if (m)
      notes.push(
        `Covers ${m[1] ?? ''}% of the player and is see-through; ${m[3] ? `your first click goes to ${m[3]}` : 'it takes your first click'}`,
      );
    m = /fake-control=(.+) → (\S+)$/.exec(e);
    if (m) notes.push(`Says "${m[1] ?? ''}" and goes to ${m[2] ?? ''}`);
    m = /^overlay-covers=(\d+)%$/.exec(e);
    if (m) notes.push(`Covers ${m[1] ?? ''}% of the screen with no close button`);
  }
  return notes.length > 0 ? notes.join('. ') : undefined;
}

export interface ModelResult {
  id: string;
  pattern: PatternId;
  isDarkPattern: boolean;
  confidence: number;
  explanation: string;
}

/** Confidence formula from §5.1 */
export function computeConfidence(candidate: Candidate, model: ModelResult | null): number | null {
  if (candidate.proof) {
    return Math.max(0.85, model?.confidence ?? 0.85);
  }
  if (model) {
    if (!model.isDarkPattern) return null; // drop it
    return 0.35 * candidate.heuristicScore + 0.65 * model.confidence;
  }
  // offline and no proof — do not show
  return null;
}

export function confidenceBand(confidence: number): 'high' | 'medium' | 'low' {
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.55) return 'medium';
  return 'low';
}

/** Points off for tricks, by type and how sure (§5.2). [Ember, 8 Dec 2026] Since Sir's
 *  order to average every area this is the score of one area (Pressure, or Price), from
 *  the findings that belong to it; `brief.ts` takes the average. */
export function computeTrustScore(
  findings: Pick<Finding, 'pattern' | 'confidence' | 'band'>[],
): number {
  // Count at most 2 findings per pattern
  const patternCounts = new Map<PatternId, number>();
  let penalty = 0;

  for (const f of findings) {
    if (f.band === 'low') continue; // only shown findings
    const count = patternCounts.get(f.pattern) ?? 0;
    if (count >= 2) continue;
    patternCounts.set(f.pattern, count + 1);
    const weight = PATTERN_WEIGHTS[f.pattern];
    penalty += weight * f.confidence;
  }

  return Math.max(0, Math.min(100, Math.round(100 - penalty)));
}

export function trustBandFromScore(score: number): TrustBand {
  if (score >= 80) return 'straightforward';
  if (score >= 50) return 'some_pressure';
  return 'manipulative';
}

/**
 * Merges candidates with model results into findings and computes trust score.
 * @param candidates - heuristic candidates with proofs already applied
 * @param modelResults - results from Granite (or empty if offline)
 * @param offline - whether Granite was unreachable
 */
export function merge(
  candidates: Candidate[],
  modelResults: ModelResult[],
  offline = false,
): ScanResult {
  const modelMap = new Map<string, ModelResult>(modelResults.map((r) => [r.id, r]));

  const findings: Finding[] = [];

  for (const candidate of candidates) {
    const model = modelMap.get(candidate.id) ?? null;
    const confidence = computeConfidence(candidate, model);

    // Drop if no confidence (offline + no proof, or model says not a dark pattern)
    if (confidence === null) continue;

    // In offline mode, only show proof-backed findings
    if (offline && !candidate.proof) continue;

    // [Ember] An empty explanation means the proxy rejected Granite's wording.
    let explanation = model?.explanation.trim() ?? '';
    // [Ember, 30 Nov 2026] Field test: Granite said "yes" and wrote "No countdown…".
    if (!candidate.proof && DENIAL.test(explanation)) continue;
    // [Ember, 30 Nov 2026] Field test: "Countdown resets when you refresh" on a timer
    // that counted down honestly. A reload claim needs a reload measurement.
    if (RELOAD_CLAIM.test(explanation) && !measuredOnReload(candidate)) explanation = '';
    if (wrongMechanism(candidate, explanation)) explanation = '';
    if (UNSAID.test(explanation)) explanation = '';
    if (explanation === '') explanation = fallbackFor(candidate);

    const shown =
      !candidate.proof && PROVABLE.has(candidate.pattern)
        ? Math.min(confidence, UNPROVEN_CEILING)
        : confidence;

    findings.push({
      id: candidate.id,
      pattern: candidate.pattern,
      title: titleFor(candidate),
      explanation,
      confidence: shown,
      band: confidenceBand(shown),
      note: proofNote(candidate.evidence),
      el: candidate.el,
    });
  }

  // [Ember, 30 Nov 2026] One row per distinct thing: the same pattern with the same
  // words is the same trick, however many copies the page carries (field test:
  // six identical "Cancel" rows). The strongest copy stays.
  const distinct = new Map<string, Finding>();
  for (const f of findings) {
    const text = candidates.find((c) => c.id === f.id)?.text ?? '';
    const key = `${f.pattern}|${text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()}`;
    const rival = distinct.get(key);
    if (!rival || f.confidence > rival.confidence) distinct.set(key, f);
  }
  findings.splice(0, findings.length, ...distinct.values());

  // Sort by page position. [Ember] Compare the two elements with each other; comparing
  // each with <body> gives the same answer for every element, so nothing moved.
  findings.sort((a, b) => {
    if (a.el === b.el) return 0;
    return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });

  // [Ember] A page with a high-confidence trick is never labelled "Straightforward":
  // one proven hard-to-cancel link alone scores 87 under the §5.2 maths.
  const raw = computeTrustScore(findings);
  const trustScore = findings.some((f) => f.band === 'high') ? Math.min(raw, 79) : raw;
  const trustBand = trustBandFromScore(trustScore);

  return { findings, trustScore, trustBand, offline };
}
