# Order 2: Phase 3 and Phase 4, slimmed for a 2 December deadline, in one unattended run

Bob, Sir is away and cannot answer questions. **Work through this whole order without stopping to ask.** Where something is ambiguous, choose what best fits BRIEF.md, note the choice in `BOB_LOG.md`, and carry on. Order 1 is finished; read `docs/bob-orders/ORDER-1-REPORT.md` first.

Read only these: BRIEF.md §5, §6, §7 (all of it), §8, §9 and §10 (Phase 3 and Phase 4).

## A. Phase 3: the Apple-grade panel
Build the real panel exactly as §7 and §8 say. That covers:
- isolation (shadow DOM);
- tokens;
- the score ring and the rows;
- every state: scanning, results, "No tricks found", offline fallback;
- motion, with reduced motion and reduced transparency respected;
- the accessibility points in §7.6;
- the options page;
- real icons.

Observe the banned list in §7.7 strictly. The temporary Phase 1 panel goes.

**Cut for time** (record each cut in BOB_LOG): skip the 60 fps DevTools trace. Instead, keep the reveal to transform and opacity only, with no layout-triggering animation.

## B. Phase 4: cross-page proof and hardening
- Drip pricing across product, then cart, then checkout, with the evidence in the row's tooltip. The pre-ticked protection plan stays a `sneaking` finding and is never counted twice.
- After close, no listeners, nodes or styles may be left behind. Add a unit test that proves it.
- **Playwright e2e test** (`npm run e2e`). It must:
  - load the unpacked extension headless in Chromium (use the fixed `key` ID from Order 1);
  - serve `fixtures/shop/` locally;
  - start the proxy in MOCK mode;
  - scan product, then cart, then checkout, then account, then clean, in that order;
  - assert the finding count and the score on each page.
- **Screenshots:** the e2e test saves PNGs of each panel state, in light and in dark, to `docs/screens/`. These are used for the slides.

## C. Done means all of these pass. Run them in the Ubuntu (WSL) terminal and fix until green
- `npm run build`, `npm run lint` (zero warnings), `npm test` and `npm run e2e` all pass.
- `clean.html` shows "No tricks found" and a score of 100.
- With the proxy stopped, the proof-backed findings still show, with the offline note.
- Tab and Escape alone can open, browse and close the panel.
- `grep -rEi "apikey|api_key|bearer" extension/dist` finds nothing secret.

## D. Finish
1. Add a `BOB_LOG.md` entry.
2. Update `README.md` with:
   - what it is;
   - install steps (load unpacked from `extension/dist`; run the proxy with the key in `proxy/.env`);
   - an architecture diagram in text;
   - a privacy statement;
   - **"How IBM Bob built Tripwire"**, summarised honestly from BOB_LOG.md;
   - the IBM technologies used.
3. **As the last action**, write `docs/bob-orders/ORDER-2-REPORT.md`. Give a ✅ or ❌ against every item in section C and every acceptance item for Phases 3 and 4, and list what was cut.
4. Do not run git. Do not commit.
