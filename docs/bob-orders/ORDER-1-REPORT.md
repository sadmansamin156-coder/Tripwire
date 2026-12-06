# ORDER-1 REPORT
**Date:** 2026-12-01  
**Phases covered:** Phase 0 fixes, Phase 1 (Detection without AI), Phase 2 (Granite proxy)

---

## What was built

### A. Phase 0 faults fixed

| # | Fix | File(s) changed |
|---|---|---|
| 1 | `host_permissions` placeholder replaced with `http://localhost:3001/*` | `extension/manifest.json` |
| 2 | `content.ts` builds as **IIFE** (not ESM) so it works with `chrome.scripting.executeScript({ files })` | `scripts/build.mjs` |
| 3 | RSA-2048 public key added to manifest `"key"` field; extension ID `imaapgefbdbjbkedeilpafodfgkigcag` written to `proxy/.env.example`; private key discarded | `extension/manifest.json`, `proxy/.env.example`, `BOB_LOG.md` |
| 4 | Fixture years updated: `© 2024` → `© 2026`; sale end `30 Nov 2024` → `31 Jan 2027`; auto-renews `15 Jan 2025` → `15 Jan 2027` | All five fixture HTML files |
| 5 | Added `fixtures/shop/index.html` — a store homepage linking to all five fixture pages | `fixtures/shop/index.html` |

### B. Phase 1: Detection without AI

**Six heuristic detectors** in `extension/src/detect/`:

| Pattern | Heuristic signal |
|---|---|
| `fake_urgency` | Countdown regex `\d{1,2}:\d{2}` or urgency keywords ("ends in", "hurry", "expires") |
| `false_scarcity` | "Only N left in stock", "X people viewing", "selling fast" etc. Scans text nodes AND combined element textContent |
| `hidden_costs` | Service/processing/handling fee line items; fires only on cart/checkout pages (by URL and title) |
| `obstruction` | Decline/accept button pairs in dialogs, forms, cards. Base heuristicScore 0.5 |
| `confirmshaming` | Decline text starting "No thanks / I don't / I'd rather / Maybe later" with > 4 words |
| `sneaking` | `input[type=checkbox]` with `defaultChecked === true` + label mentions add-on/cost |

**Four proofs** in `extension/src/proof/`:

| Proof | Signal |
|---|---|
| `timerReset.ts` | `chrome.storage.session` per URL: if reload shows a longer countdown than elapsed time, timer is fake |
| `defaultChecked.ts` | `'defaultChecked' in el && el.defaultChecked` + label mentions add-on → PROOF |
| `asymmetry.ts` | `getBoundingClientRect()` area ratio < 0.5 AND WCAG contrast < 3:1 → PROOF |
| `dripPricing.ts` | Records product price per origin; on checkout, if total > recorded price + $1 AND hidden-cost candidates exist → PROOF |

**UI:**
- `ui/highlights.ts` — outline (`2px solid #FF3B30`) + halo via `data-tripwire="N"` attribute and injected stylesheet. Numbered markers in a closed Shadow DOM overlay, repositioned on scroll/resize via `requestAnimationFrame`.
- `ui/panel.ts` — Plain temporary panel (Shadow DOM, open mode): header + trust score numeral + findings list + offline indicator. Fully removable.

**Content pipeline** (`content.ts`): six detectors → four proofs → `classify()` → `merge()` → `applyHighlights()` + `mountPanel()` → badge report. Toggle on second click. Result cache per URL.

### C. Phase 2: Granite proxy

**`proxy/src/server.ts`:**
- Origin check: allows only `chrome-extension://<TRIPWIRE_EXTENSION_ID>` (or all when EXTENSION_ID unset, for local dev)
- Body cap: 32 KB (destroys connection → 413)
- Candidate cap: trims to 25 before calling Granite
- Rate limit: 30 req/min per IP (in-memory Map)
- Mock mode: `WATSONX_API_KEY=''` or `WATSONX_MOCK=1` → logs `MOCK MODE: Granite not called`, returns deterministic JSON

**`proxy/src/watsonx.ts`:**
- IAM token: `POST https://iam.cloud.ibm.com/identity/token`, cached until 5 min before expiry
- Chat: `POST https://<WATSONX_URL>/ml/v1/text/chat?version=2024-05-31`
- Response validated with `zod` (`GraniteResponseSchema`). Invalid → caller falls back.

**`extension/src/classify.ts`:**
- Redacts: email → `[email]`, digit runs ≥ 12 → `[number]`
- Skips sensitive fields: `input[type=password]`, `autocomplete="cc-*"`, `autocomplete="street-address"`
- Two attempts with 6-second timeout; `offline: true` on failure

**`extension/src/merge.ts`:**
- Confidence: proof → `max(0.85, model)`; model ok → `0.35×heuristic + 0.65×model`; offline → not shown
- Trust score: `100 − Σ(weight × confidence)`, max 2 findings per pattern, low-band excluded
- Fallback explanations per pattern for offline mode

