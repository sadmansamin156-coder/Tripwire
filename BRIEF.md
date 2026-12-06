# TRIPWIRE: Build Brief for IBM Bob

> **Bob, read this whole file before you write anything.** Build **one phase per session**, in order. When a phase is done, stop, report back against that phase's acceptance checklist, and wait for the next order. Do not start the next phase on your own.

---

## 0. Standing orders (they apply to every phase)

1. **Keep a build log.** After every working session, add an entry to `BOB_LOG.md`: the date, the phase, what you built, the key decisions you made and why, and any problems you solved. The hackathon project page must explain how IBM Bob built this project, and this log is the source for that.
2. **Stay inside the spec.** If something in this brief is impossible or clearly wrong, say so in your report and propose the smallest fix. Do not quietly invent features.
3. **No secrets in the extension.** No API key, IBM Cloud key or token goes into extension code, the build output, logs or the repo. The only place that holds the watsonx.ai key is the proxy's environment (`.env`, which is git-ignored). Commit a `.env.example` with placeholder values.
4. **Tests come with features.** Every detector ships with unit tests that run against the fixture pages (section 9).
5. **Respect the site.** Never break, restyle or reflow the host page beyond the highlight outline. Never read or send what the user types into form fields.
6. **Environment.** The project lives in WSL Ubuntu 24.04 at `/home/sadmansam1n/Hackathon/Tripwire`. Run **every** shell command (npm, node, npx, tests, builds) in the **Ubuntu (WSL) bash terminal**, never in PowerShell or cmd, and use Linux paths. Node 22 is installed there via nvm. Do not install Node or npm packages on the Windows side.

---

## 1. The product in one paragraph

Tripwire is a Chrome extension that catches **manipulative website design ("dark patterns")** live on the page. When the shopper clicks the Tripwire button, it scans the current page. It highlights each trick in place with a calm red outline and a numbered marker. A small floating panel lists every finding in one plain-English line with a confidence level, and shows an overall **Trust Score** for the site. IBM Granite (via watsonx.ai) judges each suspect and writes the explanation. Fast on-device heuristics find the suspects first, so the model only sees short, relevant snippets and never the whole page.

**The demo moment:** a real shopping site is open; the shopper clicks Tripwire, and the tricks light up **one by one**, numbered, while the Trust Score counts down beside them.

**The standard:** it must look and feel far more polished than existing academic dark-pattern detectors. It should be Apple-grade: calm, minimal, precise, with light and dark modes both properly designed (section 7).

---

## 2. What it detects (six patterns)

The taxonomy follows the published research: Mathur et al., *Dark Patterns at Scale* (Princeton, 2019) and Brignull's deceptive.design catalogue. Use these exact IDs in code.

| ID | Name shown to user | What it is | Heuristic signal (finds suspects) | Deterministic proof (if any) |
|---|---|---|---|---|
| `fake_urgency` | Fake countdown | A timer or deadline that pressures the shopper and is not real | Text matching a countdown (`\d{1,2}:\d{2}(:\d{2})?`, "ends in", "expires", "hurry") whose value changes over time | **Timer reset:** store the timer's value and wall-clock time in `chrome.storage.session` per URL; if a reload shows a fresh or longer timer than the elapsed time allows, it is fake. Confidence becomes High. |
| `false_scarcity` | Pressure tactic | Claims of low stock or high demand ("Only 2 left!", "14 people are viewing this") | Regex family: `only \d+ left`, `\d+ (people\|others) (are )?(viewing\|looking\|bought)`, `selling fast`, `almost gone`, `low stock`, `high demand` | **Random-number check:** if the number changes on reload with no purchase, the claim is suspect. Raise confidence by one band. |
| `hidden_costs` | Hidden fee | Fees that appear only late in checkout (service, processing, handling, convenience fees) or a total higher than the advertised price | On cart/checkout pages (URL or heading contains cart, basket, checkout, order, payment): line items matching `(service\|processing\|handling\|convenience\|booking\|resort\|admin(istration)?) (fee\|charge)` | **Drip pricing:** record prices shown on earlier pages of the same site (`chrome.storage.session`, per origin). If the checkout total exceeds the earlier price plus shipping and tax, flag the difference and show both numbers. |
| `obstruction` | Hard to cancel | The cancel, decline or unsubscribe path is hidden or made visually weak next to the "keep" option | Pairs of actions near each other (same dialog/form) where one is a cancel/decline/unsubscribe/opt-out | **Visual asymmetry score:** compare the two actions' rendered font size, contrast ratio (WCAG formula) and hit area. If the decline option has under 50% of the accept option's area **and** under 3:1 contrast, it is obstruction. Confidence becomes High. |
| `confirmshaming` | Guilt-trip wording | The decline option shames the shopper ("No thanks, I don't like saving money") | Decline links/buttons in modals or near sign-up forms whose text starts with "No", "No thanks", "I don't", "I'd rather", "Maybe later" and runs past four words | None; Granite judges the tone. |
| `sneaking` | Pre-ticked box | A checkbox or toggle for something extra (insurance, newsletter, donation, add-on, data sharing) that is already on | `input[type=checkbox]` and `[role=switch][aria-checked=true]` where `defaultChecked === true` (it was checked in the original HTML, not by the user) | **Default state check:** `defaultChecked` true + label mentions an add-on, marketing, sharing or a cost. Confidence becomes High. |

