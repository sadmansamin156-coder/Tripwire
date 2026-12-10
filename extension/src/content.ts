// Tripwire – content script
// Injected into the page on demand. Runs the scan pipeline and renders the UI.
// Bob, Phase 1: the pipeline (detect → proofs → classify → merge → render) and the
// toggle. Ember, 30 Nov 2026: progressive orchestration — the panel appears at once,
// proof-backed findings reveal before Granite answers, Granite's verdicts update the
// rows in place; Rescan, Retry, low-confidence toggle, row ↔ highlight interaction,
// and a clean teardown with no listeners left behind.

import type { Candidate, ExtensionMessage, Finding, ReportReply, ScanResult } from './types.js';
import { detectFakeUrgency } from './detect/fakeUrgency.js';
import { detectFalseScarcity } from './detect/falseScarcity.js';
import { detectHiddenCosts } from './detect/hiddenCosts.js';
import { detectObstruction } from './detect/obstruction.js';
import { detectConfirmshaming } from './detect/confirmshaming.js';
import { detectSneaking } from './detect/sneaking.js';
import { detectPriceBait, findDeals, type Deal } from './detect/pricing.js';
import { addressesOnPage, findTrackers, pendingBanners, type Tracker } from './detect/trackers.js';
import { watchConsent, type RejectView } from './detect/consentWatch.js';
import { checkReviews, reviewTexts, type ReviewCheck } from './detect/reviews.js';
import { buildBuyers, buyersBrief, buyersEls, buyersView, type Buyers } from './buyers.js';
import {
  deliveryGap,
  policyLinks,
  readDelivery,
  type DeliveryFacts,
  type DeliveryPart,
} from './detect/delivery.js';
import type { BuyersReply } from './proxyClient.js';
import { isBlockedPage } from './detect/blocked.js';
import { applyHistoryCheck } from './proof/history.js';
import { timerViews, type TimerView } from './proof/timerView.js';
import { applyJourney, type JourneyView } from './proof/priceJourney.js';
import { readTrend, recordVisit, type SiteTrend } from './siteHistory.js';
import {
  checkSafety,
  domainAgeNote,
  lookupLinks,
  withKinds,
  type KindedNote,
  type LookupLink,
} from './siteSafety.js';
import { applyPriceHistory } from './proof/priceHistory.js';
import { pageKind } from './proof/priceJourney.js';
import { shownPrice } from './proof/dripPricing.js';
import {
  detectCartAddons,
  detectDisguisedAds,
  detectForcedContinuity,
  detectNagWall,
  detectTrickWording,
} from './detect/tricks.js';
import { armGuard, disarmGuard, type GuardVerdict } from './ui/guard.js';
import { defuse, undefuse, type DefuseItem } from './ui/defuse.js';
import {
  hasReportable,
  reportBody,
  reportFacts,
  reportFileName,
  reportHtml,
  reportText,
  type ReportInput,
} from './report.js';
import { applyTimerResetProof } from './proof/timerReset.js';
import { applyDefaultCheckedProof } from './proof/defaultChecked.js';
import { applyAsymmetryProof } from './proof/asymmetry.js';
import { applyDripPricingProof } from './proof/dripPricing.js';
import { applyScarcityChangeCheck } from './proof/scarcityChange.js';
import { classify, redact } from './classify.js';
import { prepareCandidates } from './candidates.js';
import { isShown } from './visibility.js';
import { checksOffFrom } from './settings.js';
import { stayMs, watchPresence, type Presence } from './presence.js';
import { readShelf, shelfPicks, type Shelf } from './detect/shelf.js';
import { merge, trustBandFromScore } from './merge.js';
import { detectClickLayer, detectFakeControls } from './detect/stream.js';
import {
  liftHighlight,
  onMarkerHover,
  pulseHighlight,
  removeHighlights,
  syncHighlights,
} from './ui/highlights.js';
import {
  autoMinimise,
  closeReport,
  expand,
  highlightRow,
  isMini,
  placeAt,
  isPanelOpen,
  minimise,
  mountPanel,
  renderBlocked,
  renderError,
  renderReport,
  BAND_LABEL,
  bandLabel,
  renderResults,
  showStay,
  renderScanning,
  revealSafety,
  setPausable,
  setReviewStep,
  unmountPanel,
} from './ui/panel.js';
import {
  areaScores,
  averageScore,
  type Area,
  beforeYouBuy,
  buildBrief,
  type Point,
  localVerdict,
  verdictFacts,
  type BriefInput,
  type BriefRow,
} from './brief.js';
import { stopSweep, sweep } from './ui/scanBeam.js';

const STAGGER_MS = 140;

declare global {
  interface Window {
    __tripwireInjected?: boolean;
    __tripwireAuto?: boolean;
  }
}

interface Scan {
  /** [Ember, 8 Dec 2026] Each area's score and what the hold took off: see `rescore`. */
  areas?: Area[];
  held?: number;
  candidates: Candidate[];
  /** [Ember, 8 Dec 2026] The shop's policy links, and the products a listing shows. */
  policy: Partial<Record<DeliveryPart, Element>>;
  shelf: Shelf | null;
  /** [Ember, 30 Nov 2026] Offers on the page and what each really costs. */
  deals: Deal[];
  /** [Ember, 1 Dec 2026] Trackers the page has loaded, and whether any loaded while
   *  a cookie banner was still waiting for an answer. */
  trackers: Tracker[];
  beforeConsent: boolean;
  /** [Ember, 1 Dec 2026] What loaded after the shopper pressed Reject (null until they
   *  do), and the review check. */
  reject: RejectView | null;
  reviews: ReviewCheck;
  result: ScanResult;
  /** [Ember, 1 Dec 2026] The countdown check, the price journey, the site's history. */
  timers: TimerView[];
  journey: JourneyView | null;
  site: SiteTrend | null;
  /** [Ember, 1 Dec 2026] The site and payment check, price history and domain age;
   *  where to look the site up; and the year the page claims the business began. */
  safety: KindedNote[];
  lookups: LookupLink[];
  since: number | null;
  /** [Ember, 6 Dec 2026] The page is a shop: the brief then answers on Price. */
  isShop: boolean;
  /** [Ember, 8 Dec 2026] The page is there to be watched: the list reads "Before you watch". */
  stream: { cost: 'paid' | 'free' | 'unknown' } | null;
  /** [Ember, 6 Dec 2026] Granite's verdict sentence and the facts it was written from
   *  (null until it answers): shown only while the brief still says the same. */
  verdict: { text: string; facts: string } | null;
  /** [Ember, 6 Dec 2026] Past buyers' reviews as Granite sorted them (null until it
   *  answers, or when the page shows fewer than five reviews). */
  buyers: Buyers | null;
  /** [Ember, 6 Dec 2026] Set when the page has reviews for Granite to read: the brief
   *  holds the Delivery row's place from the start, so nothing jumps when it answers. */
  buyersState?: 'reading' | 'read' | undefined;
  /** [Ember, 6 Dec 2026] Which Granite answered the scan, when the proxy said. */
  backend?: 'ollama' | 'watsonx' | 'mock' | undefined;
  /** [Ember, 6 Dec 2026] What the page states on delivery and returns (shops only). */
  delivery: DeliveryFacts | null;
}

