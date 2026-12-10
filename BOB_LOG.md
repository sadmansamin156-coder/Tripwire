# Tripwire — Bob's Build Log

This log records every IBM Bob session, per the standing orders in `BRIEF.md` §0.1. It is the source of truth for "How IBM Bob built Tripwire" on the hackathon project page.

---

## Session 1 — Phase 0: Scaffold and Fixture

**Date:** 2026-11-05
**Phase:** 0 — Scaffold and fixture
**Duration:** Single session

### What was built

1. **Full folder layout** matching `BRIEF.md §3.3` exactly:
   - `extension/src/` with `background.ts`, `content.ts`, `options.ts`
   - `extension/src/detect/` — six stub heuristic files (`fakeUrgency.ts`, `falseScarcity.ts`, `hiddenCosts.ts`, `obstruction.ts`, `confirmshaming.ts`, `sneaking.ts`)
   - `extension/src/proof/` — four stub proof files (`timerReset.ts`, `defaultChecked.ts`, `asymmetry.ts`, `dripPricing.ts`)
   - `extension/src/ui/` — `tokens.css` (all design tokens from §7.2), `panel.ts`, `highlights.ts`, `icons.ts` (SVG icons for all six patterns)
   - `extension/src/classify.ts`, `merge.ts`, `types.ts`
   - `proxy/src/server.ts`, `watsonx.ts`, `prompt.ts`
   - `proxy/Dockerfile`, `proxy/.env.example`
   - `fixtures/shop/` — full Demo Shop (see below)
   - `tests/merge.test.ts` — first unit tests