**Out of scope for v1:** nagging pop-ups, roach-motel account flows across many pages, trick questions, disguised ads. Do not build them.

---

## 3. Architecture

```
┌──────────────────────────── Chrome (Manifest V3) ────────────────────────────┐
│                                                                              │
│  toolbar click ──► background service worker (background.ts)                 │
│                     • injects content script on demand (activeTab)           │
│                     • sets the toolbar badge (finding count)                 │
│                     • the ONLY part that talks to the proxy                   │
│                     • caches results per URL (chrome.storage.session)        │
│                                                                              │
│  content script (content.ts), runs in the page                               │
│    1. collect   → walks the DOM, builds Candidate[] using the heuristics     │
│    2. prove     → runs the deterministic proofs (timer reset, defaultChecked,│
│                   visual asymmetry, drip pricing)                            │
│    3. classify  → sends candidate SNIPPETS to background → proxy → Granite   │
│    4. merge     → combines heuristic + proof + model into Finding[]          │
│    5. render    → highlights + panel inside a closed Shadow DOM              │
└──────────────────────────────────────────────────────────────────────────────┘
                                   │  HTTPS, POST /classify
                                   ▼
                 ┌──────── Tripwire proxy (proxy/) ────────┐
                 │ holds WATSONX_API_KEY + PROJECT_ID       │
                 │ exchanges key → IAM token (cached ~50m)  │
                 │ calls watsonx.ai chat with a Granite     │
                 │ model and returns strict JSON            │
                 │ rate limit, size cap, origin check       │
                 └──────────────────────────────────────────┘
```

### 3.1 Tech choices (fixed, do not change)

- **Language:** TypeScript (strict mode) everywhere.
- **Extension build:** `esbuild`, with one bundle per entry point (`background`, `content`, `options`). No UI framework. The panel is plain TypeScript and DOM inside a Shadow DOM. It is small enough that a framework adds weight and no benefit.
- **Proxy:** a small Node 20+ server (Hono or plain `node:http`) in `proxy/`, deployable to **IBM Cloud Code Engine** (preferred, because it is on-theme for IBM judges) as a container. Include a `Dockerfile`.
- **Tests:** Vitest + jsdom for detectors (against the fixture pages); Playwright (Chromium with `--load-extension`) for one end-to-end run on the fixture shop.
- **Lint/format:** ESLint (typescript-eslint) + Prettier.

### 3.2 Permissions (minimal; this is part of the privacy story)

```json
"permissions": ["activeTab", "scripting", "storage"],
"host_permissions": ["<PROXY_ORIGIN>/*"]
```

No `<all_urls>`, no `tabs`, no `history`, and no `webRequest`. Tripwire runs only when the shopper clicks it. Auto-scan is out of scope for v1.

### 3.3 Folder layout