/** Final results per URL for this page's life; Rescan clears the entry. */
const resultCache = new Map<string, Scan>();
let scanToken = 0;
let current: Scan | null = null;
let pending = 0;
let waiting = false;
let showLow = false;
/** [Ember, 1 Dec 2026] Ends the cookie-banner watch; set while one is listening. */
let stopWatch: (() => void) | null = null;
/** A Reject pressed before the first results, shown with them. */
let pendingReject: RejectView | null = null;
/** Which of a review note's places the last click showed. */
const reviewStep = new Map<string, number>();
/** The open report: its text and screenshot, for Copy and Save. */
let openReport: {
  input: ReportInput;
  summary: string;
  text: string;
  picture: string | null;
  byGranite: boolean;
} | null = null;
let reportToken = 0;
/** [Ember, 1 Dec 2026] This scan was started by the page opening, not by a click. */
let autoRun = false;
/** [Ember, 1 Dec 2026] The pressure tricks are covered (Defuse). */
let defused = false;

if (!window.__tripwireInjected) {
  window.__tripwireInjected = true;
  chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
    if (message.type === 'SCAN_REQUEST') toggle();
    // [Ember, 8 Dec 2026] The tab is followed: this page opens the panel by itself.
    // [Ember, 10 Dec 2026] Audit: a shop that changes page without loading a new one kept
    // the open panel on the last page's result. An open panel checks this address now
    // (a page already checked is shown from memory, at once).
    if (message.type === 'FOLLOW_OPEN') {
      if (!isPanelOpen()) open(false);
      else if (location.href !== scannedUrl) void run(false);
    }
  });
  // After the whole module has run: startAuto uses values declared further down.
  if (window.__tripwireAuto) queueMicrotask(startAuto);
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function toggle(): void {
  // [Ember, 1 Dec 2026] The toolbar button opens a shrunken panel rather than closing it.
  if (isPanelOpen() && isMini()) {
    expand();
    return;
  }
  if (isPanelOpen()) {
    userClose();
    return;
  }
  open(false);
}

/** [Ember, 8 Dec 2026] The buyer put Tripwire away: it stops following this tab. */
function userClose(): void {
  void chrome.runtime
    .sendMessage({ type: 'FOLLOW_STOP' } satisfies ExtensionMessage)
    .catch(() => undefined);
  close();
}

function open(quiet: boolean): void {
  mountPanel(
    {
      close: userClose,
      rescan: () => void run(true),
      activate,
      hover: liftHighlight,
      toggleLow: () => {
        showLow = !showLow;
        render(false);
      },
      report: () => void startReport(),
      reportCopy: () => void copyReport(),
      reportSave: saveReport,
      reportBack: () => {
        reportToken++;
        openReport = null;
        closeReport();
      },
      // Shrunk to the pill, the page goes back to the shopper: no markers on it.
      mini: (on) => {
        if (on) removeHighlights();
        else render(false);
      },
      // [Ember, 8 Dec 2026] Where the buyer dragged it, kept for the next page of this
      // browsing session: in the browser's memory, never on disk.
      moved: (at) => void chrome.storage.session.set({ capsuleAt: at }).catch(() => undefined),
      defuse: toggleDefuse,
      stay: () => presence?.stay(),
      pause: () => void pauseSite(),
    },
    { quiet, pausable: autoOn },
  );
  onMarkerHover(highlightRow);
  // [Ember, 8 Dec 2026] No movement for the time set, and Tripwire ends its own work,
  // exactly as the cross does: it stops following and this visit's readings go.
  presence?.stop();
  presence = watchPresence(() => idleMs, showStay, userClose);
  // [Ember, 8 Dec 2026] Sir's order: Tripwire opens as its capsule, on a click as on an
  // automatic check; the capsule (or a second click) opens the whole panel. An automatic
  // check still opens by itself when it finds something.
  minimise();
  void chrome.storage.session
    .get('capsuleAt')
    .then(({ capsuleAt }: { capsuleAt?: { x?: unknown; y?: unknown } }) => {
      if (typeof capsuleAt?.x === 'number' && typeof capsuleAt.y === 'number')
        placeAt({ x: capsuleAt.x, y: capsuleAt.y });
    })
    .catch(() => undefined);
  void run(false);
}

function close(): void {
  presence?.stop();
  presence = null;
  autoRun = false;
  disarmGuard();
  defused = false;
  undefuse();
  stopSweep();
  scanToken++; // anything still in flight is ignored
  reportToken++;
  openReport = null;
  stopWatch?.();
  stopWatch = null;
  reviewStep.clear();
  current = null;
  pending = 0;
  waiting = false;
  removeHighlights();
  unmountPanel();
}

/** [Ember, 30 Nov 2026] Checks the shopper switched off in Settings: pattern ids,
 *  plus "deals" for the deal maths and "trackers" for the tracker list. */
let checksOff = checksOffFrom({});

/** [Ember, 1 Dec 2026] How sure a finding must be to show without asking: Strict shows
 *  only high confidence, Balanced high and medium, Everything all of them. Older
 *  settings ("show low-confidence findings") read as Everything. */