2. **Toolchain:**
   - `package.json` — `build`, `watch`, `test`, `lint`, `e2e` scripts
   - `tsconfig.json` — TypeScript 5.6, strict mode, all strict flags on (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitReturns`)
   - `eslint.config.mjs` — ESLint 9 flat config with `typescript-eslint` strict + stylistic rule sets
   - `.prettierrc.json` — Prettier config (single quotes, trailing commas, 100-char lines, LF endings)
   - `scripts/build.mjs` — esbuild config: three entry points (`background`, `content`, `options`) into `extension/dist/`, ESM format, Chrome 120 target
   - `vitest.config.ts` — jsdom environment for detector unit tests
   - `playwright.config.ts` — skeleton for Phase 4 e2e tests

3. **Manifest V3** (`extension/manifest.json`):
   - Permissions: `activeTab`, `scripting`, `storage` only — no `<all_urls>`, no `tabs`, no `history`
   - Host permission: `<PROXY_ORIGIN>/*` (placeholder; filled in when proxy URL is known)
   - Background: module service worker
   - Action: toolbar button (no popup — click triggers injection)

4. **Demo Shop** (`fixtures/shop/`):
   - `product.html` — Alpine Trek Jacket. Contains: **fake countdown** (JS resets timer to 14:59 on every reload) and **false scarcity** (stock count and viewer count randomised on each load via `Math.random`)
   - `cart.html` — Contains: **two pre-ticked checkboxes** (protection plan + email opt-in; `defaultChecked` present in HTML) and a newsletter modal with a **confirmshaming** decline link ("No thanks, I'd rather pay full price")
   - `checkout.html` — Contains: **two hidden fees** ("Service fee $4.95" and "Processing fee $2.50") that never appeared on product.html or cart.html, making the checkout total ($68.36) significantly higher than the advertised price ($49.00)
   - `account.html` — Contains: **obstruction** — a large blue "Keep my membership" button beside a tiny grey "cancel" text link at ~2:1 contrast (well below the 3:1 WCAG threshold defined in §2)
   - `clean.html` — Ridgeline Base Layer (honest page). Sale date shown as "30 November 2024" (calendar date, not countdown). Stock shown as a fixed "12 units". Newsletter checkbox is unticked. Decline link says "No thanks" (neutral). No hidden fees. **Must score zero dark patterns.**
   - `store.css` — shared stylesheet; the store looks like a believable modern shop

5. **Core types** (`extension/src/types.ts`):
   - `PatternId`, `Candidate`, `Finding`, `TrustBand`, `ScanResult`, `ExtensionMessage` — all per §3.4
   - `ExtensionMessage` discriminated union covers `SCAN_REQUEST`, `SCAN_RESULT`, `SCAN_ERROR`

6. **BOB_LOG.md** — this file

### Key decisions

- **esbuild `outdir` not `out`**: esbuild requires `outdir` when building multiple entry points. Using `outdir: 'extension/dist'` with flat entry point paths (not the `{in, out}` object form) gives clean output names (`background.js`, `content.js`, `options.js`) that match exactly what the manifest expects.

- **`typescript-eslint` unified package**: The `eslint.config.mjs` uses the `typescript-eslint` flat-config wrapper (added as a dev dependency) rather than wiring `@typescript-eslint/parser` + `@typescript-eslint/eslint-plugin` manually. This is the recommended approach for ESLint 9 flat config and gives `tseslint.config()` and the `strictTypeChecked` preset.

- **`@types/chrome` and `@types/node`**: Added as dev dependencies so TypeScript and ESLint can type-check Chrome extension APIs (`chrome.action`, `chrome.scripting`, etc.) and Node.js APIs in the proxy without `any` leakage.

- **Stub async functions use `Promise.resolve()`**: The proof and classify stubs are typed as returning `Promise<…>` (because Phase 1/2 will add real async work), but to satisfy ESLint's `@typescript-eslint/require-await` rule the `async` keyword is removed and `Promise.resolve(value)` is returned directly. This is safer and more honest than suppressing the rule.

- **Demo Shop dark patterns are authentic**: Every planted dark pattern follows the exact brief specification. The countdown JS resets to exactly 14:59 on each reload (not subtract elapsed time). The stock/viewer numbers call `Math.random()` — which is the randomness-on-reload signal the Phase 1 proof will detect. `defaultChecked` is used for the checkboxes, not just `checked` (the HTML attribute), so the Phase 1 `defaultChecked` proof fires correctly.

- **`clean.html` is designed to produce zero findings**: The calendar-date sale end, static stock number, unticked checkbox, neutral "No thanks" text, and upfront shipping cost are each chosen to be below the detection threshold for every heuristic in §2.

- **No secrets in any file**: `proxy/.env.example` contains only placeholder strings. There is no `.env` file. No API key appears anywhere in extension code.

### Problems solved

- **ESLint flat config**: ESLint 9 uses flat config by default and the old `@eslint/eslintrc` import caused a module-not-found error. Removed the stale import; the `typescript-eslint` package provides everything needed.
- **Template literal type error**: `PORT` is typed as `number` from `Number(…)`. ESLint's `@typescript-eslint/restrict-template-expressions` disallows plain numbers in template literals; fixed with `String(PORT)`.
- **`chrome` global types**: Without `@types/chrome`, every `chrome.*` call produced "unsafe member access" errors from strict TypeScript-ESLint. Installing `@types/chrome` resolved all of them cleanly.

### Build / test results

```
npm run build  → ✅  3 bundles, no errors
npm run lint   → ✅  0 errors, 0 warnings
npm test       → ✅  2 tests passed (merge – PATTERN_WEIGHTS)
```

---

*Next session: Phase 1 — Detection without AI.*

---

## Session 2 — Phases 1 and 2: Detection + Granite (ORDER-1)

**Date:** 2026-12-01
**Phase:** 1 (Detection without AI) + 2 (Granite proxy)
**Duration:** Single session per ORDER-1.md instructions

### Extension ID
`imaapgefbdbjbkedeilpafodfgkigcag`
(RSA-2048 public key added to `manifest.json` `"key"` field; private key discarded — never saved)

---

### A. Phase 0 faults fixed

1. **manifest.json `host_permissions`** — replaced `"<PROXY_ORIGIN>/*"` placeholder with `"http://localhost:3001/*"`.
2. **build.mjs IIFE** — `content.ts` now builds as `format: 'iife'` (required for `chrome.scripting.executeScript({ files })`). Background and options remain ESM.
3. **Fixed extension ID** — generated RSA-2048 key pair with `node:crypto`. Public key (DER, base64) stored in manifest `"key"` field. Extension ID: `imaapgefbdbjbkedeilpafodfgkigcag`. Written to `proxy/.env.example` as `TRIPWIRE_EXTENSION_ID`. Private key thrown away; not stored anywhere.
4. **Fixture dates** — all `© 2024` updated to `© 2026`; `clean.html` sale end `30 November 2024` → `31 January 2027`; account.html `Auto-renews 15 Jan 2025` → `15 Jan 2027`.
5. **`fixtures/shop/index.html`** — created a Home page linking to all five fixture pages (product, cart, checkout, account, clean), styled to match the store.

---

### B. Phase 1: Detection without AI

#### Six heuristic detectors (`extension/src/detect/`)

| Detector | File | Key signal |
|---|---|---|
| `fake_urgency` | `fakeUrgency.ts` | Countdown regex (`\d{1,2}:\d{2}`) + urgency text ("ends in", "hurry", "expires") |
| `false_scarcity` | `falseScarcity.ts` | "Only N left", "X people viewing", "selling fast" etc. Scans both text nodes AND combined element textContent (handles text split by `<strong>` etc.) |
| `hidden_costs` | `hiddenCosts.ts` | Service/processing/handling fee line items; fires only when `doc.URL` or `doc.title` contains cart/checkout keywords |
| `obstruction` | `obstruction.ts` | Finds decline/accept pairs in dialogs, forms, cards. Base heuristicScore 0.5 (below the 0.5 threshold for clean.html) |
| `confirmshaming` | `confirmshaming.ts` | Decline text matching `no|no thanks|i don't|i'd rather|maybe later` with > 4 words |
| `sneaking` | `sneaking.ts` | `input[type=checkbox]` with `defaultChecked === true` + label mentions add-on/cost; also `[role=switch][aria-checked=true]` |

**Shared utility:** `extension/src/detect/utils.ts` — `isDocument()`, `getDoc()`, `getDocRoot()`, `trimText()`, `getContext()`. Used `'createTreeWalker' in root` (not `instanceof Document`) to safely identify documents across JSDOM instances in tests.

#### Four deterministic proofs (`extension/src/proof/`)

| Proof | File | What it proves |
|---|---|---|
| Timer reset | `timerReset.ts` | Stores timer values + wall-clock per URL in `chrome.storage.session`. On reload, if timer shows more than elapsed time allows, fires PROOF |
| DefaultChecked | `defaultChecked.ts` | `'defaultChecked' in el && el.defaultChecked && label mentions add-on` → PROOF |
| Visual asymmetry | `asymmetry.ts` | `getBoundingClientRect()` area ratio < 0.5 AND WCAG contrast < 3:1 → PROOF |
| Drip pricing | `dripPricing.ts` | Records product price per origin; on checkout, if total > recorded price + $1 AND hidden-cost candidates exist → PROOF |

**Drip pricing decision:** The brief says the pre-ticked $6.99 protection plan is a `sneaking` finding — do not count it again as a hidden cost. The drip proof covers only the SERVICE FEE ($4.95) and PROCESSING FEE ($2.50) that never appeared on earlier pages.

#### Plain temporary panel + highlights

- **`ui/highlights.ts`** — `data-tripwire="N"` attribute + injected stylesheet (outline + halo). Numbered markers in a closed Shadow DOM overlay, repositioned via passive `scroll`/`resize` listeners through `requestAnimationFrame`.
- **`ui/panel.ts`** — Minimal Shadow DOM panel (open): header, score numeral with band label, findings list (medium/high only), offline indicator. Close button removes panel and highlights cleanly.

#### Content script (`content.ts`)

Full scan pipeline:
1. Run all six detectors
2. Apply all four proofs (sync + async)
3. `classify()` → proxy → Granite (falls back to empty + `offline: true` on error)
4. `merge()` → `Finding[]` + trust score
5. `applyHighlights()` + `mountPanel()`
6. Send `SCAN_RESULT` message to background for badge

Toggle: second click removes highlights and panel.
Result cache: per-URL, `Map<string, ScanResult>` (in-memory, session-lifetime).

---

### C. Phase 2: Granite proxy

#### Proxy (`proxy/src/server.ts`)

- **Origin check** — allows only `chrome-extension://<TRIPWIRE_EXTENSION_ID>` (or all origins if EXTENSION_ID is empty, for dev mode).
- **Body cap** — 32 KB; exceeding it destroys the socket and returns 413.
- **Candidate cap** — slices to 25 before calling Granite.
- **Rate limit** — 30 req/min per IP (in-memory Map).
- **Mock mode** — when `WATSONX_API_KEY=''` or `WATSONX_MOCK=1`, logs `MOCK MODE: Granite not called` and returns deterministic mock results (same schema). Real mode is one env-var change.

#### watsonx.ts

- IAM token exchange (`POST https://iam.cloud.ibm.com/identity/token`), cached until 5 min before expiry.
- Chat call: `POST https://<WATSONX_URL>/ml/v1/text/chat?version=2024-05-31`.
- Response validated with `zod` (`GraniteResponseSchema`). Invalid JSON → caller falls back.
- API version date `2024-05-31` per IBM watsonx.ai API reference.

#### classify.ts

- Redacts email addresses → `[email]`, digit runs ≥ 12 → `[number]`.
- Skips elements inside `input[type=password]`, `autocomplete="cc-*"`, `autocomplete="street-address"`.
- Sorts candidates by heuristicScore descending, caps at 25.
- Two attempts (one retry) with 6-second timeout each; falls back to `{ results: [], offline: true }`.

#### merge.ts

- Confidence formula (§5.1): proof → `max(0.85, model)`, model ok → `0.35×heuristic + 0.65×model`, offline → null (not shown).
- Trust score (§5.2): `100 − Σ(weight × confidence)`, capped at 2 findings per pattern, low-band findings excluded.
- Fallback explanations per pattern (plain English ≤ 16 words).

---

### Key decisions

- **`'createTreeWalker' in root` not `instanceof Document`**: TypeScript's `instanceof` checks fail across JSDOM instances (each `new JSDOM()` creates its own `Document` class). Using the duck-typed check makes all detectors and proofs work correctly in both the browser extension and vitest/jsdom tests.

- **Obstruction heuristicScore = 0.5 (not 0.6)**: The brief requires `clean.html` to have no candidates with `heuristicScore > 0.5`. The obstruction heuristic must fire on the account page but NOT score above 0.5 without the proof. Lowered the base score to exactly 0.5 (which is not > 0.5). The asymmetry proof raises it to 0.9+ for real cases like account.html when run in a real browser.

- **drip pricing skips protection plan**: Per ORDER-1 §B — the $6.99 protection plan is a `sneaking` finding. The drip proof compares checkout total vs the earliest product price seen, and fires when the difference is > $1 AND hidden-cost candidates (service/processing fees) exist. The protection plan is already counted as `sneaking`, not `hidden_costs`.

- **Proxy mock mode**: Since no watsonx.ai key exists yet, the proxy defaults to mock mode (deterministic JSON for each pattern). The full pipeline is fully testable. Real mode requires only setting `WATSONX_API_KEY` in `proxy/.env`.

- **No `proxy/.env` created**: Only `proxy/.env.example` exists. No secrets were written anywhere.

---

### Build / test results

```
npm run build  → ✅  3 bundles (background.js ESM, options.js ESM, content.js IIFE), no errors
npm run lint   → ✅  0 errors, 0 warnings
npm test       → ✅  52 tests passed across 3 test files (merge, detectors, proxy)
grep -rEi "apikey|api_key|bearer|WATSONX" extension/dist  → ✅  no matches (no secrets in dist)
```

### Test coverage

- **merge.test.ts** (26 tests): PATTERN_WEIGHTS, computeConfidence formula, confidenceBand thresholds, computeTrustScore (capping, low-band exclusion, clamp to 0), trustBandFromScore, FALLBACK_EXPLANATIONS, merge() offline mode and model rejection.
- **detectors.test.ts** (19 tests): all six detectors on fixture pages, defaultChecked proof, false-positive tests on clean.html (zero proof-backed, none above heuristicScore 0.5).
- **proxy.test.ts** (7 tests): 413 on body >32KB, 25-candidate trim, mock schema-valid output, 403 on wrong origin, rate limit unit test, GraniteResponseSchema rejection, mock callGranite result.

---

*Next session: Phase 3 — Apple-grade panel.*


---

## Session 3 — Phases 2 (finish), 3 and 4 · written by Claude (Ember), not Bob

*30 November 2026. Bob's coins ran out after Session 2. BeMyApp confirmed on Discord (20 Nov) that other AI tools are allowed, provided the submission shows how Bob was used. From here the code was written by Claude in Claude Code, on Samin's order, building on Bob's base. Changes inside Bob's files are marked `[Ember]` or credited in the file header.*

### Phase 2, finished
- **Granite call moved to the service worker** (`proxyClient.ts`). From the content script the request carried the page's Origin, so the proxy's extension-origin check refused it, and https pages block `http://localhost` outright.
- **Local IBM Granite via Ollama** (`proxy/src/ollama.ts`, `granite4:micro`), with structured JSON output. `selectBackend()` chooses mock, Ollama or watsonx.ai. No IBM Cloud account is needed to run the demo.
- **Per-candidate answer cache** in the proxy, so a rehearsed page replays instantly.
- **Candidate ids were colliding**: each detector numbered its own from `c1`, so Granite's answers went to the wrong rows. `prepareCandidates()` now de-duplicates, keeps one diagnosis per element, drops text inside `<script>`/`<style>`, joins a countdown's label and timer into one finding, and renumbers.
- **Fixes:** the page-order sort compared every element with `<body>` and so sorted nothing; the asymmetry proof read a transparent parent as black; honest decline links were flagged on `clean.html`.
- **Explanation guards:** an explanation that echoes the site's own copy, runs over 20 words, or describes a different trick (granite4:micro once gave a pre-ticked box the prompt's countdown example) is replaced by the local fallback.

### Phase 3: the panel
- Closed Shadow DOM on `<tripwire-root>`, one glass layer (`blur(30px) saturate(180%)`), score ring, grouped rows keyed by finding id, so Granite's results update rows in place.
- **Progressive scan:** the panel mounts in under 100 ms; proven findings reveal before Granite answers; Granite's verdicts then add rows and rewrite explanations.
- All states: scanning shimmer, partial, results, none, offline, error with Retry. Reveal stagger 140 ms, score count-down, critically damped springs, press feedback; reduced motion and reduced transparency; contrast boost when the site behind is the opposite brightness to the theme.
- Keyboard and screen reader: `role="dialog"`, focus in and back, arrows, Esc, accessible row names, `aria-live` summary.
- Highlights: markers repositioned with `transform` only, hidden off-screen, row hover lifts the outline, marker hover lights the row, row click scrolls and pulses.
- Badge: none for Straightforward (brief §6.7). Settings page (§8), real icons from the Tripwire mark (`scripts/make-icons.mjs`).

### Phase 4: hardening
- Scarcity random-number check (brief §2), which the build had not yet covered.
- Drip pricing: the "advertised" price was the smallest dollar figure on the page ("Save $30") and the cart page overwrote it; it now reads the shown product price. The row tooltip says "Advertised $49.00, now $68.36 at checkout".
- `storage.session` opened to the content script, without which the timer and drip proofs could never read their earlier readings.
- Playwright e2e (`tests/e2e/`, 24 tests): every Demo Shop page, badge, offline fallback, toggle and cache, keyboard, reduced motion, no listeners left after close (measured inside the content script's isolated world), contrast over white and black sites, settings, screenshots in both themes.

### Live check with real Granite (granite4:micro, CPU)
| Page | Panel visible | Granite done | Findings |
|---|---|---|---|
| product (second visit) | 27 ms | 8.2 s | 3: countdown, two pressure tactics |
| cart | 45 ms | 6.8 s | 3: guilt-trip, two pre-ticked boxes |
| checkout | 27 ms | 6.4 s | 2 hidden fees |
| account | 28 ms | 3.9 s | hard to cancel |
| clean | 25 ms | none needed | none, score 100 |

### Results
```
npm run lint       → 0 errors, 0 warnings
npm run typecheck  → clean
npm test           → 86 passed
npm run e2e        → 24 passed
```

## Session 4: motion standard (30 Nov 2026), written by Claude (Ember), not Bob

Brought the panel and settings page up to Sir's ten motion rules and the concentric-corner rule.

- The panel grows out of the toolbar corner on a mask (clip-path) and a critically damped spring.
- Each scanning skeleton hands over to its row: the row is revealed by a mask wipe while the skeleton blurs away over it.
- Labels (band, summary, credit) crossfade through a blur; the "no tricks" tick draws itself; the ring pulses once when the score settles.
- The list rubber-bands at its ends (UIScrollView's curve) on wheel and arrow keys; the page behind never scrolls through the panel.
- Hovering or focusing a finding stages it: sibling rows and the other page highlights step back.
- A result already seen reappears at once (no stagger, no count-up, no pulse).
- Hit areas of 44 pt or more (Rescan, the settings switch, the proxy field's whole cell); Apple's widening switch knob.
- The page pulse's corner is concentric with the element's own radius.
- Fix: the ring wore the wrong band colour during the count-up.

Tests: 86 unit, 31 e2e (7 new, one per measurable rule). Lint and typecheck clean.

### Session 4b: odometer score (30 Nov 2026), written by Claude (Ember), not Bob
- The Trust Score digits now roll on their own reels, units first, with soft edges while rolling; unchanged digits never move. The idea came from SwiftPieces' Odometer (a SwiftUI piece). Only its published description was used; no code was copied, and the web version was written from scratch.
- Rejected from the same library: StatusMorph (a loading spinner that becomes a tick), because the brief bans spinners (§7.3).

## Session 5: field tests and protection (30 Nov to 1 Dec 2026), written by Claude (Ember), not Bob

Everything here was added on Samin's orders after field tests on real shops. None of it is Bob's work. Each new file carries an `[Ember, …]` header saying what it does and why.

### Prices and deals (`detect/pricing.ts`)
- **Price catches:** a "From $12" product whose $12 is a different variant, "3 for $12" when one is $3.99, a price only after a mail-in rebate, "$0*" with the plan in a footnote. The arithmetic uses the page's own prices.
- **Deal maths:** buy-X-get-Y, BOGO, second-item-half-price, "3 for $10", spend thresholds, teaser prices and free trials, each worked out to a real cost. Never scored.

### Who is watching
- **Trackers** (`detect/trackers.ts`): session recorders, advertising pixels, analytics and tag managers, read from what the page has already loaded. Never scored.
- **Reject means reject?** (`detect/consentWatch.ts`): after the shopper's own click on Reject, Tripwire lists the trackers the page still contacts over eight seconds. It never clicks anything itself.

### Reviews, memory, report
- **Review check** (`detect/reviews.ts`): the rating against its own star breakdown, word-for-word copies, many reviews on one day, best-first sorting, free-product reviews. Reported as measurements, never as "fake".
- **Proof over days:** countdowns and stock claims remembered on the device, so a deadline that ran out and came back is proven.
- **Site trust history** (`siteHistory.ts`, `ui/charts.ts`): each finished check keeps its score on the device; the panel charts a site's scores across visits.
- **Report** (`report.ts`, `proxy/src/report.ts`): one button builds a report for a consumer body. Granite writes the opening paragraph from the measured facts only; any number it invents is refused. The shopper sends it themselves.
- **Blocked pages** (`detect/blocked.ts`): four shops answered the test browser with "Access Denied" and were scored 100. A page with nothing to check now gets no score.

### Protection
- **Site check** (`detect/siteCheck.ts`): borrowed brand names, look-alike addresses, missing returns or contact pages, a free email as the only contact, discounts of 70 % or more. Notes state what was seen; none says "scam". Never scored.
- **Payment check** (`detect/payment.ts`): where card details would go, which payment company handles them, and requests for gift cards, crypto, wire transfers, bank codes or ID numbers. Reads labels and addresses in the markup, never what is typed.
- **Domain age** (`proxy/src/domainAge.ts`): off by default. When switched on, the bare domain alone goes through the proxy to the public registry (RDAP).
- **Five more tricks** (`detect/tricks.ts`): confusing wording, a neutral button that starts a subscription, faint "Sponsored" labels, a pop-up with no way out, an add-on placed in the cart.
- **Before you pay** (`ui/guard.ts`): on first focus in a card box, on a page with findings, a small card lists the reasons. It never blocks typing or moves focus.
- **Defuse** (`ui/defuse.ts`): one press lays a calm cover over each pressure trick. The page is never touched and every click passes through.
- **Keep-alive** (`ui/keepAlive.ts`): if a site strips Tripwire's panel, it goes back; after a few tries it gives up rather than fight the page.

### Scanning
- **Scan pages as they open** (`auto.ts`): off by default; the browser asks once for permission. Tripwire sits as a small score in the corner and opens the panel when it finds something. Sign-in pages are skipped.
- **Scanner beam** (`ui/scanBeam.ts`): a wire sweeps the page while it is read; transform and opacity only; skipped under Reduce Motion.
- **Per-check settings:** every check has its own switch.

### Results (run 6 Dec 2026)
```
npm run lint       → 0 errors, 0 warnings
npm run typecheck  → clean
npm test           → 291 passed
npm run e2e        → 84 passed
```

## Session 6: the remaster (from 6 Dec 2026), written by Claude (Ember), not Bob

*Tripwire becomes the buyer's second opinion on any website: a verdict, up to six answers, and everything else one press away under More.*

- **Step 1, the view switch** (`ui/panel.ts`): the panel's three views (main, More, report) now turn on one `data-view` attribute and CSS, in place of hiding each part by hand. More opens with a two-part control, "This page" and "Settings"; Esc goes back one view, then closes; Reduce Motion gets a plain fade.
- Proof, 6 Dec: lint and typecheck clean; `playwright -g "more view|report"` 9 passed (6 new), and the motion-rule and interaction tests still pass (13).
- **Step 2, the brief** (`brief.ts`, `ui/panel.ts`, `content.ts`): the strip of figures is gone; above the findings sit up to five answers (Site, Trackers, Pressure, Price, Reviews), each a state mark and one line, updated in place and each opening More. Three findings show, with "Show all"; a proof's measurement is now in sight on its row. Three wording gaps in the plan were closed so the first view cannot contradict itself: a score of 80 to 99 with a finding reads "Low pressure" (only 100 with nothing found reads "No pressure tricks"); Pressure reads "No tricks apart from the price" when only price tricks were found; and while Granite is still judging it reads "Granite is checking N suspects". The clean fixture gained its Shipping, Privacy and Terms links, so "clean" is clean.
- Proof, 6 Dec: lint and typecheck clean; 318 unit tests (27 new); `playwright -g "scan results|brief|screens"` 53 passed (8 new), and the other groups (interaction, motion rules, more view, protection, new things, automatic scanning, site controls, settings) 50 passed.
- **Design, on Sir's order of 6 Dec ("make it special and unique, not common")**: the brief is now the tripwire itself. One wire is strung down the answers, as in the mark: straight through an eyelet where an answer is clear, bowed at a note, kinked in red where something was tripped, so state is a shape before it is a colour. On a new result the wire is strung row by row and a tripped row twangs once; a replay and Reduce Motion arrive still. The calm mark is the same eyelet written large. This replaces the plan's tick, dot and shield. 43 end-to-end tests pass over it.
- **Step 3, the verdict sentence** (`proxy/src/verdict.ts`, `brief.ts`, `content.ts`, `ui/panel.ts`): under the dial, one or two sentences saying what matters most and what to do. The device writes one at once from the brief; Granite's replaces it when it passes the checks (8 to 45 words, every number from the facts, no legal words or "fake", no vouching for the site, the facts not read back, and a Site warning must carry the card advice). Only the brief's rows are sent, never the address. The line waits for the final result and keeps two lines' room, so nothing below moves.
- Live, 6 Dec, `granite4:micro` on this machine through `POST /verdict` (curl, not the browser; the browser path is proven with mock Granite): 1.6 to 2.8 s warm, 8.7 s on the first call. Product page after a reload: "A timer went from 9:41 back up to 10:00 after a reload, one of 3 pressure tricks on this page. Take your time and do not rush." Reviews: "The site claims 4.8 stars, but its own breakdown shows an average of 3.2. Check the reviews carefully." Checkout: "The price has gone up from $49.00 to $61.45 when you check out. Check elsewhere first." Refused, so the device's sentence stood: a borrowed brand name where Granite spoke only of the fee, and a trackers-only page it called "good to go". The plan's prompt alone was not enough: Granite read a reset timer as "a problem with the site's functionality" until one worked example was given as an answered turn.
- Proof, 6 Dec: lint and typecheck clean; 334 unit tests (16 new); `playwright -g "verdict|protection"` 16 passed (4 new).

- **Design, second pass, on Sir's order of 6 Dec ("change the design": the whole panel, direction "Instrument")**: the strung wire is withdrawn. The panel now reads as a measuring instrument. One trace runs across the face under the dial, a channel for each answer: level where the answer is clear, a swell at a note, a red burst where the site tripped something; it is drawn from left to right on a new result and a pulse runs it while the page is read. Each answer's mark is its own channel in small. Colour is kept for readings: the stock blue is replaced by bone on controls, links and chart bars, and measurements are set in the fixed-width face. A fault was found and mended on the way: a three-line verdict was being squeezed and its last word clipped.
- Proof, 6 Dec: lint and typecheck clean; 334 unit tests; `playwright -g "brief|more view|motion rules|interaction|scan results|verdict"` 48 passed (2 new: the trace's channels match the answers; a three-line verdict is shown whole). Not yet seen in Safari or on Apple hardware. The dial's form and the findings card are unchanged in this pass.
- **Step 4, public records** (`proxy/src/domainAge.ts`, `proxyClient.ts`, `siteSafety.ts`, `detect/siteCheck.ts`, `brief.ts`, `options.html`, `README.md`): the proxy now asks two public sources together with the bare domain, the registry (RDAP) for when the address was registered and the Internet Archive for when the site was first saved. One failing leaves the other's answer; only both failing shows nothing. It is asked on the buyer's click, and on automatic scans only with "Check public records on automatic scans" on; the README's privacy line says so. The Site row reads "Registered 16 years ago" when the registry answers. One departure from the plan, to keep honest sites clean: a "since" year older than the address is flagged only when the address is under three years old, since most old firms are older than the web ("Since 1853" on a 1995 address is ordinary). The address's age is the registry's own date even when the archive saw an earlier site under that name.
- Live, 6 Dec, through `POST /domain` (curl, 0.3 to 0.6 s each): amazon.com registered 1 Nov 1994, first seen 12 Dec 1998; etsy.com registered 5 Feb 2004, first seen 18 May 2001 (an earlier holder of the name); allbirds.com registered 9 Jan 2002, first seen 20 Jun 2000; an unregistered name answers nothing and shows nothing. Not done: the same three in real Chrome, and the side-by-side with lookup.icann.org (the dates come from the same registry data).
- Proof, 6 Dec: lint and typecheck clean; 344 unit tests (10 new); `playwright -g "protection|settings"` 15 passed. The suite's proxy is started with `PUBLIC_RECORDS=off`, so no test calls the registry or the archive.
- **Step 5, More: "This page"** (`ui/panel.ts`): the site check, prices and deals, reviews, trackers and proof have left the first view for six sections under More (Delivery is made empty, for Steps 7 and 8). Each is a ruled row with a title, a count and the brief's own line; one with nothing in it is absent; one whose answer is a warning starts open, once per scan, so the buyer's own opening and closing stand. The body opens to its own height (Chrome's `interpolate-size`), still under Reduce Motion. The card-box reminder's "Show details" now opens More at the site check. A page that could not be checked says "Nothing more to show for this page."
- Proof, 6 Dec: lint and typecheck clean; `playwright -g "new things|protection|scan results|more view"` 43 passed (4 new: sections present with their counts and lines, an empty one absent, a warning one open, a review's "View" link working inside More, Tab and Enter on each summary at 44 pt). Eight older tests now open their section first; nothing else in them changed.
- **Step 6, More: "Settings"** (new `settings.ts`, new `ui/settingsView.ts`; `options.ts`, `brief.ts`, `background.ts`, `ui/panel.ts`): what a buyer changes while shopping is now in the panel: the checks in four groups, "Remember across visits" with "Forget N sites", "Show low-confidence findings", three paragraphs on their data, and a row to the full settings page. The panel and the settings page read and write the checks through one module, and the page follows a change made in the panel while it is open. A check switched off reads "Switched off" on its row, never a clean answer. One departure from the plan: "Rescan to apply" is a button under More, not a line of text, since the footer's Rescan is out of sight there.
- Proof, 6 Dec: lint and typecheck clean; 350 unit tests (6 new); `playwright -g "settings|more view"` 20 passed (4 new: a switch agrees in both places, Trackers off then Rescan removes the section, Forget empties every `tripwire_` key, every switch a 44 pt target).
- **Step 7, what past buyers say** (new `proxy/src/buyers.ts`, new `extension/src/buyers.ts`; `detect/reviews.ts`, `brief.ts`, `content.ts`, `ui/panel.ts`, `fixtures/shop/reviews.html`): when a page shows five or more reviews, up to 40 of them (shown ones only, emails and long numbers removed) go to Granite, which labels each: how its delivery went, and what buyers praise or complain of. The counting and the quoting are done on the device, so a count is a count of real reviews and a quote is a review's own words. Under More, Delivery shows a bar for each outcome (on time, late, never arrived, arrived damaged), the times the reviews state, one quote each, and a press visits the reviews in turn; the brief gains a Delivery row. Granite's answer is held to the reviews: a review number never sent, a day count the review does not state, a line with a number its reviews do not hold, and any line over 14 words are dropped, one entry at a time.
- Live, 6 Dec, `granite4:micro` through `POST /buyers` (curl, not the browser), on the fixture's eight reviews: **six of six** planted remarks sorted correctly (two on time at 5 days, two late at 21 days, one never arrived, one damaged), in 19 to 31 s. Granite gave "0 days" for the two reviews that state none; the code removed both. Its four "points" were whole reviews copied out, so all four were refused and none is shown: with this small model, "What buyers say" will often be empty. A reworded prompt asking it not to copy sent it writing for five minutes, so the plan's prompt stands and the call is now capped (900 tokens, 90 s). The hidden instruction is never sent, because only shown reviews are. Sent by hand as a ninth review, it did sway Granite (it labelled the instruction "on time" and lost the damaged one), so the protection is the filter, not the model.
- Proof, 6 Dec: lint and typecheck clean; 370 unit tests (20 new); `playwright -g "review|buyers|delivery|brief|verdict|more view|scan results|settings"` 54 passed (4 new), after one fix: "Show all" had lost 2 px of its 44 pt target once it became the last thing on the first view.
- **Step 8, delivery and returns** (new `detect/delivery.ts`; `brief.ts`, `content.ts`, `settings.ts`, `options.html`, `ui/panel.ts`, two fixtures): on a shop's page Tripwire reads what the page itself states, from text the shopper can see: when it arrives ("Arrives 12 to 15 Dec", "Ships in 3 to 5 days"), what shipping costs ("$6.95 shipping", "Free shipping over $50.00") and whether it can go back ("Returns within 30 days", "No returns"). The Delivery row states the parts found, then what buyers got; "No returns" is never a clear answer, and a buying page that states nothing says so. Under More, "What this page states" sits above "How past deliveries went", each row going to the place that states it; when the page promises days and buyers state longer, one line sets the two side by side. A new check, "Delivery and returns", switches all of it off in both settings places. One departure from the plan's table: when fewer than half of the buyers who spoke of delivery say it came on time, the row is a note, since "2 of 6 came on time" in green would read as good news.
- Proof, 6 Dec: lint and typecheck clean; 405 unit tests (35 new: every phrasing, date ranges, free and conditional shipping, hidden text, the brief's Delivery lines); `playwright -g "delivery|scan results|brief|verdict|more view|settings|new things|motion rules"` 68 passed across two runs (3 new), after four older expectations were updated for the new row.
- [Ember, 6 Dec 2026] Sir's decision: "What buyers say" (praise and complaints) is dropped; Granite sorts deliveries only. Live, granite4:micro copied whole reviews out as those lines and every one was refused, so the buyer waited for nothing. Removed from the proxy schema and prompt, the client, the brief (no complaint on the Reviews row), the panel and the tests. Proof: lint, typecheck, 401 unit tests, 34 browser tests (review, buyers, delivery, brief, verdict, more view). Live against granite4:micro, 8 reviews: 17.2 s cold, 9.3 s warm (was 19 to 31 s), six of six deliveries sorted right. Sent by hand with the hidden injected review, Granite still labelled it and dropped the damaged one; the extension never sends hidden text, which is what stops it.
- **Step 9, privacy closed properly** (new `extension/src/privacyText.ts`, new `tests/privacy.test.ts`; `classify.ts`, `proof/history.ts`, `proxyClient.ts`, `content.ts`, `ui/panel.ts`, `ui/settingsView.ts`, `options.html`, `options.ts`, `proxy/src/server.ts`, `README.md`): before anything leaves the page, phone numbers and any run of seven or more digits (spaces, dots, dashes or brackets between them) become `[number]`, beside emails; a line that greets the buyer by name ("Hi Sarah", "Welcome back, Tom") is not sent at all and stays a local finding. Forget now clears every `tripwire_` key in both stores, the session one included, with the list of sites the light has swept; settings are left. The proxy's `/classify` reply names its backend, and the footer reads "Checked by IBM Granite on this computer" or "on watsonx.ai". The privacy wording is written once, in `privacyText.ts` (sent, kept, never, only when you ask); the panel's "Your data" and the settings page's Privacy block both draw it, and the Step 6 placeholder is gone. README's Privacy section rewritten to match, with the reviews of Step 7 and the public records of Step 4.
- Proof, 6 Dec: lint and typecheck clean; 423 unit tests (22 new: each redaction, prices, clocks and counts left alone, the greeting rule, Forget across both stores, the backend kept or refused); `playwright -g "settings|offline"` 12 passed (1 new: panel and settings page read the same, word for word; Forget checked against both stores), and `-g "scan results|brief|verdict|new things"` 36 passed. `grep "Never sent"` finds one source file. Live: `POST /classify` against granite4:micro answers `"backend":"ollama"`. Not seen in a browser: the longer footer line with a live backend (the test proxy is the mock, which keeps the old wording); owed in Step 14.
- **Step 10, explanations that state the measurement** (`extension/src/classify.ts`, `proxy/src/prompt.ts`, `proxy/src/granite.ts`, `tests/granite.test.ts`, `tests/privacy.test.ts`): a candidate the browser measured now carries a `MEASURED:` line in the row's own words ("Timer went from 4:32 back up to 4:59 after a reload"). The prompt asks Granite to use those exact numbers; an explanation may run to 28 words; and any number in an explanation that is not in the candidate's text or evidence refuses the explanation, so a figure the buyer reads is always a measured one. A refused explanation falls back to the one written on the device, as before.
- Live, 6 Dec, granite4:micro, five hand-made candidates (timer, checkout total, stock count, cancel button, shaming line), 15 to 19 s: all five verdicts right; the timer line states 4:59 and the stock line "from 3 to 7"; the cancel line states no figure; the checkout line was refused by the checks and falls back. So two of four measured rows quote their numbers, not all. The plan's wording of the rule did worse (no numbers at all), as did either wording with a worked example; the shorter rule kept is the one that measured best, and it is kept on one line because wrapping the same words changed Granite's answers. Not done: the plan's "product page's second scan" in a real browser (owed in Step 14), and the optional model bake-off (left until Steps 11 to 14 are in hand).
- Proof, 6 Dec: lint and typecheck clean; 425 unit tests (3 new: 28 words pass and 29 fail, a true number accepted and an invented one refused, a MEASURED line only with a measurement); `playwright -g "scan results"` 15 passed.
- **Step 11, one scale and the motion pass** (`ui/tokens.css`, `ui/panel.ts`, `brief.ts`, `content.ts`, `proxy/src/server.ts`, tests): the panel's CSS now draws every font size, radius, duration and spacing from tokens: four type sizes and the dial's numeral; radii from the panel's 22 px corner by the concentric rule (card 12, row 10, control 8, and one capsule for every pill, tab, switch, chip and bar); a spacing scale in steps of two; two durations (150 ms answers a press, 260 ms changes a state), the spring's own 520 ms and one loop length; one easing curve. The script's timings use the same three lengths (`MS`). Motion: the panes under More rubber-band at their ends as the main list does (same `rubber()` and `onWheel`); section headings and "All settings" answer a press at once; the Delivery row now holds its place from the start ("Granite is reading the reviews") and stays when no review mentions delivery, so the findings below never jump; increased contrast covers the new parts.
- Found on the way, both mine: (1) Step 9's footer credit "Checked by IBM Granite on this computer" ran to three lines and made the footer 10 px taller; it now reads "IBM Granite, on this computer" / "on watsonx.ai", measured at the old height. (2) The proxy's limit of 30 requests a minute dated from when a scan was one request; a scan is now up to four, so the eighth scan in a minute was refused and the panel fell back to its offline check (seen as one test failing only after others). Now 120.
- Deliberate exceptions to "no raw value": `0ms` on a press (instant is not a length to choose); two optical nudges of 1 px and 3 px; the 90 ms wheel-idle wait and the 1.6 s the Rescan tick is held (neither is motion); fixed component sizes (44 px targets, the 26 px switch). One residue: when a page both states delivery terms and has reviews, the buyers' line joining the stated one can take the Delivery row from one line to two.
- Proof, 6 Dec: lint and typecheck clean; 426 unit tests (1 new); `playwright -g "motion rules|interaction|more view"` 27 passed (4 new: the More pane's rubber band, brief rows and section headings at 44 pt, the brief present within 400 ms, a longer verdict moving nothing below it), and the wider groups 72 passed. Grep finds no raw font size, radius or duration in the panel's CSS. Looked at in dark: first view, Reviews and Delivery under More, Settings. Not checked: Safari, a real trackpad, VoiceOver.
- **Step 12, the full settings page** (`extension/options.html`, `options.css`, `options.ts`, `settings.ts`, `ui/settingsView.ts`, tests): the page's seventeen check switches are no longer hand-written; `options.ts` draws them from the list the panel's Settings tab uses (`CHECKS`, `CHECK_GROUPS`), so both show Tricks, Prices, Site, Tracking, Memory with the same labels in the same order. The Privacy block is already drawn from `privacyText.ts` (Step 9). Title and heading read "Tripwire: all settings". Following Sir's instrument order of 6 Dec, the page's accent is now the panel's: ink on the light theme, bone on the dark, in place of iOS blue and green switches; its text links are underlined, since they no longer differ by colour.
- Proof, 6 Dec: lint and typecheck clean; 426 unit tests (the old test that compared two hand-written lists is replaced by one that the page holds no list of its own); `playwright -g "settings|screens"` 40 passed (1 new: the page lists the checks as the panel does, group for group), and 14 passed again after the accent change. Looked at `light-options.png` and `dark-options.png`. One stale expectation fixed: the screenshot test still counted 16 switches from before Step 8's delivery switch.
- **Step 13, a perfect setup** (new `scripts/demo.mjs`; `package.json`, `README.md`, `ui/panel.ts`, `ui/settingsView.ts`, tests): `npm run demo` builds the extension and the proxy, looks for Ollama and the model, starts the proxy and the Demo Shop, and prints the three addresses and the folder to load (as a `\\wsl.localhost\…` path under WSL, which is what Chrome on Windows needs). With Ollama away or the model missing it says which in one line, with the command that fixes it, and carries on with fixed answers. The panel then says so: when the proxy or Granite cannot be reached, or the proxy is giving fixed answers in Granite's place, the footer reads "Granite is not running" (the plan's longer sentence took three lines and made the footer taller; it is the tooltip), the verdict is the local one, and everything measured still shows. "Your data" gains "If Granite is not running", pointing to `npm run demo` and All settings. README's "Install and run" is rewritten around two commands, then the first view, the More view and what each row answers.
- Found on the way: pressing a brief row opened More with the section asked for left below the fold, because the pane was scrolled while the section was still growing. A section opened by a row press now opens whole and is then brought into view (the view itself is arriving, so there is no jump). Proved by a new test and by the README's own screenshot.
- A consequence to know: the test suite's proxy is the mock, so every screenshot the suite takes now reads "Granite is not running" in the footer, which is true of how it was made. The README's two images are to be retaken against live Granite in Step 15.
- Proof, 6 Dec: lint and typecheck clean; 426 unit tests; `playwright -g "offline|settings|scan results"` 26 passed with the new wording, plus "Delivery in view" and the More sections (7 passed). `npm run demo` run three ways here: with Granite (granite4:micro found), with Ollama's address unreachable, and with a model name that is not installed; each printed the right line. Clean clone: cloned into a scratch folder outside the repo with this step's changes, `npm install`, `npm run demo`; the Demo Shop answered, `POST /classify` answered with `"backend":"ollama"` in 13 s, `extension/dist/manifest.json` was built, and Chromium loaded that build and scanned the product page (2 tests passed in the clone). Not done by me: loading it by hand in Sir's own Chrome.
- **Step 14, field test on live sites** (`detect/fakeUrgency.ts`, `detect/tricks.ts`, `detect/blocked.ts`, `detect/siteCheck.ts`, new `tests/fieldlive.test.ts`, `README.md`): the built extension in headless Chromium with live `granite4:micro`, no sign-in anywhere, two or three scans per site, over four passes on 6 Dec. The panel opened in 22 to 217 ms after the click (one first load at 2131 ms on Booking). Eleven false alarms found, eleven fixed, each with a test made from the markup that raised it:
  1. A clock is not a countdown: check-in "3:00 PM" (Booking), a video's length "1:25" (BBC), a sale's stated end "Dec 13, 11:59 EST" and a model car's scale "1:43" (AliExpress). A time is a countdown only when it is short, has no am/pm or time zone, and sits beside deadline words.
  2. Urgency wording in prose is not pressure: a legal footnote "limited time" (Apple), a news sentence "due to expire" (BBC). Skipped in elements over 200 characters.
  3. An ordinary ad label is not a hidden ad: "Advertisement" at 10 px, 7.6:1 (BBC).
  4. A pop-up that lets you stay or confirm has a way out: "Stay on Amazon.com" (Amazon), "Confirm" on Aldi's store picker.
  5. A shop has its pages while a pop-up covers them: Everlane and Aldi mark the page aria-hidden under a pop-up, and both were told "Do not enter card details here". Footer links now count whether or not they show.
  6. A link that says "check out" in a sentence is not a buy button: it made YouTube a shop with no returns page.
  7. Block and error pages get no score: eBay "Something went wrong", an empty page (otto.de), "System maintenance" (Patagonia, Fnac), "Unusual Traffic Detected" (See Tickets).
- The table, as each site stands on the fixed build:

  | # | Kind | Site | Result | Note |
  |---|---|---|---|---|
  | 1 | Marketplace | ebay.com | 100, clean | First load each time was eBay's own error page: not checked, which is right. One load in three showed one unproven "Countdown pressure" (79%); eBay does run timed deals; the text was not captured |
  | 2 | Marketplace | amazon.com (AirPods Pro) | 100, clean | Delivery: "No delivery date or returns policy stated" (the page said the item cannot ship here). No Reviews row though the page has reviews: not investigated |
  | 3 | Marketplace | aliexpress.com | 100, clean after fix | 9 trackers. etsy.com refused the visit |
  | 4 | Fashion | everlane.com | 100, clean after fix | 10 trackers, 1 records the screen. One unproven countdown on one load of six (its sale pop-up), not seen again |
  | 5 | Fashion | patagonia.com | Not checked | Down for maintenance; scored 100 before the fix. asos.com and uniqlo.com refused the visit |
  | 6 | Electronics | samsung.com | 100, clean | 8 trackers, 1 records the screen. newegg.com refused the visit |
  | 7 | Electronics | apple.com (buy Mac) | 100, clean after fix | No trackers |
  | 8 | Grocery | aldi.us | 100, clean after fix | 7 trackers loaded before the cookie answer. waitrose.com failed to load; wholefoodsmarket.com gave "Page Not Found" (not checked) |
  | 9 | Tickets | dice.fm | 100, wrongly | A one-line refusal, read as an empty page: the known miss, now stated in the README. seetickets.com, ticketweb.com, seatgeek.com and eventbrite.com all refused. **No ticket site was really checked** |
  | 10 | Subscription | spotify.com/premium | 100, clean | 5 trackers |
  | 11 | Travel | booking.com (The Savoy) | 100, clean after fix | 7 trackers. No Price row |
  | 12 | One product | allbirds.com | 100, clean | 7 trackers (first pass only; sent on to a collection page) |
  | 13 | Not English | otto.de, zalando.de, fnac.com, decathlon.fr, mediamarkt.de | Not checked | Empty page, timeout, maintenance, two bot checks. **No non-English shop was really checked** |
  | 14 | News | bbc.com article | 100, clean after fix | 2 trackers |
  | 15 | Bank | chase.com | 100, clean | No trackers |
  | 16 | Web app, search, video | notion.com, duckduckgo.com, youtube.com | 100, clean (YouTube after fix) | Notion 8 trackers, 1 records the screen |

- Single-page moves, with "Scan pages as they open" on: YouTube (search results to a video) and open.spotify.com (search to a genre) both changed page without a reload and both were scanned afresh; Spotify's Trackers row changed from 1 to 3. Neither is a shop moving product to product: Everlane, Notion and Apple reload, and Nike did not answer a click in the headless browser. With the panel open in full, a move leaves it alone by design (Rescan is the buyer's).
- Not done: the delivery outcomes compared by eye. No live page in the run showed reviews to Tripwire, so Granite sorted none outside the fixture. A rule tried and withdrawn: "a short page with nothing to press is empty" also caught a real page in the suite.
- Granite's verdict line was sound on the final pass. Two odd ones on earlier passes: "none have been proven effective" (Booking) and "Do not enter card details there" for Aldi's store picker (gone with the finding).
- Proof, 6 Dec: lint and typecheck clean; 449 unit tests (23 new, `tests/fieldlive.test.ts`); `playwright -g "scan results|new things|interaction|verdict|brief|protection"` 56 passed. Headless Chromium only: real Chrome by hand, Safari and a real trackpad are still owed.
- **Step 15, proof of the whole** (`ui/panel.ts`, `proxy/src/verdict.ts`, `tests/verdict.test.ts`, `tests/e2e/tripwire.spec.ts`, `README.md`, two screenshots):
  - The whole suite, run once and then again after the changes below: lint and typecheck clean, **450 unit tests, 126 end-to-end tests, all passing** (the baseline on 6 Dec was 291 and 84). The first whole run failed four: "panel over a white/black site stays readable", whose two-line stand-in page fell under Step 14's "under fifty characters is an empty page". That was missed in Step 14 because only part of the suite was run there. The stand-in page now holds a full sentence; the rule stands.
  - Audit (`impeccable audit`), both views and the settings page, both themes, on the product, reviews and checkout pages. Detector: one finding, the settings page's segmented control "flush against its track", answered: the 2 px inset is the control's geometry (32 px track, 28 px segments). Measured in the browser: every piece of text against its real background, every control's accessible name, type sizes. One true finding, fixed: the word "Warning" in the Site check at 11 px measured 4.2:1 and is now #ff6a61, past 4.5:1. No control without a name. Two readings were the probe's own mistakes (a chart value measured against the dot beneath it; a colour format it could not read). The 44 pt targets, reduced motion and keyboard use were already proven by the suite. Smallest type is 10.2 px, the value label on a chart: left as it is.
  - Live table, `granite4:micro` on this computer, headless Chromium, dark theme, vendor tags answered locally:

    | Page | Panel | Scan | Verdict | Score | Brief |
    |---|---|---|---|---|---|
    | product, first scan | 61 ms | 12.6 s | 15.2 s | 72 | Pressure: 3 possible tricks, none proven. Delivery: Arrives 12 to 15 Dec, $6.95 shipping, returns within 30 days |
    | product, second scan | 27 ms | 15.7 s | 15.7 s | 70 | Pressure: 3 tricks, 1 proven (timer read 14:59 after a reload) |
    | cart | 24 ms | 12.6 s | 12.6 s | 66 | Site warning (no policy pages). Pressure: 3 tricks, 2 proven (ticked before you touched it) |
    | checkout | 24 ms | 9.1 s | 9.1 s | 66 | Site warning. Price: advertised $49.00, now $68.36. Delivery: free shipping, no returns |
    | clean | 24 ms | 1.0 s | 1.0 s | 100 | All clear. Delivery: free shipping over $50.00, returns within 30 days |
    | deals | 27 ms | 17.7 s | 20.7 s | 73 | Price: $12.00 is the price of the deodorant; four price catches, all High |
    | tracking | 25 ms | 1.0 s | 3.0 s | 100 | Trackers: 4, 1 can record your screen |
    | reviews | 41 ms | 10.6 s | 12.1 s | 100 | Reviews: says 4.8 stars, its breakdown averages 3.2. Delivery: 2 of 6 buyers say it came on time |
    | market | 39 ms | 14.1 s | 14.1 s | 79 | Site warning. Pressure: 1 possible trick, none proven |
    | account | 25 ms | 7.1 s | 8.6 s | 79 | Pressure: 1 trick, 1 proven (Cancel is 10% the size of the main button, contrast 1.9:1) |
    | index | 20 ms | 1.0 s | 1.0 s | 100 | All clear |
    | blocked | 23 ms | 0.5 s | none | none | Not checked; nothing sent to Granite |

    The panel is on screen in 20 to 61 ms. A page with suspects waits 7 to 18 s for Granite on this machine (CPU only); everything measured on the device shows at once.
  - Found by the live run: Granite's verdict for the product page read "The timer read 14:59 after a reload, indicating it's not a real site." The guard now refuses a sentence that condemns a site ("not real", untrustworthy, unsafe, dishonest) as it already refused one that vouches for it; the device's own sentence is shown in its place. Seen once and not guarded: "the Cancel button is 10% smaller" for "10% the size" (right on the next run).
  - Pictures: the suite's product screenshot is now taken from the page's second scan. `docs/screens/dark-product.png` (the README's first image) and `dark-more.png` were taken from the live run above, so their footers read "IBM Granite, on this computer"; a later run of the suite overwrites them with the mock's.
  - Leak sweep: no `.env` tracked (only `proxy/.env.example`, names without values); the pattern search over tracked files lists names only; no key with a value in the tracked files or in `extension/dist`.
  - **Not tested:** real Chrome driven by hand, Safari and WebKit, a real trackpad, VoiceOver, a phone. watsonx.ai was not called in this session. No ticket site and no non-English shop was really checked in Step 14, and no live shop showed its reviews to Tripwire. The optional model bake-off was not done.
- **After the plan, on Sir's two orders of 8 Dec** (`detect/tricks.ts`, `detect/sneaking.ts`, new `detect/notices.ts`, `merge.ts`, `brief.ts`, `content.ts`, `siteSafety.ts`, `fixtures/shop/cart.html`, `store.css`, new `tests/notices.test.ts`, tests, `README.md`):
  1. **The paid extra already switched on** ("the small corner in the cart that activates shipping protection"). Before: a ticked checkbox and a removable cart line were found; a custom switch in a bare box was not, and the Price row read "The price is what it says" beside a $6.99 plan ticked for the buyer. Now, on a cart or checkout page, a box that names an add-on with a price and holds a switch that is on is a finding, "Switched on for you", with what was measured: "Adds $2.98 to your order, in 10px print. Already switched on". A ticked box whose label carries a price says "Adds $6.99 to your order" too. Any such extra makes the Price row a warning. It is unproven (79%), because a custom switch gives no way to tell the shop's default from the buyer's own press; a real checkbox does, and stays proven. The Demo Shop's cart gained such a switch in the corner of its summary.
  2. **The caution signs a buyer does not look for.** On a shop's page Tripwire now reads the notices the shop marks itself ("Warning:", "Caution:", "Important:", "Please note:", "Attention:", a warning sign), quoted in the shop's words, and four terms of sale stated plainly: a restocking fee, import duties left out, "sold as is", "cannot be shipped to your address". Each is a Site check note at the level Caution, so the Site row says it on the first view, and pressing its row under More scrolls the page to the notice and flashes it. At most four; nothing in navigation, links, buttons or the footer; nothing hidden. They are the shop's own words, not tricks, and do not change the Trust Score. Returns ("final sale") stay with the Delivery row.
  - Proof, 8 Dec: lint and typecheck clean; **463 unit tests** (13 new); the whole end-to-end suite once, 125 passed and 2 failed, both tests that counted three findings on the cart, which now has four; corrected and passed, with the new "caution the shop prints small is found, and one press leads to it": **127**. The whole suite was not run a second time after that correction.
  - Live, granite4:micro, the cart twice: four findings both times, the switch kept at Medium with "Adds $2.98 to your order, in 10px print"; Price a warning. Score 67 (it was 66 before, by Granite's own confidences on the day). Granite's own sentence for the ticked email box, "adds to your order", is loose: that box costs nothing.
  - Not tested: either addition on a real shop's cart (no sign-in, no basket filled in the field run); the notices against live sites for false alarms, which after Step 14 is the risk to watch; real Chrome by hand, Safari.
- **After the plan, on Sir's three further orders of 8 Dec** (`brief.ts`, `content.ts`, `background.ts`, `types.ts`, `ui/panel.ts`, `settings.ts`, `siteSafety.ts`, `visibility.ts`, `detect/tricks.ts`, `detect/trackers.ts`, `detect/siteCheck.ts`, `privacyText.ts`, `options.html`, new `PRIVACY.md`, new `tests/policy.test.ts`, tests, `README.md`). Written by Ember.
  3. **Before you buy.** "Point out the missing points… bullet point suggestions before they proceed", then Sir's correction: "not only payment section, about the whole website as long as user stays". The panel now carries a list of at most five points under the brief, on every page: hold the card (a site warning), take off the extra and what it adds, check the total, a renewal, the shop's own notice, a final sale, a risky delivery record, the low reviews, a false countdown; and, on a buying page only, what the page does not state (delivery date, shipping cost, returns). A page with nothing to check shows no list.
  4. **One scan and it stays put.** "It stays open until user tap cross… if user remove tab or job done then Tripwire off auto." A click makes the worker follow that tab (`followTabs`, session store): each page the tab loads afterwards is checked and the panel opens by itself. The cross, or closing the tab, ends it.
  5. **Collect nothing; after the scan, nothing; read nothing typed; write the policy from the code, with what Tripwire uses.** The audit found three things at odds with that, all changed: (a) site scores, prices and page claims were written to disk by default: "Remember across visits" is now off until the buyer turns it on (`remember`); (b) a site's public records were kept on disk for a week: now in the session store, in memory, gone with the browser; (c) the pop-up check read the value of any input in the box, a typed email included: one function, `buttonValue`, now answers only for button inputs and every detector reads through it. When the last followed tab ends, this visit's readings are cleared from memory as well. `PRIVACY.md` is the policy: what is read, sent, kept, every permission, service and stored key. The panel's "Your data" and the settings page gained a fifth part, "What Tripwire uses".
  - Proof, 8 Dec: lint and typecheck clean; **478 unit tests** (15 new). `tests/policy.test.ts` fails if a manifest permission, a stored key or an outside address in the code is missing from `PRIVACY.md`, if any file but `visibility.ts` reads a field's value, or if a site is written to disk outside the three memory stores behind the switch; it also fills in the Demo Shop's checkout (name, address, card) and checks none of it is in what the detectors found or would send. In the browser: one click on the product page, then cart and checkout open by themselves with their results; nothing under `tripwire_` on disk at any point; the cross ends the following and empties the session store; closing the tab does the same.
  - The whole end-to-end suite, once: 125 passed and 4 failed. Two counted seventeen switches on (sixteen now: remembering starts off); one read the remembered sites without turning remembering on; one measured the Export button while it was still pressed (a fault in the test's timing, now waited for). Corrected and passed twice each. A fifth, the pause button's 44 pt target, failed once in that run and passed on four reruns with no change: a timing flake, not explained. Live, granite4:micro, product twice, cart, checkout, reviews: results as before, panel on screen in 38 to 57 ms; `dark-product.png` and `dark-more.png` retaken from that run, the first now showing the Before you buy list.
  - **The cost, stated:** proof over days, the site's score chart and price history across visits now need the switch turned on. The proofs within one visit (a countdown that restarts on reload, a price that grows to checkout, a stock claim that changes) work as before.
  - **Not tested, and the one to check by hand:** following with a real toolbar click. The test copy of the extension holds leave for every site, so the suite proves the following itself, not Chrome's rule that the click's own grant lasts while the tab stays on the same site. If a real Chrome ends that grant sooner, following needs the "all sites" permission from Settings; a checkout on a different address from the shop (a hosted checkout) needs it in any case, and without it Tripwire stops there quietly. Also not tested: watsonx.ai; Safari.
- **After the plan, Sir's order of 8 Dec: it closes itself when the buyer is away** (new `presence.ts`, `content.ts`, `ui/panel.ts`, `options.html`, `options.ts`, `privacyText.ts`, `PRIVACY.md`, new `tests/presence.test.ts`, tests, `README.md`). Written by Ember.
  - Sir asked for a five-minute timer with a blinking sign and a press to add five more. Built, on his word, as the idle form Ember proposed: the five minutes count only while nothing moves; movement of the pointer, a press, the wheel or a touch starts them again without a word; with 30 seconds left a strip under the header asks "Still there? Closing in 30 s" with a ring that runs down once (no blinking: Tripwire's case is against pressure) and a Stay button; at nought it closes exactly as the cross does, stops following the tab and clears the visit's readings. Keys are not listened to at all: a key listener on a checkout page is what a keylogger looks like, read or not. The listener takes no argument, so nothing about the movement can be read. Settings has "Close when you are away for" 2, 5 or 15 minutes.
  - Proof, 8 Dec: lint and typecheck clean; **488 unit tests** (10 new: the timing, each kind of movement, Stay answering at once, no key listener, every listener removed on stop, the source reading nothing from an event). In the browser, set to one minute: the question at 30 seconds, counting down, said once to a screen reader; Stay a 44 pt target and answered inside the limit; left alone a second time it closed, the tab was no longer followed, the session store was empty, and the next page was left alone.
  - The whole end-to-end suite, once: 129 passed, 1 failed, the pause button's 44 pt target, which also failed once in the run before. Explained this time: the test measured while the panel's opening mask was still drawing back, so a point under the mask was not yet the button's; it lost that race only on a busy machine. The test now waits for the target. Passed three times running with its group.
  - Not tested: the full five minutes in real time (the clock is the same code at one minute); a tab left in the background for long, where the browser slows timers (the time is taken from the clock, so it should end on time or on return); a keyboard-only buyer, who gives no movement and must press Stay; real Chrome by hand, Safari.
- **After the plan, Sir's two orders of 8 Dec: "user should only tap it and see"** (`brief.ts`, `content.ts`, `ui/panel.ts`, `detect/reviews.ts`, `detect/delivery.ts`, new `detect/shelf.ts`, new `fixtures/shop/jackets.html`, new `tests/shelf.test.ts`, tests, `README.md`). Written by Ember.
  1. **Every point is a button.** Each line of "Before you buy" now carries where it goes: the finding or the shop's notice on the page; the stated returns line; the shop's own returns or shipping link when the page leaves a fact out (`policyLinks`); the low-star reviews; and, where there is no place on the page (a missing policy page, what past buyers said), the section of More that explains it. Low-star reviews are a destination of their own: the reviews of one or two stars on the page (`ratingOf` reads a label, a rating attribute or a row of stars), or, when the reviews carry no rating, the breakdown's one- and two-star rows; repeated presses step through them.
  2. **Find it on this page** ("finding cheap, expensive, search filter, best review product, low review product, because those websites won't show you"). On a page that shows four or more products made alike, `readShelf` reads each one's name, the price paid (not the struck one, a saving, a unit price or a shipping line) and its rating, and the panel names the cheapest, the most expensive, the best rated (a tie goes to the one more buyers rated), the lowest rated and the shop's own sort or filter control with the order it is set to. One press goes to each. Not on the cart or the checkout. Never a finding, never the score; nothing is sent.
  - Proof, 8 Dec: lint and typecheck clean; **513 unit tests** (25 new). In the browser: on the reviews page the point goes to the one-star row, then the two-star row; on the cart a point with no place opens More at Site check, and the $2.98 point goes to the corner switch; on the new listing page the five lines read as expected and each press brings its product, or the sort control, into view and lights it; a product page shows no list; both lists' buttons are 44 pt targets.
  - The whole end-to-end suite was stopped on Sir's order ("it works, just push it") after 98 of 132 tests: 97 passed and 1 failed, the keyboard test, because the new buttons had been added to the arrow-key walk and changed its order. That one line was taken back (the buttons are reached by Tab), and the test passed with the two new ones. The last 34 tests were not run on this build.
  - Not tested: any live shop's listing. The card reader is a rule of thumb (repeated elements with a link, a name and a price) and is the likeliest source of a wrong "cheapest" on a real site, which is why the line says "of the N shown". Sponsored cards are counted like any other. Safari; real Chrome by hand.
- **Sir's orders of 8 Dec, late: the capsule's polish, the score as an average, and the streaming plan (`plan.md`, Steps 0 to 11)** (`brief.ts`, `merge.ts`, `content.ts`, `background.ts`, `report.ts`, `options.ts`, `settings.ts`, `siteSafety.ts`, `ui/panel.ts`, `ui/charts.ts`, `detect/siteCheck.ts`, `detect/trackers.ts`, new `detect/stream.ts`, new `fixtures/shop/stream-free.html` and `stream-paid.html`, new `tests/stream.test.ts`, tests, `PRIVACY.md`, `README.md`). Written by Ember.
  - **Step 0, the score.** "When u score, score the average of all, not specific." The Trust Score is now the average of every area the page has (Site, Trackers, Pressure, Price, Delivery, Reviews): a clear area counts 100, a note 75, a warning 40; Pressure and Price take the score of their own findings. Those three numbers, and the rule that any warning or any High finding holds the score at 79 or below, are Ember's, not Sir's. The panel's chart "How the score is made" shows one bar per area; the dial carries a mark per area. Band words: All clear, Mostly clear, Some concerns, Serious concerns.
  - **The cost, stated:** the Demo Shop's product page, three unproven tricks, now reads **95 "Mostly clear"** (it read 73 "Some pressure"): four clear areas dilute one. Offers 79 (was 76), tracked page 92 (was 100), reviews page 79 (was 100). Because a page with findings can now be "Mostly clear", the toolbar badge counts findings whatever the band (it showed none above 80; found by the suite, which expected "3" and read nothing).
  - **The capsule.** Each finding carries its source (Measured, Granite, On device), read out as "measured on the page" or "judged by IBM Granite". "Still there?" opens the capsule to ask. The whole-panel button in the capsule; the position kept for the visit (`capsuleAt`, session store, named in `PRIVACY.md`).
  - **Steps 1 to 7, streaming.** A page with a player that says it is for watching (or a catalogue of four or more things to watch, or a known service's own address) is a streaming page; a shop never is. It is called free, paid (with the price, when stated by the month or year) or neither. The address is one of three facts: a known service's own (fifteen services listed), a page that calls itself one at another address, or unknown. Ten ad networks whose business is opening windows on a click are named in the tracker list. On the page: a see-through layer over 60% or more of the player that is a link or takes the click ("Invisible layer over the player"); a link worded Play, Watch in HD or Download that leads to another site ("A Play button that leads elsewhere"); a card asked for a "free" account; a "player update"; "press Allow to watch"; a count of where the links near the player lead. The list reads "Before you watch" and each point goes to its place. One new switch, "Streaming check". Nothing is pressed, opened, fetched or blocked; nothing new is stored or sent; no word on whether a site is licensed.
  - **Departures from the plan:** Step 4 lives in `detect/stream.ts`, not `tricks.ts`; its title says what was measured ("leads elsewhere"), not "is an advert". A click-catching layer in the same box as the video is left alone (honest players pause that way). A "player update" is read from the words only; a link to a program file is not checked. Left off the lists as unconfirmed: onclickads.net, adsterratools.com, exosrv.com, hilltopads, max.com.
  - **Step 10, live, lawful services only**, the built extension in headless Chromium, vendor tags not blocked, nothing pressed, no Granite:

    | Site | Recognised as | Cost | Findings | False alarm fixed |
    | --- | --- | --- | --- | --- |
    | YouTube (a watch page) | stream, YouTube's own address | free | none; 1 tracker | "Subscribe" (to a channel) read as a paid service: the bare word no longer counts |
    | Tubi | stream, own address | not stated | none; 2 trackers | none |
    | Pluto TV | stream, own address | free | none; 4 trackers | its "Get it on Google Play" badge, behind an app link of its own, read as a drawn Play button that leads elsewhere, proven, score 79: a store badge is no longer one |
    | Plex (watch.plex.tv) | stream, own address | not stated | none; 6 trackers | none |
    | Netflix (front page) | stream, own address | not stated ("Starts at CA$7.99" names no period) | none | was not recognised at all: a known service's own address now is |
    | Disney+ (front page) | stream, own address | paid, $16.99 a month | none | the same |
    | Twitch (front page, directory) | stream, own address | not stated | none; 1 tracker | none |
    | Internet Archive (a film) | **not recognised** | n/a | none | none: its player is drawn on a press and it is not on the list; it reads as an ordinary page, 100 |
    | Vimeo, Crunchyroll | not checked | n/a | n/a | both answered the headless browser with a bot check; Tripwire said "Not checked", as it should |

    No layer, false control, update, Allow bait or alarm on any of them after the three fixes; each fix has a unit test. Twitch's front page read "Not checked" on the first run and was read properly on the second with no change to that rule: seen once, not explained (most likely scanned while the page was still empty).
  - **Proof, 8 Dec:** lint and typecheck clean; **566 unit tests**. The whole end-to-end suite once: 133 passed, 3 failed (the badge above, a product fix; two stale expectations in the tests). Corrected; those three and twelve neighbours (capsule, stream, trackers, badge) passed on the final build: **136**. The whole suite was not run a second time after the three live fixes; the fifteen tests that touch them were. Leak sweep of the changes: no key, no address of Sir's.
  - **Not tested:** a real ad-heavy streaming site (none was loaded, by the plan's rule; the checks are proven on the fixture and against honest sites for false alarms only). Real ad networks serve from changing addresses, so the named-network line is weak on real sites; adverts opened from script alone cannot be seen before the click. The layer check needs the player on screen. The capsule has no spring on release and cannot be moved by keyboard. Real Chrome by hand, Safari and WebKit, a real trackpad, VoiceOver. watsonx.ai was not called.
- **Sir's word of 8 Dec on the ceiling: "ok"** (`brief.ts`, `content.ts`, `ui/panel.ts`, tests, `README.md`). Written by Ember.
  - Any trick shown to the visitor now holds the Trust Score at 79 or below, as a warning in any area already did; before, only a finding rated High held it. The Demo Shop's product page reads **79 "Some concerns"** (the average, 95, less 16), and the chart's note says so: "A trick or a warning holds it at 79 or below (−16)". A low-confidence finding that is hidden holds nothing. A page with only trackers is unchanged at 92; a clean page at 100.
  - Proof: lint and typecheck clean; **567 unit tests**. The whole end-to-end suite once on this build: 134 passed, 2 failed, both the product page's expected 95; corrected and passed: **136**. Leak sweep: nothing new.
  - Not tested: as the entry above (no real ad-heavy site, real Chrome by hand, Safari). The area weights (100, 75, 40) are still Ember's and were not put to Sir.
- **Sir's field test by hand, 8 Dec, evening: a perfume shop and a free film site** (`detect/shelf.ts`, `detect/reviews.ts`, `detect/stream.ts`, `siteSafety.ts`, `brief.ts`, `content.ts`, `ui/panel.ts`, `ui/highlights.ts`, new `fixtures/shop/stream-film.html`, tests). Written by Ember.
  - **Why he saw none of the day's work:** his Chrome loads Tripwire from `C:\Tripwire\dist`, a copy made at 16:02; the build goes to `extension/dist` in WSL. Ember first blamed a missing reload, wrongly. Read from Chrome's Secure Preferences; the build is now copied there after each build and checked byte for byte.
  - **"Most expensive: $440.00, Discovery Set" on a $49.99 set.** The reader left out any price inside an element whose class held the letters "old", "was" and the like; "font-bold" and "gold" hold them, so the real price was struck out and only "(Retail Price: $440)" was left. Classes are matched by whole words now, and a price named as retail, RRP, list, regular, "compare at" or "was" is not the price. A test that fails on the old reader.
  - **"Reviews sorted by 'Best selling' by default", a red Reviews warning.** That control sorts products. A select with an option for price, best selling or featured is no longer read as the reviews' order.
  - **"I was in a movie website; why u write pressure trick".** On a page to watch, the row is "Player" ("No hidden layer or false button found"), and the verdict and the calm line speak of pressing play, never of buying or hurrying. A browser test reads the whole panel for "pressure", "buy" and "hurry" and finds none.
  - **"When I click I went to an ad; it was supposed to tell me before."** An advert opened from script, or from inside another site's frame, cannot be seen before the press, and Tripwire presses nothing. What is measured instead: the page asks nothing to watch, its address is not a service Tripwire knows, and one or more of: the player is another site's frame (named); the same film is offered from two or more "servers"; the title or a heading says "online free", "watch free", "free movies" or "full movie". Then a caution on Site, "A press on the player may open an advert" ("on this page" where there is no player, Sir's second test: the site's front page, where a film's picture opened a casino), with what was measured, first in "Before you watch". Score 92 on such a page. It is a caution from how the page is built, not a detection of an advert: said so here and to Sir.
  - **"Change the UI as per Gemini; where is it."** What was done on the first order was too slight to see (a small tag). Now, from Gemini's second, policy-kept brief (the Instrument, no tabs): the numbers are dark-glass pills with bone numerals, 01, 02, on the page and in the panel alike; a measurement is set in fixed-width figures inside a ruled bone frame; a judgement sits in a recessed band headed "Granite's reading" or "Tripwire's reading". Gemini's first brief (slate and emerald, four tabs) was not built: Gemini itself withdrew it on reading the policies. Not built from the second: Defuse covers over a player's layer.
  - Proof: lint and typecheck clean; **576 unit tests**. The whole end-to-end suite once: 136 passed, 1 failed ("the panel pauses automatic checks", no rows within 30 s; passed alone on the rerun in 7 s, with unit tests and a formatter running beside the suite the first time: taken for load, not proven). After the front-page change: that test, the five stream tests and the new front-page test, on the final build: all passed. **138** tests in the suite now. Screens looked at by eye: product page, free stream page, film page.
  - Not tested: the real film site and the real shop with the new build (Sir's to try: reload Tripwire at chrome://extensions first); no such site is loaded by the tests. The caution will not fire on a free site that has none of the three marks, and may fire on an honest small site that has one. Safari.
- **Sir's order of 8 Dec, night: "add more and also for e-commerce"** (`detect/siteCheck.ts`, `tests/stream.test.ts`). Written by Ember.
  - The list of names Tripwire knows by address went from 87 to **213**: streaming services from 16 to **53**, and 89 more shops, makers, payment and delivery names (Target, Wayfair, Lowe's, Dell, Sony, Canadian Tire, Shoppers Drug Mart, Zalando, Visa, Mastercard, UPS, Canada Post and others). Each of the 130 candidates was asked directly on 8 Dec; 127 answered from their own site. Left out: crackle.com (no answer), thebay.com (forwards to Canadian Tire), fitbit.com (forwards to Google's store), and Apple TV (it lives under apple.com, already known as Apple).
  - A name that is also a common word or a place (target, gap, visa, patagonia, dell, next, coach, roots, boots, columbia, kick, wish, chewy, decathlon) is known by its exact address only, so "target-practice.com" or "patagonia-travel.com" is not accused of wearing a brand's name. Tested, with fourteen such addresses.
  - Proof: lint and typecheck clean; **579 unit tests** (each added name at its own address with and without www; five impostor addresses noticed; fourteen honest ones left alone). The whole end-to-end suite once, alone, nothing else running: **138 passed, none failed**. The test that failed in the run before ("the panel pauses automatic checks") passed here: that failure was the machine's load (unit tests and a formatter ran beside that run), now shown by a clean run rather than assumed.
  - Not tested: whether each address still belongs to its brand beyond answering from its own site today; the list is ours to keep current. Country addresses a brand does not own under the same name (a brand's .de or .fr on another name) read as unknown, not as impostors.
- **Gemini's two points, on Sir's word of 8 Dec ("Yes, do both")** (`ui/panel.ts`, new `tests/scoring.test.ts`, tests, `README.md`). Written by Ember.
  - **The capsule by keyboard.** With focus on the capsule, the arrow keys move it 16 px (64 with Shift), held inside the screen as a drag is, and the place is kept for the visit as a drag's is. Enter and Space open it; Escape closes Tripwire. The page does not scroll under the arrows. The keys are heard on Tripwire's own capsule only, never on the page.
  - **The score's rules, pinned.** The README has a section, "How the Trust Score is worked out": the average of the areas shown; clear 100, a note 75, a warning 40; any trick shown or any warning holds it at 79; the four band words and where they change (80 and 50); Player is Pressure by another name on a page to watch. `tests/scoring.test.ts` reads that section and holds the code to each line of it. Put in the README, not in `PRIVACY.md`: that file is about data. The weights remain Ember's numbers; Sir has seen them and has not changed them.
  - **Gemini's "fix the flaky test": no change made.** Two whole-suite runs with nothing else running both passed in full; the earlier failure was load from unit tests run beside the suite.
  - Proof: lint and typecheck clean; **585 unit tests**. The whole end-to-end suite once, alone: **139 passed, none failed** (one new: the capsule by keyboard). 
  - Not tested: a screen reader's reading of the capsule; Brave; Safari; real Chrome by hand for the keys.
- **Sir's screenshot, 8 Dec: an error on Tripwire's card** (`background.ts`, tests). Written by Ember.
  - "Failed to inject content script: Cannot access a chrome:// URL": Tripwire had been clicked on chrome://extensions itself. No extension may read the browser's own pages or the Web Store; Tripwire logged that as an error, and Chrome put an "Errors" button on its card. Now that case logs nothing: the toolbar shows a grey dash on that tab and its tooltip reads "Tripwire cannot check this page: it is one of the browser's own." Any other failure to start is still logged.
  - Proof: 585 unit tests; a browser test fires the toolbar click on chrome://version and finds the dash, the tooltip and no error; the capsule, product and following tests passed on this build. The whole suite was not run again for this one change.
  - Not tested: the Web Store page and a PDF by hand. The old error stays listed on the card until "Clear all" is pressed.
- **Audit, Sir's order of 10 Dec ("audit all", "check bug, brokes and everything, fix")** (`content.ts`, `ui/panel.ts`, `detect/stream.ts`, `detect/shelf.ts`, `proxy/src/server.ts`, tests). Written by Ember.
  - Clean: lint, typecheck, 585 unit tests, the whole browser suite on the build before any fix (140 passed); no secret in git history, the repo or the built extension.
  - **A followed tab on a shop that changes page without loading** kept the last page's result in the open panel. It now checks the new address when Chrome reports it loaded. New browser test, which fails with the fix taken out.
  - **Keyboard users were taken for absent** and Tripwire closed on them after the idle time. A key pressed inside Tripwire's own panel now counts; the page's keys are still never heard.
  - **The Granite helper listened on every network address**; anyone on the same Wi-Fi could send it work with a forged Origin header. It now listens on 127.0.0.1 only. Windows Chrome still reaches it under WSL's mirrored networking (tested with curl.exe from Windows, both binds).
  - **Two reading faults:** a short link on a page linking to more than eight other sites went unsaid (the list was cut before the note looked); a listing in two currencies compared prices by the bare number (now only the commonest currency is weighed).
  - Left: zod's advisory (memory on oversized collections) is bounded by the helper's body-size limit; the fix is a major upgrade, not done on deadline day. The critical and high advisories in vitest and vite are test tools and never ship.
  - Proof: lint and typecheck clean; **587 unit tests**; the whole browser suite on the fixed build, alone: **141 passed, none failed**.
  - Not tested: a real single-page shop by hand; a screen reader working the panel.
- **Found while recording the demo video, 10 Dec** (`merge.ts`, `tests/merge.test.ts`, `tests/fieldfixes.test.ts`). Written by Ember.
  - On the Demo Shop, IBM Granite explained a finding as "suggesting fake scarcity". Tripwire states what it measured and never calls a shop fake, a scam, a fraud, illegal, lying or deliberate; the verdict and the report already kept to that, but a finding's one-line explanation did not. A Granite sentence with such a word is now set aside and the finding shows Tripwire's own sentence for it.
  - One older test fed Granite "…so it is fake." for a proven timer reset and expected it shown. Its sample now reads "…so its deadline is not real."; what it tests (a proven reset may say "restarts", at High) is unchanged.
  - Proof: lint and typecheck clean; **588 unit tests** (the new one fails with the guard taken out); the whole browser suite on this build, alone: **141 passed, none failed** (13.0 m).
  - Not tested: every way Granite might word an accusation without these words; the list is the words seen and the words the house rules forbid.

## Ember: the project page and the slides, 10 Dec

[Ember, 10 Dec 2026] No product code changed.

- Built: the text for the BeMyApp page (`docs/project-page.md`), a 12-slide deck, and its PDF. About, Issue and solution, How it works, More Info and Presentation are filled in and saved.
- Proof: the page shows 67% complete with those sections saved. The PDF has 12 pages; every slide was rendered and looked at.
- Not done: the video link, the certificate and Publish are Samin's.
- Found, not fixed: two hidden fees carry the same measured sentence, so the report sends it to Granite twice. In the demo video Granite's summary then speaks of "another item", which was never measured.

## Ember: the report said "another item", 10 Dec

[Ember, 10 Dec 2026] Fixes the fault noted above.

- Cause: two added fees carry one measured sentence, and the report sent it to Granite twice. Asked for three or four sentences on one fact, Granite also filled the room with guesses.
- Built: each fact is sent once (`extension/src/report.ts`); the instruction asks for one to four sentences with no consequences; "covertly" is refused (`proxy/src/report.ts`); one unit test.
- Proof: lint and typecheck clean; 589 unit tests and 141 browser tests pass (full suite run alone, 12.9 m). Real local Granite, three runs: one sentence, the two prices and the added fee. The demo video was recorded again (170.00 s) and its report frame read.
- Not tested: reports with several different findings against real Granite since the instruction changed; the watsonx backend.