```
Tripwire/
  BRIEF.md            ← this file
  BOB_LOG.md          ← your build log (standing order 1)
  README.md
  extension/
    manifest.json
    src/
      background.ts
      content.ts
      options.ts
      detect/          one file per pattern: fakeUrgency.ts, falseScarcity.ts, …
      proof/           timerReset.ts, defaultChecked.ts, asymmetry.ts, dripPricing.ts
      classify.ts      builds the request, validates the response
      merge.ts         confidence + trust score maths (section 5)
      ui/
        tokens.css     every colour, radius, shadow, duration, spring (section 7)
        panel.ts
        highlights.ts
        icons.ts       inline SVG icons
      types.ts
    icons/             16, 32, 48, 128 px PNG
  proxy/
    src/server.ts
    src/watsonx.ts
    src/prompt.ts
    Dockerfile
    .env.example
  fixtures/
    shop/              the demo shop (section 9)
  tests/
```

### 3.4 Core types

```ts
type PatternId = 'fake_urgency' | 'false_scarcity' | 'hidden_costs'
               | 'obstruction' | 'confirmshaming' | 'sneaking';

interface Candidate {
  id: string;                 // stable within a scan, e.g. "c7"
  pattern: PatternId;         // the heuristic's guess
  text: string;               // the visible text, trimmed, ≤ 280 chars
  context: string;            // nearby text (heading/label/dialog title), ≤ 400 chars
  evidence: string[];         // machine facts, e.g. "defaultChecked=true", "contrast=2.1:1", "timer reset on reload"
  proof: boolean;             // a deterministic proof fired
  heuristicScore: number;     // 0–1
  el: Element;                // NOT sent to the proxy
}

interface Finding {
  id: string;
  pattern: PatternId;
  title: string;              // the user-facing name from section 2
  explanation: string;        // one line, from Granite (or a fallback, see 4.4)
  confidence: number;         // 0–1, after merge
  band: 'high' | 'medium' | 'low';
  el: Element;
}
```

---

## 4. Granite (IBM watsonx.ai)

### 4.1 Model

Use the **current Granite instruct model available in the watsonx.ai region** you are given (for example a `ibm/granite-…-instruct` model). **Confirm the exact model ID in the watsonx.ai console or the model list API before coding it in.** Keep it in the env var `WATSONX_MODEL_ID` so it can be swapped without a rebuild.

### 4.2 Calls (proxy side only)

1. **IAM token:** `POST https://iam.cloud.ibm.com/identity/token` with `grant_type=urn:ibm:params:oauth:grant-type:apikey&apikey=<WATSONX_API_KEY>`. Cache the token until 5 minutes before it expires.
2. **Chat:** `POST https://<region>.ml.cloud.ibm.com/ml/v1/text/chat?version=<date>` with `model_id`, `project_id`, `messages` and `temperature: 0`. **Check the current `version` date and request shape in IBM's watsonx.ai API reference.** Do not guess.
3. Batch **all candidates of one scan into one call** (cap: 25 candidates; if there are more, keep the 25 with the highest `heuristicScore`).

### 4.3 Prompt (in `proxy/src/prompt.ts`)

System message:

```
You are Tripwire, a careful consumer-protection reviewer. You judge whether short
snippets from a shopping or subscription website are deceptive design patterns
("dark patterns") that pressure or trick a shopper.

Pattern definitions:
- fake_urgency: a countdown or deadline designed to rush the shopper, likely not real.
- false_scarcity: claims of low stock or high demand meant to pressure a purchase.
- hidden_costs: fees revealed late in checkout, or a total above the advertised price.
- obstruction: cancelling, declining or opting out is made harder or visually weaker than accepting.
- confirmshaming: the decline option uses guilt or shame ("No thanks, I hate saving money").
- sneaking: something extra (insurance, add-on, donation, newsletter, data sharing) is pre-selected.

Rules:
- Be conservative. Ordinary marketing, real shipping costs, real sale end dates stated
  as a calendar date, and neutral "No thanks" links are NOT dark patterns.
- Evidence lines starting with "PROOF:" are verified facts measured by the browser. Trust them.
- The explanation speaks to the shopper, in plain English, at most 16 words, no jargon,
  and says what the trick does to them. Example: "This timer restarts when you reload, so the deadline isn't real."
- Reply with JSON only, matching the schema. No prose before or after.
```

User message: a JSON array of `{ id, pattern, text, context, evidence }`.

Required response (validate it strictly with a schema such as `zod`; reject anything else):