type Sensitivity = 'strict' | 'balanced' | 'all';
let sensitivity: Sensitivity = 'balanced';
const RANK: Record<Finding['band'], number> = { high: 2, medium: 1, low: 0 };
const FLOOR: Record<Sensitivity, number> = { strict: 2, balanced: 1, all: 0 };
/** Automatic checks are on: the header offers to stop them on this site. */
let autoOn = false;
/** [Ember, 8 Dec 2026] How long Tripwire stays with no movement from the buyer. */
let idleMs = stayMs(undefined);
let presence: Presence | null = null;

function readSensitivity(stored: Record<string, unknown>): Sensitivity {
  const s = stored.sensitivity;
  if (s === 'strict' || s === 'balanced' || s === 'all') return s;
  return stored.showLowConfidence === true ? 'all' : 'balanced';
}

async function readSettings(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get([
      'showLowConfidence',
      'sensitivity',
      'checksOff',
      'remember',
      'autoScan',
      'stayMinutes',
    ]);
    sensitivity = readSensitivity(stored);
    showLow = sensitivity === 'all';
    checksOff = checksOffFrom(stored);
    autoOn = stored.autoScan === true;
    idleMs = stayMs(stored.stayMinutes);
  } catch {
    sensitivity = 'balanced';
    showLow = false;
    checksOff = checksOffFrom({});
  }
}

interface Detected {
  candidates: Candidate[];
  deals: Deal[];
  trackers: Tracker[];
  beforeConsent: boolean;
  banners: Element[];
  reviews: ReviewCheck;
  safety: KindedNote[];
  lookups: LookupLink[];
  since: number | null;
  isShop: boolean;
  /** [Ember, 8 Dec 2026] A page there to be watched, and what it asks to watch. */
  stream: { cost: 'paid' | 'free' | 'unknown' } | null;
  delivery: DeliveryFacts | null;
  policy: Partial<Record<DeliveryPart, Element>>;
  shelf: Shelf | null;
}

function detect(): Detected {
  // [Ember, 30 Nov 2026] Only what is on screen now: closed dialogs and parked
  // widgets were turning one site's spare "Cancel" buttons into seven findings.
  // [Ember, 8 Dec 2026] The site check runs first now: it knows a streaming page and
  // its player, which the streaming tricks below are measured against.
  const addresses = addressesOnPage(document);
  // [Ember, 1 Dec 2026] The site and payment check: the address and the page.
  const where = { host: location.hostname, protocol: location.protocol, href: location.href };
  const safe = checkSafety(document, where, addresses, checksOff);
  const raw = [
    ...detectFakeUrgency(document),
    ...detectFalseScarcity(document),
    ...detectHiddenCosts(document),
    ...detectObstruction(document),
    ...detectConfirmshaming(document),
    ...detectSneaking(document),
    ...detectPriceBait(document),
    // [Ember, 1 Dec 2026] Confusing wording, hidden subscriptions, faint ad labels, a
    // pop-up with no way out, an add-on placed in the cart.
    ...detectTrickWording(document),
    ...detectForcedContinuity(document),
    ...detectDisguisedAds(document),
    ...detectNagWall(document),
    ...detectCartAddons(document),
    ...(safe.stream?.player
      ? detectClickLayer(document, safe.stream.player, location.hostname)
      : []),
    ...(safe.stream ? detectFakeControls(document, safe.stream.player, location.hostname) : []),
  ];
  const offers = findDeals(document);
  raw.push(...offers.catches);
  const candidates = prepareCandidates(
    raw.filter((c) => !checksOff.has(c.pattern) && isShown(c.el)),
  );
  const deals = checksOff.has('deals') ? [] : offers.deals.filter((d) => isShown(d.el));
  // [Ember, 1 Dec 2026] Trackers come from what the page already loaded; tag
  // managers alone do not count towards "before you answered".
  const trackers = checksOff.has('trackers') ? [] : findTrackers(addresses, location.hostname);
  const banners = checksOff.has('trackers') ? [] : pendingBanners(document, isShown);
  const beforeConsent = trackers.some((t) => t.kind !== 'tags') && banners.length > 0;
  // [Ember, 1 Dec 2026] Reviews: measured facts only.
  const reviews = checksOff.has('reviews')
    ? { notes: [], source: null, count: 0 }
    : checkReviews(document, isShown, addresses);
  const safety = safe.notes.filter((n) => n.els.length === 0 || n.els.some((el) => isShown(el)));
  const lookups =
    checksOff.has('site') || (!safe.isShop && safety.length === 0)
      ? []
      : lookupLinks(location.hostname, document, safe.isShop);
  return {
    candidates,
    deals,
    trackers,
    beforeConsent,
    banners,
    reviews,
    safety,
    lookups,
    since: safe.since,
    isShop: safe.isShop,
    stream: safe.stream ? { cost: safe.stream.cost } : null,
    // [Ember, 6 Dec 2026] What a shop's page states on delivery and returns.
    delivery: safe.isShop && !checksOff.has('delivery') ? readDelivery(document, isShown) : null,
    // [Ember, 8 Dec 2026] So the buyer need not hunt: the shop's policy links, and on a
    // page of several products the cheapest, dearest, best and lowest rated, and the
    // shop's own sort control. Not on the cart or the checkout, whose lines are no shelf.
    policy: safe.isShop ? policyLinks(document, isShown) : {},
    shelf: /^(cart|checkout)$/.test(pageKind(location.href, document.title) ?? '')
      ? null
      : readShelf(document, isShown),
  };
}

/** [Ember, 1 Dec 2026] A product page's price: shown beside a buy button, not in a cart. */
function productPrice(isShop: boolean): number | null {
  if (!isShop) return null;
  const kind = pageKind(location.href, document.title);
  if (kind === 'cart' || kind === 'checkout') return null;
  return shownPrice(document);
}

/** [Ember, 10 Dec 2026] The address the panel's last check was for. */
let scannedUrl = '';

