# Order 1: Phases 1 and 2 (detection + Granite), in one unattended run

Bob, Sir is away for exams and cannot answer questions. **Work through this whole order without stopping to ask.** This overrides BRIEF.md's "one phase per session, then wait": do Phase 1, then Phase 2, in this one session. Where something is ambiguous, pick the option that best fits BRIEF.md, write the choice in `BOB_LOG.md`, and keep going.

Read first, and only these: BRIEF.md §0, §2, §3, §4, §5, §6, §7.5, §9 and §10 (Phase 1 and Phase 2). Skip §7.1–7.4 and §7.6–§8 for now; the panel here is plain and temporary.

## A. Fix these Phase 0 faults first
1. `extension/manifest.json`: replace the `"<PROXY_ORIGIN>/*"` placeholder with `"http://localhost:3001/*"`.
2. `scripts/build.mjs`: build `content.ts` as **IIFE**, not ESM. Content scripts injected with `chrome.scripting.executeScript({ files })` cannot be modules. Keep the background as ESM.
3. **Fixed extension ID:** generate an RSA key pair with Node's `crypto` module. Put the base64 public key in the manifest's `"key"` field, so the unpacked extension has the same ID on every machine. Write the resulting extension ID into `proxy/.env.example` as `TRIPWIRE_EXTENSION_ID` and into `BOB_LOG.md`. **Do not save the private key anywhere in the repo**; throw it away.
4. Fixture dates: in `fixtures/shop/` move every year to 2026 or 2027. That covers "© 2024", clean.html's sale end "30 November 2024" (make it 31 January 2027), and "Auto-renews 15 Jan 2025" (make it 15 Jan 2027).
5. The fixture's "Home" link points to a missing `index.html`. Add a simple `fixtures/shop/index.html` in the same store style that links to all five pages.

## B. Phase 1: Detection without AI
Build exactly what §10 Phase 1 lists: all six detectors, all four proofs, the plain temporary panel, the outline highlights, and unit tests.

- **Scan history (needed by timer-reset and drip pricing):** keep a small per-origin history in `chrome.storage.session`. It holds the timer readings and the price seen on each page. The proofs compare against it. A scan with no history must still work; the proof is then simply false.
- **Drip pricing:** do not count the pre-ticked $6.99 protection plan twice. It is a `sneaking` finding. The drip proof covers only the fees added on top of the advertised price. Work the evidence figures out from the fixture's real numbers, not from the example "$61.45" in the brief.

## C. Phase 2: Granite
Build exactly what §10 Phase 2 lists: the proxy, the Dockerfile, the prompt with zod validation, `classify.ts` with redaction, `merge.ts` with unit tests for the maths, the fallback and the cache.

- **There is no watsonx.ai key yet.** Sir adds it later to `proxy/.env`, which is git-ignored. You must never create `.env` and never put a key in any file.
  - Follow IBM's current API reference for the IAM and chat calls (§4.2).
  - Add a **mock mode**: when `WATSONX_API_KEY` is empty, or `WATSONX_MOCK=1`, the proxy answers from deterministic rules instead of calling IBM. It must log one clear line at startup: `MOCK MODE: Granite not called`. It returns the same JSON schema, so the whole pipeline can be tested now. Real mode must be a one-line change: setting the key.
- **Proxy tests** (vitest, with no network):
  - Origin check gives 403.
  - Body over 32 KB gives 413.
  - Over 25 candidates are trimmed.
  - The rate limit gives 429.
  - Invalid Granite JSON leads to the fallback.
  - Mock mode returns schema-valid output.
- In `proxy/.env.example`, document `WATSONX_URL` (region), `WATSONX_PROJECT_ID`, `WATSONX_MODEL_ID` and `WATSONX_API_KEY`, with placeholder values only. Add an `npm run proxy` script.

## D. Done means all of these pass. Run them yourself in the Ubuntu (WSL) terminal and fix until green
- `npm run build`, `npm run lint` and `npm test` all pass, with zero errors and zero warnings.
- Detection counts on the Demo Shop: product 3, cart 3, checkout 2, account 1. `clean.html` gives zero proof-backed candidates and none above heuristicScore 0.5. Prove it with unit tests over the fixture HTML (jsdom).
- `grep -rEi "apikey|api_key|bearer|WATSONX" extension/dist` finds nothing secret.

## E. Finish
1. Add a `BOB_LOG.md` entry for this session (standing order 1).
2. Write `docs/bob-orders/ORDER-1-REPORT.md` as the **last** action. It must contain:
   - what was built;
   - the commands to run it;
   - the test output summary;
   - a ✅/❌ for every acceptance item in Phase 1 and Phase 2. Mark the "runs against watsonx.ai" item ⏳ pending the key.
   - anything you could not finish, and why.
3. Do not run any git command. Do not commit.