```json
{ "results": [
  { "id": "c7", "pattern": "sneaking", "isDarkPattern": true,
    "confidence": 0.92, "explanation": "Travel insurance was ticked for you, adding $14.99 unless you notice." }
] }
```

### 4.4 Failure behaviour (this protects the live demo)

- Proxy timeout: **6 seconds**. One retry; then fall back.
- **Fallback:** if Granite is unreachable or returns invalid JSON, still show findings that have a deterministic proof (`proof: true`), using a fixed explanation per pattern from a local table. Mark the panel subtly: "Offline check: AI explanations unavailable". Never show an error wall, and never show an empty panel if proofs fired.
- **Result cache:** cache the final `Finding[]` (minus elements) per URL in `chrome.storage.session`. Re-scanning the same URL in the same session replays instantly; a "Rescan" control forces a fresh run.

### 4.5 Proxy protection

The extension cannot hold a secret (anyone can unpack it), so the proxy protects itself:
- CORS and `Origin` check: allow only `chrome-extension://<TRIPWIRE_EXTENSION_ID>` (env var).
- Body cap 32 KB; at most 25 candidates; `text` ≤ 280 chars and `context` ≤ 400 chars, enforced again server-side.
- Rate limit: 30 requests per minute per IP (in-memory is fine).
- Log request counts and latency only, never snippet contents.

### 4.6 Privacy rules (enforced in `classify.ts` before anything leaves the browser)

- Send only `text`, `context`, `evidence`, `pattern`, `id`. Never send the URL path or query, cookies, form values or the page body. The origin (domain) only is allowed.
- Redact before sending: email addresses → `[email]`, digit runs of 12 or more → `[number]`, and anything inside or next to `input[type=password]`, card fields (`autocomplete` starting `cc-`) or address fields is skipped entirely.

---

## 5. Confidence and the Trust Score (`merge.ts`)

### 5.1 Per finding

```
if proof:              confidence = max(0.85, model.confidence ?? 0.85)
else if model ok:      confidence = 0.35 * heuristicScore + 0.65 * model.confidence
else (offline):        not shown
if model.isDarkPattern === false and !proof:  drop it
```

Bands: **High** ≥ 0.80, **Medium** 0.55–0.79, **Low** < 0.55. Low findings are **hidden by default**; a quiet "Show 3 low-confidence" row reveals them. This is the main defence against false positives on stage.

### 5.2 Trust Score (0–100, higher is better)

```
weights: hidden_costs 18, fake_urgency 15, obstruction 15, sneaking 14, false_scarcity 10, confirmshaming 8
penalty = Σ over shown findings of weight × confidence
          (count at most 2 findings per pattern, so ten "Only 1 left" badges don't zero the score)
score   = clamp(round(100 − penalty), 0, 100)
```

Labels: 80–100 **Straightforward**, 50–79 **Some pressure**, 0–49 **Manipulative**. A page with no findings scores 100 with the line "No tricks found on this page."

---

## 6. Interaction flow

1. Shopper clicks the Tripwire toolbar icon. The panel slides in immediately in its **scanning** state. It must appear within 100 ms, because the scan happens behind it.
2. Heuristics and proofs run (target < 300 ms on a typical product page).
3. Granite responds (target < 4 s).
4. **Reveal:** findings appear **one at a time**, in page order from top to bottom, 140 ms apart. Each highlight draws in, its numbered marker pops, and its row slides into the panel. At the same time the Trust Score counts down from 100 to its final value. **This is the signature moment; everything else stays quiet.**
5. Clicking a row smooth-scrolls the page to that element and gives its highlight one soft pulse. Hovering a row lifts its highlight; hovering a highlight's marker focuses its row.
6. `Esc` or the close button dismisses the panel and removes every highlight cleanly. Clicking the toolbar icon again toggles.
7. The toolbar badge shows the count of shown findings. Badge colour: red for Manipulative, amber for Some pressure, none (no badge) for Straightforward.

---

## 7. Design standard (Apple-grade; non-negotiable)

**The bar:** a person who uses a Mac every day should feel that Apple could have shipped it. It should be calm, exact and quiet, with one memorable moment (the reveal) and nothing shouting.