async function run(force: boolean): Promise<void> {
  const token = ++scanToken;
  const url = location.href;
  scannedUrl = url;
  const live = (): boolean => token === scanToken && isPanelOpen();

  await readSettings();
  if (!live()) return;
  setPausable(autoOn);
  // A new check starts from the page as it is: covers come off.
  defused = false;
  undefuse();
  stopWatch?.();
  stopWatch = null;
  pendingReject = null;
  reviewStep.clear();
  reportToken++;
  openReport = null;
  closeReport();

  // [Ember, 1 Dec 2026] A block or error page has nothing to check: no score.
  if (isBlockedPage(document)) {
    if (autoRun) {
      close();
      return;
    }
    current = null;
    pending = 0;
    waiting = false;
    removeHighlights();
    onMarkerHover(highlightRow);
    renderBlocked();
    void chrome.runtime
      .sendMessage({
        type: 'SCAN_RESULT',
        result: { findings: [], trustScore: 100, trustBand: 'straightforward', offline: false },
      } satisfies ExtensionMessage)
      .catch(() => undefined);
    return;
  }

  const cached = force ? undefined : resultCache.get(url);
  if (cached) {
    // [Ember, 1 Dec 2026] The domain age follows the setting as it is now: asked again
    // below (from the answer kept on this device), so turning it on or off counts.
    current = { ...cached, safety: cached.safety.filter((n) => n.id !== 'site-age') };
    pending = 0;
    waiting = false;
    if (!checksOff.has('history')) {
      const site = await readTrend(location.hostname);
      if (!live()) return;
      current = { ...current, site };
    }
    render(false); // seen before: it appears at once (motion rule 7)
    report(cached.result);
    armCheckoutGuard();
    settleAuto();
    void addDomainAge(token);
    if (!cached.reject) startWatch(pendingBanners(document, isShown), token);
    return;
  }
  resultCache.delete(url);
  current = null;
  pending = 0;
  waiting = false;
  syncHighlights([], { stagger: 0, animate: false });
  renderScanning();
  // [Ember, 1 Dec 2026] The beam reads the page; the findings light up behind it.
  const swept = beamWanted().then((want) => (want && live() ? sweep() : undefined));

  try {
    // 1–2. Heuristics and deterministic proofs, all on this device.
    const found = detect();
    const { deals, trackers, beforeConsent, reviews } = found;
    // The shopper may answer the banner while the proofs run: listen from now.
    startWatch(found.banners, token);
    let candidates = found.candidates;
    candidates = applyDefaultCheckedProof(candidates);
    candidates = applyAsymmetryProof(candidates);
    candidates = await applyTimerResetProof(candidates);
    candidates = await applyDripPricingProof(candidates);
    candidates = await applyScarcityChangeCheck(candidates);
    // [Ember, 1 Dec 2026] Proof over days, kept on this device only.
    if (!checksOff.has('history')) candidates = await applyHistoryCheck(candidates);
    // [Ember, 1 Dec 2026] What each countdown measured, and the purchase so far.
    const timers = checksOff.has('fake_urgency') ? [] : timerViews(candidates);
    const journey = checksOff.has('hidden_costs') ? null : await applyJourney(document);
    // [Ember, 1 Dec 2026] Price history on product pages, on this device only.
    const priceNote = checksOff.has('history')
      ? null
      : await applyPriceHistory(
          location.hostname,
          location.pathname,
          productPrice(found.isShop),
          document.body.textContent.slice(0, 100_000),
        );
    const safety = priceNote ? withKinds([...found.safety, priceNote]) : found.safety;
    const { lookups, since } = found;
    await swept;
    if (!live()) return;

    // Proven tricks show now; Granite judges the rest meanwhile.
    pending = candidates.filter((c) => !c.proof).length;
    const reject = takePendingReject(); // a Reject pressed during the proofs
    current = {
      candidates,
      deals,
      trackers,
      beforeConsent,
      reject,
      reviews,
      result: merge(candidates, [], true),
      timers,
      journey,
      site: null,
      safety,
      lookups,
      since,
      isShop: found.isShop,
      stream: found.stream,
      delivery: found.delivery,
      policy: found.policy,
      shelf: found.shelf,
      verdict: null,
      buyers: null,
    };
    // [Ember, 1 Dec 2026] The domain's age, only when the shopper turned it on.
    void addDomainAge(token);
    waiting = candidates.length > 0;
    if (
      current.result.findings.length > 0 ||
      deals.length > 0 ||
      trackers.length > 0 ||
      reviews.notes.length > 0 ||
      timers.length > 0 ||
      journey ||
      safety.length > 0 ||
      reject
    ) {
      render(true);
    }

    // 3–4. Granite, through the background worker, then the final merge. Proven
    // findings go too: Granite writes their explanations.
    const { results, offline, backend } = waiting
      ? await classify(candidates)
      : { results: [], offline: false };
    if (!live()) return;
    pending = 0;
    waiting = false;
    const result = merge(candidates, results, offline);
    // [Ember, 1 Dec 2026] The site's history: this check joins it (on this device only).
    current = {
      candidates,
      deals,
      trackers,
      beforeConsent,
      reject: current.reject,
      reviews,
      result,
      timers,
      journey,
      site: null,
      // The domain's age may have arrived meanwhile: keep what is there now.
      safety: current.safety,
      lookups,
      since,
      isShop: found.isShop,
      stream: found.stream,
      delivery: found.delivery,
      policy: found.policy,
      shelf: found.shelf,
      verdict: null,
      buyers: null,
      buyersState: !checksOff.has('reviews') && reviews.count >= 5 ? 'reading' : undefined,
      backend,
    };
    // [Ember, 8 Dec 2026] The score is the average of every area, so it is worked out
    // from the whole scan; the visit is recorded with that score.
    rescore(current);
    if (!checksOff.has('history')) {
      const site = await recordVisit(
        location.hostname,
        location.pathname,
        current.result.trustScore,
      );
      if (!live()) return;
      current = { ...current, site };
    }
    resultCache.set(url, current);
    render(true);
    // The verdict is written from the brief, and the buyers' reviews add to the brief:
    // they are read first.
    void addBuyers(token).then(() => addVerdict(token));
    report(current.result);
    armCheckoutGuard();
    settleAuto();
  } catch (err) {
    console.error('[Tripwire] Scan failed:', err);
    if (!live()) return;
    if (autoRun) {
      close(); // an automatic check that failed leaves the page alone
      return;
    }
    current = null;
    pending = 0;
    waiting = false;
    removeHighlights();
    onMarkerHover(highlightRow);
    renderError();
  }
}

