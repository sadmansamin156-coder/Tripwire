<!-- [Ember, 10 Dec 2026] Text for the BeMyApp project page, one block per section, ready to paste. -->

# Tripwire: text for the project page

Paste each block into the section of the same name. The words follow Tripwire's own rule: they say what is measured, never what a shop is.

---

## About

**Short description (one line):**

A Chrome extension that measures manipulative design on shopping pages, with IBM Granite as the judge, and shows the shopper the proof.

**Longer description, if the field allows it:**

Tripwire protects online shoppers from dark patterns: countdowns that restart, stock warnings that never change, and fees that appear only at checkout. With one click it checks the page on the shopper's own device, outlines each issue where it appears, and gives the site a Trust Score out of 100. It measures before it accuses, and IBM Granite 4, running locally, judges what measurement alone cannot settle and explains every finding in one plain sentence. It was planned and built with IBM Bob, and it is free and open source.

---

## The Issue

Many online shops are designed to rush people into decisions they would not otherwise make. A countdown restarts when the page is reloaded. "Only 3 left" says the same thing every day. A $49 jacket becomes $68.36 at checkout, after service and processing fees that were never shown on the product page. A cancel link is made small and faint beside a large "Keep" button. Regulators call these dark patterns, and they now appear on a large share of shopping sites.

Shoppers cannot see these tricks as they happen. Spotting a countdown that restarts means reloading and comparing; spotting a hidden fee means remembering the price from three pages earlier. Existing detectors mostly match keywords or send page text to a server, so they accuse without proof, and they leave the shopper with a label rather than evidence.

---

## Our Magic Solution

Tripwire is a Chrome extension that measures before it accuses.

- **One click, and it stays.** It checks the product page, the cart and the checkout as each one opens, until the shopper closes it.
- **Proof, not guesses.** It reads timers against the clock across a reload, watches stock and viewer numbers for changes, compares the checkout total with the price shown earlier, measures button sizes and contrast, and does the arithmetic on prices and deals. Proven findings are rated High; anything unproven stays at Medium.
- **IBM Granite is the judge.** Granite 4 decides what measurement cannot settle, such as guilt-trip wording ("No thanks, I'd rather pay full price"), explains each finding in one sentence, writes the verdict, and drafts a report the shopper can send to a consumer protection body.
- **More than tricks.** It lists the trackers that loaded, including any that keep loading after the shopper presses Reject, checks whether reviews add up, works out the real cost of deals, checks the site and its payment page, and warns before a press on a streaming page's player may open an advert.
- **Private by design.** Granite runs on the shopper's own computer. Tripwire collects nothing, keeps nothing after a check, and never reads what the shopper types. It never blocks, clicks or buys anything: the shopper decides.

---

## How it works

**Step 1: One click**
In this step: the shopper clicks Tripwire's toolbar button. A panel opens at once and the page is checked on their own device. From then on Tripwire follows the tab, checking the cart and checkout as they open.

**Step 2: Measure**
In this step: deterministic checks look for every known pattern on screen and prove what they can. A timer is read twice, before and after a reload; prices are compared across pages and variants; button sizes and text contrast are measured; tracker requests are listed as they load.

**Step 3: Granite judges**
In this step: each short suspect snippet, with its measurements, goes to IBM Granite 4 running locally through Ollama (IBM watsonx.ai is supported as well). Granite decides whether it is a dark pattern, explains it in one plain sentence, and writes the verdict. Guards check every sentence: no number that was not measured, and no word that accuses the shop.

**Step 4: Show the proof**
In this step: each issue is outlined on the page with a numbered marker. The panel shows the Trust Score (the average of every area checked: site, trackers, pressure, price, reviews, delivery), the evidence for each finding, and a "Before you buy" list. If the shopper wants to act, one button prepares a report for the FTC, Citizens Advice or the ICO.

---

## Optional: More Info

**How IBM Bob was used, and its benefit**

Tripwire was planned in one detailed brief (`BRIEF.md`): the problem, the architecture, and the tests that would prove each feature. Bob then received one written order per phase (`docs/bob-orders/`). For each phase Bob planned the work against the brief, built it, ran the tests and logged the session (`BOB_LOG.md`).

Bob built the foundation:
- the project scaffold and toolchain (TypeScript, esbuild, ESLint, Vitest, Playwright);
- the Demo Shop test store, with each pattern documented in its source;
- all six original detectors and the first four proofs (pre-ticked boxes, size and contrast, timer reset, hidden fees at checkout);
- the confidence and Trust Score maths;
- the protected link to Granite and IBM watsonx.ai (origin check, size and rate limits, the prompt);
- the first 52 unit tests.

The benefit: because Bob worked from a written brief and built the tests alongside the code, every later feature stood on a foundation that was already tested. When Bob's trial allowance ran out after Phase 2, the work continued with Claude, which the organisers confirmed is allowed, building on Bob's code rather than replacing it. Every change to Bob's files is marked in the code.

**AI approach**

Measurement first, AI second. Code proves what can be proven. IBM Granite 4 (`granite4:micro`) is the judge for what cannot be proven, and the writer of every explanation and the verdict. It runs locally through Ollama, so no browsing data leaves the device; IBM watsonx.ai can be used instead through a small proxy that keeps the API key off the extension. If Granite is not running, everything measured still shows.

**Quality**

589 unit tests and 141 browser tests, all passing, run in real Chrome against the Demo Shop. The demo video uses the Demo Shop, a test store built with known patterns, so that every feature can be shown repeatably and no real company is named.

**Links**

- Code: https://github.com/sadmansamin156-coder/Tripwire
- Ready-to-load download: https://github.com/sadmansamin156-coder/Tripwire/releases/tag/v0.0.1

---

## Presentation

Upload these five pictures from `C:\Tripwire\page` (stills from the demo video, current build), in this order, plus the slides when they are ready:

1. `1-score-and-findings.png`: one click; the Trust Score and the findings
2. `2-countdown-proven.png`: the countdown proven after a reload, explained by Granite
3. `3-hidden-fees-at-checkout.png`: $49.00 advertised, $68.36 at checkout
4. `4-trackers-and-reject.png`: the trackers on a page, with its cookie banner
5. `5-report-by-granite.png`: the report Granite drafts from the measured facts

---

## Custom form

**3-Minute Video Presentation Link:** the YouTube link (Public), once uploaded.

**IBM SkillsBuild certificate:** upload the PDF of your completion certificate.

---

## Our Team

Sadman Samin: sole builder. Nothing to add.

---

## Before pressing Publish

- [ ] Every section above pasted
- [ ] The YouTube link opens in a private window (signed out)
- [ ] The certificate PDF is uploaded
- [ ] The screenshots (and slides) are in Presentation
- [ ] Publish, before 5:00 PM ET