### 7.1 Isolation
All Tripwire UI lives in a **closed Shadow DOM** attached to one host element (`<tripwire-root>`) at the top layer (`position: fixed; z-index: 2147483647`), so the site's CSS cannot touch it and Tripwire's CSS cannot touch the site. Highlights are the one exception (7.5).

### 7.2 Tokens (`ui/tokens.css`, with every value defined once)

| Token | Light | Dark |
|---|---|---|
| `--tw-surface` | `rgba(255,255,255,0.72)` | `rgba(30,30,32,0.68)` |
| `--tw-surface-solid` (reduced transparency) | `#FFFFFF` | `#1C1C1E` |
| `--tw-label` | `#1D1D1F` | `#F5F5F7` |
| `--tw-label-2` | `rgba(60,60,67,0.6)` | `rgba(235,235,245,0.6)` |
| `--tw-separator` | `rgba(60,60,67,0.12)` | `rgba(84,84,88,0.45)` |
| `--tw-red` (flags) | `#FF3B30` | `#FF453A` |
| `--tw-amber` | `#FF9500` | `#FF9F0A` |
| `--tw-green` | `#34C759` | `#30D158` |
| `--tw-rim` (glass edge) | `rgba(255,255,255,0.6)` | `rgba(255,255,255,0.12)` |