/** [Ember, 6 Dec 2026] The brief's rows for a scan and the findings in sight. */
function briefInput(scan: Scan, shown: Finding[]): BriefInput {
  const { reviews } = scan;
  const proven = new Set(scan.candidates.filter((c) => c.proof).map((c) => c.id));
  // [Ember, 8 Dec 2026] Extras added for the buyer that carry a price.
  const costly = new Set(
    scan.candidates
      .filter((c) => c.evidence.some((e) => e.startsWith('added-cost=')))
      .map((c) => c.id),
  );
  return {
    isShop: scan.isShop,
    stream: scan.stream,
    findings: shown.map((f) => ({
      id: f.id,
      pattern: f.pattern,
      title: f.title,
      note: f.note,
      proven: proven.has(f.id),
      cost: costly.has(f.id),
    })),
    safety: scan.safety.map((n) => ({ ...n, placed: n.els.length > 0 })),
    lowReviews: reviews.low,
    policy: Object.keys(scan.policy),
    trackers: scan.trackers,
    beforeConsent: scan.beforeConsent,
    afterReject: scan.reject?.trackers.length ?? 0,
    deals: scan.deals.length,
    reviews: reviews.notes,
    stars: reviews.stars ?? null,
    hasReviews:
      reviews.notes.length > 0 ||
      reviews.stars !== undefined ||
      reviews.source !== null ||
      reviews.count > 0,
    buyers: scan.buyers ? buyersBrief(scan.buyers) : undefined,
    buyersState: scan.buyersState,
    delivery: scan.delivery,
    buyingPage: pageKind(location.href, document.title) !== null,
    pending,
    off: [...checksOff],
  };
}

function briefOf(scan: Scan, shown: Finding[]): BriefRow[] {
  return buildBrief(briefInput(scan, shown));
}

/** [Ember, 8 Dec 2026] What to check before paying, on every page of the site. */
function beforeBuyOf(scan: Scan, shown: Finding[]): Point[] {
  return beforeYouBuy(briefInput(scan, shown));
}

/** [Ember, 8 Dec 2026] Sir's order: the Trust Score is the average of every area the
 *  brief shows. Worked out again whenever the scan gains something (Granite's answer,
 *  the buyers' reviews, what loaded after Reject), so the dial, the badge and the report
 *  always carry the same number. */
function rescore(scan: Scan): void {
  const all = scan.result.findings;
  const shown = showLow ? all : all.filter((f) => RANK[f.band] >= FLOOR[sensitivity]);
  scan.areas = areaScores(briefInput(scan, shown), all);
  const { score, held } = averageScore(scan.areas, shown);
  scan.held = held;
  scan.result = { ...scan.result, trustScore: score, trustBand: trustBandFromScore(score) };
}

/** Shows the current scan: the panel rows and the page highlights, numbered alike. */
function render(animate: boolean): void {
  if (!current) return;
  rescore(current);
  if (badged !== null && badged !== current.result.trustScore) report(current.result);
  const all = current.result.findings;
  const shown = shownFindings();
  const motion = animate && !reducedMotion();
  // Covers follow the findings shown: a finding that went away takes its cover too.
  if (defused) defuse(defuseItems(shown));

  if (isMini()) removeHighlights();
  else syncHighlights(shown, { stagger: STAGGER_MS, animate: motion });
  // [Ember, 6 Dec 2026] The buyer's brief, from the same scan the sections show, and
  // the verdict: Granite's while the brief still says what it was written from.
  const brief = briefOf(current, shown);
  const granite =
    current.verdict?.facts === verdictFacts(brief).join('\n') ? current.verdict.text : null;
  renderResults({
    brief,
    beforeBuy: beforeBuyOf(current, shown),
    watching: current.stream !== null,
    find: current.shelf ? shelfPicks(current.shelf).map(({ id, text }) => ({ text, go: id })) : [],
    verdict: granite ?? localVerdict(brief, current.stream !== null),
    findings: shown,
    trustScore: current.result.trustScore,
    trustBand: current.result.trustBand,
    offline: current.result.offline,
    backend: current.backend,
    pending,
    waiting,
    hiddenLow: all.length - shown.length,
    showingLow:
      showLow && sensitivity !== 'all' && all.some((f) => RANK[f.band] < FLOOR[sensitivity]),
    checked: current.candidates.length,
    deals: current.deals.map(({ id, text, maths }) => ({ id, text, maths })),
    trackers: current.trackers,
    beforeConsent: current.beforeConsent,
    reject: current.reject,
    reviews: current.reviews.notes.map(({ id, title, line, els }) => ({
      id,
      title,
      line,
      count: els.length,
    })),
    reviewSource: current.reviews.source,
    buyers: buyersShown(current),
    delivery: deliveryView(current),
    canReport: hasReportable(reportInput(current, shown)),
    measured: shown.filter((f) => current?.candidates.find((c) => c.id === f.id)?.proof === true)
      .length,
    // [Ember, 8 Dec 2026] Which findings a proof measured: each row says so.
    measuredIds: shown
      .filter((f) => current?.candidates.find((c) => c.id === f.id)?.proof === true)
      .map((f) => f.id),
    areas: current.areas ?? [],
    held: current.held ?? 0,
    stars: current.reviews.stars ?? null,
    timers: current.timers,
    journey: current.journey,
    site: current.site,
    defusable: defuseItems(shown).length,
    defused,
    safety: current.safety.map(({ id, level, kind, title, line, els }) => ({
      id,
      level,
      kind,
      title,
      line,
      count: els.length,
    })),
    lookups: current.lookups,
    animate: motion,
  });
}

// ── Site check extras (Ember, 1 Dec 2026) ────────────────────────────────────

function latestScan(): Scan | null {
  return current;
}

const PART_LABEL: Record<DeliveryPart, string> = {
  arrives: 'When it arrives',
  shipping: 'Shipping',
  returns: 'Returns',
};

/** What past buyers say, for the panel: without the delivery part when that check is off. */
function buyersShown(scan: Scan): ReturnType<typeof buyersView> | null {
  if (!scan.buyers) return null;
  const view = buyersView(scan.buyers);
  return checksOff.has('delivery') ? { ...view, delivery: [], mention: 0, times: null } : view;
}