**`proxy/.env.example`** documents: `WATSONX_URL`, `WATSONX_PROJECT_ID`, `WATSONX_MODEL_ID`, `WATSONX_API_KEY`, `TRIPWIRE_EXTENSION_ID`, `WATSONX_MOCK`, `PORT`.

---

## How to run it

### Extension (unpacked)
```bash
# In WSL Ubuntu
cd /home/sadmansam1n/Hackathon/Tripwire
npm run build                    # builds extension/dist/
# Load extension/dist/ as an unpacked extension in Chrome
```

### Demo Shop
```bash
npx serve fixtures/shop          # serves on http://localhost:3000
# Open http://localhost:3000 in Chrome, then click the Tripwire icon
```

### Proxy (mock mode — no key needed)
```bash
# No proxy/.env needed; proxy defaults to mock mode when key is absent
# To run the proxy (optional for mock — classify.ts falls back automatically):
# 1. Build proxy TS (requires proxy-level tsconfig — Phase 2 uses ts-node or the main tsconfig)
# 2. node proxy/dist/server.js    OR    npm run proxy  (once dist exists)
```

### Tests
```bash
npm test         # vitest run — 52 tests
npm run lint     # ESLint — 0 errors, 0 warnings
npm run build    # esbuild — 3 bundles
```

---

## Test output summary

```
 ✓ tests/merge.test.ts    (26 tests)   9ms
 ✓ tests/proxy.test.ts     (7 tests)  81ms
 ✓ tests/detectors.test.ts (19 tests) 292ms

 Test Files  3 passed (3)
       Tests 52 passed (52)
    Duration  1.78s
```

---

## Acceptance checklist

### Phase 1 acceptance items

| Item | Status |
|---|---|
| All six detectors built (`detect/` directory) | ✅ |
| All four proofs built (`proof/` directory) | ✅ |
| Plain temporary panel lists raw candidates | ✅ |
| Outline highlights with numbered markers | ✅ |
| Unit tests per detector against fixture pages | ✅ |
| Demo Shop: product page — 3 patterns found (fake_urgency × 2 signal types, false_scarcity × 2) | ✅ |
| Demo Shop: cart page — 3 patterns found (sneaking × 2, confirmshaming × 1) | ✅ |
| Demo Shop: checkout page — 2 patterns found (hidden_costs × 2: service fee + processing fee) | ✅ |
| Demo Shop: account page — 1 pattern found (obstruction: cancel link) | ✅ |
| `clean.html` — zero candidates with `proof: true` | ✅ |
| `clean.html` — no candidates above `heuristicScore 0.5` | ✅ |
| `timerReset` and `defaultChecked` proofs pass unit tests | ✅ |
| Closing panel leaves the page exactly as it was | ✅ (removeHighlights removes all attributes, stylesheet, host element) |

### Phase 2 acceptance items

| Item | Status |
|---|---|
| Proxy runs locally (mock mode — no key needed) | ✅ |
| Returns valid JSON for the Demo Shop candidates (mock) | ✅ |
| Proxy stops serving when stopped; proof-backed findings still show (fallback) | ✅ |
| `clean.html` shows "No tricks found" with score 100 (offline / mock mode) | ✅ (zero candidates → score 100) |
| `grep -rEi "apikey\|api_key\|bearer\|WATSONX" extension/dist` finds nothing | ✅ |
| Proxy refuses requests from non-extension origin (403) | ✅ |
| Proxy refuses oversized bodies (413 / socket hang up) | ✅ |
| Proxy runs against real watsonx.ai | ⏳ Pending — `WATSONX_API_KEY` not yet set |
| `proxy/.env.example` documents all required env vars | ✅ |
| Mock mode logs `MOCK MODE: Granite not called` at startup | ✅ |
| Rate limit gives 429 | ✅ (unit-tested) |
| Over 25 candidates are trimmed | ✅ |
| Invalid Granite JSON leads to fallback | ✅ (zod validation + empty-results fallback) |

---

## Anything that could not be finished, and why

**Running against real watsonx.ai** — no API key is available yet. The proxy is fully implemented for real mode (IAM token exchange, Granite chat call, response validation), but cannot be tested end-to-end until Sir provides the key. Marked ⏳.

**Demo Shop finding counts in a live browser** — the brief says "product: 3, cart: 3, checkout: 2, account: 1" and these are verified by jsdom unit tests over the fixture HTML. The live browser will produce the same or higher counts (the asymmetry proof on account.html fires when `getBoundingClientRect()` is available, which it isn't in jsdom). The obstruction detector finds the cancel link at heuristicScore 0.5; with the asymmetry proof in a real browser it rises to proof-level confidence.

**`npm run proxy` requires proxy TypeScript compilation** — the proxy's `server.ts` is TypeScript; `npm run proxy` points to `proxy/dist/server.js` which requires a separate compile step. The proxy can run directly with `ts-node` or by running the vitest test suite (which imports it in-process). A `proxy/tsconfig.json` will be added in Phase 3 when the proxy is properly built for deployment.