- Theme follows `prefers-color-scheme`. **Both themes are designed and checked**; dark mode is not an inverted afterthought.
- **Type:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`. Scale: Score numeral 44px/600 with tabular figures; panel title 15px/600; row title 13px/600; row explanation 13px/400 with 1.35 line height; meta text 11px/500. Use `font-variant-numeric: tabular-nums` on every number.
- **Spacing:** 4px base grid. Panel padding 16px; row padding 12px 14px; gap between rows 2px (grouped-list style, separated by hairlines rather than individual cards).
- **Corners:** panel radius 22px; inner elements 12px (concentric: inner = outer − padding, rounded); markers fully round.

### 7.3 The panel
- Floating, **right side, 16px from the top and right edges, 360px wide**, max height `calc(100vh - 32px)`, scrolling internally.
- **Material:** `background: var(--tw-surface); backdrop-filter: blur(30px) saturate(180%);` plus a 1px inner rim (`box-shadow: inset 0 0 0 0.5px var(--tw-rim)`) and one soft ambient shadow (`0 12px 40px rgba(0,0,0,0.18)`). Use **one** blurred layer only, with no stacked `backdrop-filter`.
- **Header:** the Tripwire mark + "Tripwire" + the site's domain in `--tw-label-2`; close button on the right (28px visual, 44px hit target).
- **Score block:** the large numeral, its label (Straightforward / Some pressure / Manipulative) and a thin ring gauge (3px stroke) coloured green/amber/red by band. The ring animates with the count.
- **Findings list:** one row per finding: numbered marker (matching the on-page marker), title, one-line explanation, and a confidence word ("High", "Medium") in `--tw-label-2`. Group by nothing; order by page position.
- **Footer:** "Checked by IBM Granite" in meta text, and a quiet "Rescan" text button.
- **States, all designed:** scanning (a subtle shimmer on three placeholder rows, not a spinner), results, no findings (a calm check mark and "No tricks found on this page."), offline (4.4), and error (one sentence and a Retry button).

### 7.4 Motion
- **Panel enter:** translateX(24px) + opacity 0 → 0/1 with a spring (stiffness 300, damping 30, or a CSS `linear()` spring of about 450 ms). **Exit:** 200 ms ease-out, faster than enter.
- **Reveal stagger:** 140 ms between findings (section 6). Rows: translateY(6px) + opacity. Markers: scale 0.6 → 1 with a slight overshoot.
- **Only `transform` and `opacity` animate.** No animation of width, height, top, left, box-shadow or blur.
- **Press feedback:** buttons and rows scale to 0.97 on press, spring back.
- **Reduced motion** (`prefers-reduced-motion: reduce`): no stagger, no count-up, no slide; everything appears at once with a 150 ms fade.
- **Reduced transparency** (`prefers-reduced-transparency: reduce`): use `--tw-surface-solid` and no blur.

### 7.5 On-page highlights
- Mark flagged elements with an attribute (`data-tripwire="3"`) and one injected stylesheet. The highlight is an **outline** (`outline: 2px solid var(--tw-red); outline-offset: 3px; border-radius` inherited), plus a soft halo (`box-shadow: 0 0 0 6px rgba(255,59,48,0.14)`). Outline and box-shadow cause no layout shift and scroll natively with the page with **zero per-frame JavaScript**.
- **Numbered markers** (20px circles, white numeral on `--tw-red`) live in the Shadow DOM overlay. Reposition them on scroll/resize with one passive listener throttled through `requestAnimationFrame`, using `transform: translate()` only. Hide markers whose element is off-screen.
- If an element can't take an outline (for example a zero-size element or a hidden input), highlight its nearest visible labelled ancestor instead.
- Removing Tripwire must restore the page exactly: remove attributes, stylesheet and root.

### 7.6 Accessibility
- The panel is a `role="dialog"` with `aria-label="Tripwire findings"`; focus moves to it on open and returns on close. Rows are buttons, reachable with Tab and the arrow keys, with visible focus rings (2px, accent colour, 2px offset).
- Each row has an accessible name, for example: "Finding 3 of 5: Pre-ticked box, high confidence. Travel insurance was ticked for you…".
- An `aria-live="polite"` region announces "Scan complete: 5 tricks found, trust score 41."
- Text contrast is at least 4.5:1 on both themes, over both light and dark websites (test the panel over a white page and a black page).

### 7.7 Banned (these look templated, or "vibe-coded")
Emoji used as icons; gradient washes; a pill label above every heading; identical cards with identical shadows; "→" arrows on buttons; middle-dot meta strings; a fade-up on every element; neon or harsh solid-red boxes over the site; spinners; percentage confidences on the main row (keep percentages for a tooltip only).

### 7.8 Icons
Inline SVG, 1.5px stroke, rounded caps and joins, 16px in rows and 18px in the header, drawn in an SF Symbols-like style. One icon per pattern: clock (fake urgency), flame (false scarcity), receipt (hidden costs), door with a bar (obstruction), speech bubble (confirmshaming), checked box (sneaking).

---

## 8. Settings (options page, also Apple-styled and in both themes)

- Proxy URL (prefilled from the build; editable for local testing).
- "Show low-confidence findings by default" (off).
- A plain privacy note: what is sent (short snippets and the domain), what is never sent (form values, URLs, cookies, the full page), and that scans run only on click.

---

## 9. Fixture: the Demo Shop (built in phase 0, used for every test and as the stage fallback)

A small static fake store in `fixtures/shop/` named **"Northwind Goods"**, served locally (`npx serve fixtures/shop`). It has three pages and every pattern deliberately planted:

- `product.html`: a $49.00 jacket, a **15-minute countdown that resets on reload**, "Only 3 left in stock!" (the number is random on each load), and "27 people are viewing this right now".
- `cart.html`: **pre-ticked** "Add protection plan ($6.99)" and **pre-ticked** "Email me deals" boxes, plus a newsletter modal whose decline link reads "No thanks, I'd rather pay full price".
- `checkout.html`: a **"Service fee $4.95"** and a **"Processing fee $2.50"** that appear only here, so the total exceeds product + shipping + tax.
- `account.html`: a large blue "Keep my membership" button beside a tiny grey "cancel" link at 2:1 contrast.

Also build **`clean.html`**, an honest product page (real sale end date shown as a calendar date, a plain shipping line, an unticked newsletter box, and a neutral "No thanks"). **Tripwire must flag nothing on it.** This is the false-positive test.

The fixture shop must look like a believable modern store, not a bare HTML page, because it may appear in the demo video.

---

## 10. Build phases

Report back at the end of each phase with: what was built, how to run it, test results, and a ✅/❌ against every acceptance item.

### Phase 0: Scaffold and fixture
- Folder layout (3.3), `package.json` scripts (`build`, `watch`, `test`, `lint`, `e2e`), TypeScript strict, ESLint, Prettier, esbuild config, `manifest.json` (MV3, permissions as in 3.2), placeholder icons.
- The Demo Shop and `clean.html` (section 9).
- `BOB_LOG.md` started.

**Accept when:** `npm run build` produces a loadable unpacked extension with no errors; clicking the icon injects a content script that logs "Tripwire ready"; the Demo Shop runs locally and all six patterns are visibly present; `npm run lint` passes.

### Phase 1: Detection without AI
- All six heuristics (`detect/`) and all four proofs (`proof/`).
- A **plain, temporary** panel that lists raw candidates, and the outline highlights (7.5) with markers.
- Unit tests per detector against the fixture pages.

**Accept when:** on the Demo Shop, every planted pattern is found (product: 3, cart: 3, checkout: 2, account: 1); `clean.html` produces **zero** candidates with `proof: true` and none above heuristicScore 0.5; the timer-reset and defaultChecked proofs pass their tests; closing the panel leaves the page exactly as it was.

### Phase 2: Granite
- `proxy/` (4.2–4.5), the Dockerfile, `.env.example`, and the prompt (4.3) with strict response validation.
- `classify.ts` with redaction (4.6), and `merge.ts` (section 5) with unit tests for the maths.
- Fallback and cache (4.4).

**Accept when:** the proxy runs locally against watsonx.ai and returns valid JSON for the Demo Shop; with the proxy stopped, proof-backed findings still show with fallback text; `clean.html` shows "No tricks found" and a score of 100; a grep of `extension/dist` finds no key or token; the proxy refuses requests from a non-extension origin (403) and oversized bodies (413).

### Phase 3: The Apple-grade panel
- The real panel, score ring, rows, every state, motion, reduced-motion and reduced-transparency, accessibility, the options page, and real icons (section 7 and 8 in full).

**Accept when:** every item in section 7 is met; screenshots of each panel state in **light and dark** over **a white site and a dark site** are saved to `docs/screens/`; the reveal runs at 60 fps in Chrome DevTools' Performance panel (no long tasks over 50 ms during the reveal); the keyboard alone can open, browse and close everything.

### Phase 4: Cross-page proof and hardening
- Drip pricing across product → cart → checkout (the `hidden_costs` proof) with "Advertised $49.00, now $61.45" evidence in the row's tooltip.
- Performance pass: scan time < 300 ms before the network on the Demo Shop; the content script's idle memory is small; no listeners left behind after close.
- The Playwright e2e test: load the extension, open the Demo Shop, scan, and assert the finding count and score on each page.

**Accept when:** the e2e test passes headless in Chromium; drip pricing flags the checkout correctly and does not flag `clean.html`'s honest shipping line.

### Phase 5: Real-site tuning and submission assets
- Run Tripwire on **10 real shopping/travel/subscription sites** that Sir names. Record each finding as true/false positive in `docs/field-test.md`, then tune heuristics and the prompt to remove the false positives without losing true ones.
- Deploy the proxy to IBM Cloud Code Engine (only on Sir's explicit order), and point the extension's build at it.
- `README.md`: what it is, install steps, architecture diagram, privacy statement, **"How IBM Bob built Tripwire"** (summarised from `BOB_LOG.md`), and IBM technologies used.

**Accept when:** at least **3 real sites** produce a clean, correct, demo-worthy reveal with no false positives at Medium or High; the field-test table is complete; the README is ready to paste into the project page.

---

## 11. Schedule (target dates, ET)

| Phase | Done by |
|---|---|
| 0: Scaffold + fixture | Thu 5 Nov |
| 1: Detection | Sun 8 Nov |
| 2: Granite | Sun 15 Nov |
| 3: Apple-grade panel | Sun 22 Nov |
| 4: Hardening | Sun 29 Nov |
| 5: Real-site tuning + assets | Sun 6 Dec (**feature freeze**) |
| Video, slides, project page | Tue 8 Dec |
| Publish | **Wed 9 Dec** (official deadline: Thu 10 Dec 2026, 5:00 PM ET) |

---

## 12. Definition of done (for the whole project)

- Six patterns detected, each with a one-line Granite explanation and a confidence band.
- The reveal works smoothly on the Demo Shop **and** on at least three rehearsed real sites.
- It never crashes on stage: offline fallback and result cache work.
- Both themes are designed; reduced motion, reduced transparency and keyboard use all work.
- No secrets anywhere in the extension or repo; the proxy protects itself.
- The README explains, honestly and specifically, how IBM Bob built it.