/** What the page states, a row for each part found, and the promise beside buyers' times. */
function deliveryView(scan: Scan): {
  stated: { id: string; label: string; line: string }[];
  gap: string | null;
} {
  const facts = scan.delivery;
  const parts: DeliveryPart[] = ['arrives', 'shipping', 'returns'];
  return {
    stated: parts.flatMap((part) => {
      const line = facts?.[part];
      return line ? [{ id: `dlv:${part}`, label: PART_LABEL[part], line }] : [];
    }),
    gap: deliveryGap(
      facts?.arrives ?? null,
      checksOff.has('delivery') ? [] : (scan.buyers?.delivery.flatMap((d) => d.days) ?? []),
    ),
  };
}

/** [Ember, 6 Dec 2026] Past buyers' reviews, read by Granite once per scan, when the
 *  review check is on and the page shows five or more. Only reviews the shopper can
 *  see are sent, with emails and long numbers taken out. */
async function addBuyers(token: number): Promise<void> {
  if (current?.buyersState !== 'reading') return;
  const texts = reviewTexts(document, isShown);
  // Fewer than five that the buyer can see: nothing is sent.
  const reply =
    texts.length < 5
      ? null
      : await chrome.runtime
          .sendMessage<ExtensionMessage, BuyersReply | null>({
            type: 'BUYERS',
            reviews: texts.map((t) => redact(t.text)),
          })
          .catch(() => null);
  const scan = latestScan(); // the scan may have changed while Granite read
  if (token !== scanToken || !scan) return;
  const buyers = reply
    ? buildBuyers(
        reply,
        texts.map((t) => t.el),
      )
    : null;
  current = {
    ...scan,
    buyers: buyers && buyers.delivery.length > 0 ? buyers : null,
    buyersState: reply ? 'read' : undefined,
  };
  if (resultCache.get(location.href)) resultCache.set(location.href, current);
  if (isPanelOpen()) render(false);
}

/** [Ember, 6 Dec 2026] Granite's verdict on the finished brief, asked once per scan
 *  and kept with it, so a replay shows it at once. Not asked when every row is clear. */
async function addVerdict(token: number): Promise<void> {
  if (!current) return;
  const rows = briefOf(current, shownFindings());
  if (rows.every((r) => r.state === 'clear')) return;
  const facts = verdictFacts(rows);
  const text = await chrome.runtime
    .sendMessage<ExtensionMessage, string | null>({ type: 'VERDICT', facts })
    .catch(() => null);
  const scan = latestScan(); // the scan may have changed while Granite wrote
  if (!text || token !== scanToken || !isPanelOpen() || !scan) return;
  current = { ...scan, verdict: { text, facts: facts.join('\n') } };
  if (resultCache.get(location.href)) resultCache.set(location.href, current);
  render(false);
}

/** Looks up the public records and adds the note: always on the buyer's click, on an
 *  automatic scan only when the shopper turned that on. */
async function addDomainAge(token: number): Promise<void> {
  if (checksOff.has('site') || !current) return;
  const note = await domainAgeNote(location.hostname, current.since, !autoRun);
  const scan = latestScan(); // the scan may have changed while the registry answered
  if (!note || token !== scanToken || !isPanelOpen() || !scan) return;
  current = {
    ...scan,
    safety: withKinds([...scan.safety.filter((n) => n.id !== note.id), note]),
  };
  if (resultCache.get(location.href)) resultCache.set(location.href, current);
  render(false);
}

/** What the card-box reminder says: site warnings first, then the score. */
function guardVerdict(): GuardVerdict {
  if (!current) return { reasons: [], level: 'caution' };
  const reasons: string[] = [];
  const warnings = current.safety.filter((n) => n.level === 'warning');
  for (const n of warnings) reasons.push(n.title);
  const { trustScore, trustBand } = current.result;
  const shown = shownFindings();
  if (trustScore < 80 && shown.length > 0) {
    reasons.push(
      `Trust score ${String(trustScore)}, ${BAND_LABEL[trustBand].toLowerCase()}: ${shown
        .slice(0, 2)
        .map((f) => f.title.toLowerCase())
        .join(' and ')}`,
    );
  }
  if (reasons.length < 3) {
    for (const n of current.safety.filter((x) => x.level === 'caution')) {
      if (reasons.length >= 3) break;
      if (warnings.length > 0 || trustScore < 80) reasons.push(n.title);
    }
  }
  return {
    reasons: reasons.slice(0, 3),
    level: warnings.length > 0 || trustBand === 'manipulative' ? 'warning' : 'caution',
  };
}

/** [Ember, 1 Dec 2026] Before the shopper types card details on a page with warnings. */
function armCheckoutGuard(): void {
  if (checksOff.has('payment')) {
    disarmGuard();
    return;
  }
  armGuard({
    verdict: guardVerdict,
    details: () => {
      if (isMini()) expand();
      revealSafety();
    },
  });
}

// ── Automatic scanning (Ember, 1 Dec 2026) ───────────────────────────────────

const AUTO_SETTLE_MS = 1200;
const AUTO_SHOW_MS = 7000;

/** Pages the shopper did not ask about and that Tripwire leaves alone: sign-in pages. */
function skipAuto(): boolean {
  return document.querySelector('input[type="password"]') !== null;
}

async function autoAllowed(): Promise<boolean> {
  try {
    const stored = await chrome.storage.local.get(['autoScan', 'autoPaused', 'autoOpen']);
    autoOpen = stored.autoOpen === 'never' ? 'never' : 'found';
    const host = location.hostname.replace(/^www\./, '');
    const paused = Array.isArray(stored.autoPaused) && stored.autoPaused.map(String).includes(host);
    return stored.autoScan === true && !paused;
  } catch {
    return false; // the extension was reloaded under this page
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** Checks this page once it has settled, then every page the site moves to. */
function startAuto(): void {
  void autoCheck();
  // Sites that change page without loading a new one (search results, product to
  // product): each new address is checked too.
  let last = location.href;
  const onMove = (): void => {
    if (location.href === last) return;
    last = location.href;
    void autoCheck();
  };
  const nav = (window as { navigation?: EventTarget }).navigation;
  if (nav) nav.addEventListener('navigatesuccess', onMove);
  else window.addEventListener('popstate', onMove);
}

let autoSeq = 0;
/** [Ember, 1 Dec 2026] Whether an automatic check opens the full panel when it finds
 *  something ('found', the default) or always stays the pill ('never'). */
let autoOpen: 'found' | 'never' = 'found';

async function autoCheck(): Promise<void> {
  const seq = ++autoSeq;
  if (document.readyState !== 'complete')
    await new Promise<void>((resolve) =>
      window.addEventListener('load', () => resolve(), { once: true }),
    );
  await wait(AUTO_SETTLE_MS); // late prices, timers and banners
  if (seq !== autoSeq || !(await autoAllowed()) || skipAuto()) return;
  if (isPanelOpen() && !isMini()) return; // the shopper is reading it: Rescan is theirs
  autoRun = true;
  if (isPanelOpen()) void run(false);
  else open(true);
}

/** The beam plays for every scan the shopper asks for, but for an automatic check only
 *  on the first page of each site this browser session (motion rule 7). The list lives
 *  in the extension's session storage, never in the site's. */
async function beamWanted(): Promise<boolean> {
  if (!autoRun) return true;
  try {
    const stored = await chrome.storage.session.get('beamHosts');
    const seen: unknown[] = Array.isArray(stored.beamHosts) ? stored.beamHosts : [];
    if (seen.includes(location.hostname)) return false;
    await chrome.storage.session.set({ beamHosts: [...seen, location.hostname].slice(-200) });
    return true;
  } catch {
    return true;
  }
}

/** After an automatic check: the full panel if it found something, then the pill. */
function settleAuto(): void {
  if (!autoRun || !current) return;
  autoRun = false;
  const found =
    shownFindings().length > 0 ||
    current.deals.length > 0 ||
    current.reviews.notes.length > 0 ||
    // [Ember, 1 Dec 2026] Only a site warning opens the panel on its own; a caution is
    // a reason to look closer, so it waits in the pill for the shopper.
    current.safety.some((n) => n.level === 'warning');
  if (!found || !isMini() || autoOpen === 'never') return;
  expand({ quiet: true });
  autoMinimise(AUTO_SHOW_MS);
}

function takePendingReject(): RejectView | null {
  const view = pendingReject;
  pendingReject = null;
  return view;
}

/** [Ember, 1 Dec 2026] Listens for the shopper's own answer to the cookie banner. */
function startWatch(banners: Element[], token: number): void {
  stopWatch?.();
  stopWatch = null;
  if (banners.length === 0) return;
  stopWatch = watchConsent(document, banners, (view) => {
    if (token !== scanToken || !isPanelOpen()) return;
    if (current) {
      current = { ...current, reject: view };
      if (view.state === 'done') resultCache.set(location.href, current);
      render(false);
    } else {
      // Pressed before the first results: kept, shown with them.
      pendingReject = view;
    }
  });
}

// ── The evidence pack ────────────────────────────────────────────────────────

function reportInput(scan: Scan, shown: Finding[]): Omit<ReportInput, 'host' | 'page' | 'when'> {
  return {
    findings: shown.map((f) => {
      const c = scan.candidates.find((x) => x.id === f.id);
      return {
        title: f.title,
        explanation: f.explanation,
        note: f.note,
        text: c?.text ?? '',
        proven: c?.proof === true,
      };
    }),
    trackers: scan.trackers,
    beforeConsent: scan.beforeConsent,
    reject: scan.reject,
    reviews: scan.reviews.notes.map((n) => n.title),
    site: scan.safety
      .filter((n) => n.level === 'warning' || n.level === 'caution')
      .map((n) => `${n.title}. ${n.line}`),
    score: scan.result.trustScore,
    band: bandLabel(scan.result.trustBand, scan.result.trustScore, shown.length),
    areas: scan.areas ?? [],
    held: scan.held ?? 0,
    stars: scan.reviews.stars ?? null,
  };
}

function shownFindings(): Finding[] {
  const all = current?.result.findings ?? [];
  return showLow ? all : all.filter((f) => RANK[f.band] >= FLOOR[sensitivity]);
}

// ── Defuse and pause (Ember, 1 Dec 2026) ─────────────────────────────────────

/** The calm words for each pressure trick Defuse covers. Fees, pre-ticked boxes and
 *  price catches are never covered: the shopper needs to see those. */
function calmLabel(f: Finding, c: Candidate | undefined): string | null {
  if (f.pattern === 'confirmshaming') return 'No thanks';
  if (f.pattern === 'fake_urgency') {
    return c?.proof ? 'Countdown hidden: Tripwire caught it' : 'Countdown hidden by Tripwire';
  }
  if (f.pattern === 'false_scarcity') return 'Pressure claim hidden by Tripwire';
  return null;
}

function defuseItems(shown: Finding[]): DefuseItem[] {
  const out: DefuseItem[] = [];
  for (const f of shown) {
    const label = calmLabel(
      f,
      current?.candidates.find((c) => c.id === f.id),
    );
    if (label) out.push({ id: f.id, el: f.el, label });
  }
  return out;
}

function toggleDefuse(): void {
  if (!current) return;
  defused = !defused;
  if (defused) defuse(defuseItems(shownFindings()));
  else undefuse();
  render(false);
}

/** Adds this site to the list automatic checks leave alone, then steps aside. */
async function pauseSite(): Promise<void> {
  const host = location.hostname.replace(/^www\./, '');
  try {
    const stored = await chrome.storage.local.get('autoPaused');
    const list: string[] = Array.isArray(stored.autoPaused) ? stored.autoPaused.map(String) : [];
    if (!list.includes(host)) await chrome.storage.local.set({ autoPaused: [...list, host] });
  } catch {
    return; // the extension was reloaded under this page
  }
  close();
}

async function startReport(): Promise<void> {
  if (!current) return;
  const token = ++reportToken;
  const when = new Date();
  const input: ReportInput = {
    ...reportInput(current, shownFindings()),
    host: location.hostname.replace(/^www\./, ''),
    page: `${location.origin}${location.pathname}`,
    when,
  };
  // The picture first, while the page shows Tripwire's markers and findings.
  const picture = await chrome.runtime
    .sendMessage<ExtensionMessage, string | null>({ type: 'CAPTURE' })
    .catch(() => null);
  if (token !== reportToken || !isPanelOpen()) return;
  renderReport({ phase: 'writing', html: '', byGranite: false, picture: picture !== null });
  const facts = reportFacts(input);
  const reply = await chrome.runtime
    .sendMessage<ExtensionMessage, ReportReply | null>({ type: 'REPORT', facts })
    .catch(() => null);
  if (token !== reportToken || !isPanelOpen()) return;
  const summary =
    reply?.summary ??
    'I visited the website and used Tripwire, a browser extension, to check the page. Its measurements are listed below with the time they were made.';
  const byGranite = reply?.byGranite === true;
  openReport = { input, summary, text: reportText(input, summary), picture, byGranite };
  renderReport({
    phase: 'ready',
    html: reportBody(input, summary, byGranite),
    byGranite,
    picture: picture !== null,
  });
}

async function copyReport(): Promise<void> {
  if (!openReport) return;
  const r = openReport;
  let toast = 'Copied. Paste it into the complaint form.';
  let toastOk = true;
  try {
    await navigator.clipboard.writeText(r.text);
  } catch {
    toast = 'This page does not allow copying. Use Save report instead.';
    toastOk = false;
  }
  renderReport({
    phase: 'ready',
    html: null,
    byGranite: r.byGranite,
    picture: r.picture !== null,
    toast,
    toastOk,
  });
}

function saveReport(): void {
  if (!openReport) return;
  const r = openReport;
  const blob = new Blob([reportHtml(r.input, r.summary, r.byGranite, r.picture)], {
    type: 'text/html',
  });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = reportFileName(r.input.host, r.input.when);
  a.rel = 'noopener';
  a.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(href);
  }, 10_000);
  renderReport({
    phase: 'ready',
    html: null,
    byGranite: r.byGranite,
    picture: r.picture !== null,
    toast: `Saved as ${a.download} in your downloads.`,
    toastOk: true,
  });
}

/** Row click: bring the element into view, then one soft pulse (§6.5). */
function activate(id: string): void {
  // [Ember, 30 Nov 2026] A deal row takes the shopper to the offer itself.
  const deal = current?.deals.find((d) => d.id === id);
  if (deal) {
    deal.el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    return;
  }
  // [Ember, 8 Dec 2026] "The user should only tap": the low-star reviews one at a time,
  // the shop's own policy link, and a pick from the products on the page.
  const place =
    id === 'rev:low'
      ? current?.reviews.low?.els
      : id.startsWith('find:')
        ? [current?.policy[id.slice(5) as DeliveryPart]]
        : id.startsWith('shelf:') && current?.shelf
          ? [shelfPicks(current.shelf).find((p) => p.id === id)?.el]
          : null;
  if (place) {
    const els = place.filter((e): e is Element => !!e);
    if (els.length === 0) return;
    const step = ((reviewStep.get(id) ?? -1) + 1) % els.length;
    reviewStep.set(id, step);
    const el = els[step];
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    flash(el);
    return;
  }
  // [Ember, 6 Dec 2026] A row of what the page states goes to where it states it.
  if (id.startsWith('dlv:')) {
    const el = current?.delivery?.where[id.slice(4) as DeliveryPart];
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    flash(el);
    return;
  }
  // [Ember, 1 Dec 2026] A countdown row takes the shopper to the countdown itself.
  const timer = current?.timers.find((t) => t.id === id);
  if (timer && !current?.result.findings.some((f) => f.id === id)) {
    const el = current?.candidates.find((c) => c.id === id)?.el;
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    flash(el);
    return;
  }
  // [Ember, 1 Dec 2026] A site-check note visits each place it is about, one per click.
  const safe = current?.safety.find((n) => n.id === id);
  if (safe) {
    if (safe.els.length === 0) return;
    const step = ((reviewStep.get(id) ?? -1) + 1) % safe.els.length;
    reviewStep.set(id, step);
    const el = safe.els[step];
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    flash(el);
    return;
  }
  // [Ember, 1 Dec 2026] A review note visits each place it is about, one per click.
  // [Ember, 6 Dec 2026] So does a row of what past buyers say.
  const els =
    current?.reviews.notes.find((n) => n.id === id)?.els ??
    (current?.buyers ? buyersEls(current.buyers, id) : null);
  if (els) {
    const note = { els };
    if (note.els.length === 0) return;
    const step = ((reviewStep.get(id) ?? -1) + 1) % note.els.length;
    reviewStep.set(id, step);
    const el = note.els[step];
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    flash(el);
    setReviewStep(id, step + 1, note.els.length);
    return;
  }
  const finding = current?.result.findings.find((f) => f.id === id);
  if (!finding) return;
  const smooth = !reducedMotion();
  const rect = finding.el.getBoundingClientRect();
  const inView = rect.top >= 0 && rect.bottom <= window.innerHeight;
  if (inView) {
    pulseHighlight(id);
    return;
  }
  finding.el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
  if (!smooth) {
    pulseHighlight(id);
    return;
  }
  // Pulse once the scroll has settled.
  let done = false;
  const fire = (): void => {
    if (done) return;
    done = true;
    window.removeEventListener('scrollend', fire, true);
    pulseHighlight(id);
  };
  window.addEventListener('scrollend', fire, { capture: true, once: true });
  window.setTimeout(fire, 700);
}

/** [Ember, 1 Dec 2026] Outlines a review for a moment. A Web Animation on the page's
 *  own element: it ends by itself and leaves nothing behind. */
function flash(el: Element): void {
  if (!(el instanceof HTMLElement)) return;
  const ring = 'rgba(10, 132, 255, 0.9)';
  el.animate(
    [
      { outline: `3px solid ${ring}`, outlineOffset: '4px', borderRadius: '8px' },
      { outline: `3px solid ${ring}`, outlineOffset: '4px', borderRadius: '8px', offset: 0.8 },
      { outline: '3px solid rgba(10, 132, 255, 0)', outlineOffset: '4px', borderRadius: '8px' },
    ],
    { duration: reducedMotion() ? 1600 : 2200, easing: 'ease-out' },
  );
}

/** The score the toolbar badge was last given; null until a scan has reported. */
let badged: number | null = null;

/** Tells the background worker the result, for the toolbar badge. */
function report(result: ScanResult): void {
  badged = result.trustScore;
  const shown = result.findings.filter((f) => f.band !== 'low');
  const msg: ExtensionMessage = {
    type: 'SCAN_RESULT',
    result: {
      findings: shown.map(({ el: _el, ...rest }) => rest),
      trustScore: result.trustScore,
      trustBand: result.trustBand,
      offline: result.offline,
    },
  };
  void chrome.runtime.sendMessage(msg).catch(() => undefined);
}
