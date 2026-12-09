# Tripwire

A Chrome extension that catches manipulative shopping-site design ("dark patterns") live on the page, with **IBM Granite** judging every suspect and explaining it in one plain sentence.

Built for the IBM AI Builders Challenge. See **How IBM Bob built Tripwire** below.

![The first view on the Demo Shop's product page: the score, the trace, the verdict and one row for each question](docs/screens/dark-product.png)

## What it does

Click the Tripwire button on any page. A small panel slides in at once, the page is checked on your device, and each trick it finds is outlined in place with a numbered marker. The panel lists every finding in one line with a confidence level, and gives the site a **Trust Score** out of 100: the average of every area it checked (the site, its trackers, pressure, price, reviews, delivery), so one number answers for the whole page, not for the tricks alone. Any trick shown, or a warning in any area, holds the score at 79 or below.

**One click, and it stays.** After that click Tripwire follows the tab: the product page, the cart and the checkout are each checked as they open, with no second click, until you press the cross or close the tab. If you go away it ends by itself: after five minutes with no movement of the pointer it asks "Still there?", and closes 30 seconds later unless you press Stay. It tells you are there from movement alone and reads nothing from it; keys are not listened to. On every page a short **Before you buy** list names what to check before you pay: an extra you did not choose and what it adds, a notice the shop printed small, a renewal, a final sale, and what the page does not state (a delivery date, the shipping cost, a returns policy). Each point is a button: one press goes to the place on the page it speaks of (the extra, the notice, the low-star reviews, the shop's own returns page), so you never hunt for it.

**Find it on this page.** A shop orders a listing to suit itself. On a page that shows several products Tripwire names the cheapest, the most expensive, the best rated and the lowest rated of those shown, and the shop's own sort or filter control, and one press goes to each. It compares only what is on the page in front of you, and says so.

| Finding            | What it catches                                                                                                                                                                                                                                                                                                                                                         | How Tripwire proves it                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Countdown pressure | A timer that restarts when you reload, a deadline that never moves, or one that ran out yesterday and is back today                                                                                                                                                                                                                                                     | Reads the timer on two checks and compares it with the clock; remembers deadlines across visits                                                                                           |
| Pressure tactic    | "Only 2 left", "30 people are viewing this"                                                                                                                                                                                                                                                                                                                             | The number changes on reload with no purchase, or says the same on several different days                                                                                                 |
| Hidden fee         | Service or processing fees that appear only at checkout                                                                                                                                                                                                                                                                                                                 | Compares the checkout with the price shown earlier                                                                                                                                        |
| Hard to cancel     | A cancel link made small and faint next to a big "Keep" button                                                                                                                                                                                                                                                                                                          | Measures relative size and text contrast                                                                                                                                                  |
| Guilt-trip wording | "No thanks, I'd rather pay full price"                                                                                                                                                                                                                                                                                                                                  | Granite judges the wording                                                                                                                                                                |
| Pre-ticked box     | Insurance or newsletters ticked for you                                                                                                                                                                                                                                                                                                                                 | Reads the box's default state                                                                                                                                                             |
| Price catch        | A "From $12" perfume whose $12 is the deodorant; "3 for $12" when one is $3.99; a price only after a mail-in rebate; "$0*" with the plan in a footnote                                                                                                                                                                                                                  | Does the arithmetic on the page's own prices and variants                                                                                                                                 |
| Streaming pages    | On a page there to be watched, free or paid: whether the address is the service's own, a see-through layer over the player, buttons that say Play or Download and lead to another site, a card asked for a "free" account, a "player update", "press Allow to continue", a virus alarm, advert services that open new windows, and where the links beside the player go | Probes five points on the player for what lies on top; reads each button's words against where it leads; checks the address against a list of services whose own addresses were confirmed |

**Deal maths.** Offers are not tricks, but their real cost is often hidden. Tripwire lists every offer on the page and works it out: "Buy 2, get 1 free" on a $24 candle is "Take 3, pay $48.00: $16.00 each, 33% off. Buy 2 or fewer and nothing comes free." It reads buy-X-get-Y, BOGO, B2G1, second-item-half-price, "3 for $10", "20% off 3 or more", spend thresholds, teaser prices ("$9.99 a month for 3 months, then $19.99": $209.88 over the first year) and free trials. An offer worked out is a fact, not a fault, and takes nothing off the Trust Score.

**Trackers.** Tripwire also lists who is watching: session-recording tools that can replay your clicks and typing (Hotjar, Microsoft Clarity, FullStory and others), advertising pixels (Meta, TikTok, Google Ads, Criteo and others), analytics and tag managers. It reads only what the page has already loaded, on your device, and notes when they loaded while a cookie banner was still waiting for your answer. Tracking is common and often lawful, so Tripwire states what loaded rather than passing judgement; in the Trust Score the Trackers area reads 100 when none were found, 75 when some were, and 40 when they kept loading after you pressed Reject.

**Reject means reject?** When the shopper presses Reject (or "Essential only", "Decline") on a cookie banner while the panel is open, Tripwire watches for eight seconds and lists every advertising, analytics or session-recording service the page contacts afterwards, with how long after the click. Google Consent Mode pings that declare the refusal are not counted. Tripwire never clicks anything itself, and it states what loaded, not whether it was allowed.

**Review check.** No tool can prove a single review fake, so Tripwire reports what it can measure: a headline rating that its own star breakdown does not add up to, a review count the breakdown does not reach, word-for-word copies under different names, many reviews dated the same day, reviews sorted best-first by default, and reviews that say the product was given free. Each row takes the shopper to the reviews it is about, one per click ("1 of 2", "2 of 2"). A measured oddity makes Reviews a warning, which counts in the Trust Score like any other area.

**Proof over days.** After a check Tripwire keeps nothing about a site. If you turn on **Remember across visits** in Settings, it keeps a page's countdowns and stock claims on your computer only (and Settings can forget them). A countdown whose deadline ran out on an earlier visit and is back with a new one is proven; "Only 2 left" on several different days is noted.

**Report.** One button turns the findings into a report the shopper can send to a consumer body (FTC in the US, Citizens Advice or the ICO in the UK). IBM Granite writes the opening paragraph from the measured facts only, never the page address; the site, page, time, every measurement and a screenshot are added on the device. The shopper copies or saves it and sends it themselves. Every line says what was seen; none says a law was broken.

**Blocked pages.** A bot check or "Access Denied" page gets no score: the panel says it could not check the page.

**Settings.** Every check can be switched off on its own, so a shopper who only cares about prices can keep just those.

Proofs are deterministic and run on your device. Granite judges what proofs cannot settle and writes the explanation the shopper reads. If Granite is unreachable, everything measured still shows, the verdict is the one written on the device, and the footer reads "Granite is not running".

Tripwire only reports what it can stand behind:

- Only elements on screen now are checked. Closed dialogs, hidden drawers and parked widgets are skipped.
- Copies of the same trick make one row.
- High confidence is kept for proven findings; unproven ones stay at Medium (guilt-trip wording, which Granite judges, is the exception).
- An explanation may not claim what was not measured: no "it resets when you reload" unless a reload was measured.

## Install and run

You need Node 22 and Chrome. For Granite's own judgement, also [Ollama](https://ollama.com) with the model pulled once:

```bash
ollama pull granite4:micro
```

Then two commands, from the repository's folder:

```bash
npm install
```

```bash
npm run demo
```

`npm run demo` builds the extension and the proxy, looks for Granite, starts the proxy and the Demo Shop (a fixture store with every pattern built in), and prints what to open. If Ollama or the model is missing it says which, gives the command that fixes it, and carries on with fixed answers; the panel's footer then reads "Granite is not running", and everything Tripwire measures on the device still shows.

Load the extension once: open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select the `extension/dist` folder the command printed. Then visit `http://localhost:4173/product.html` and click the Tripwire button. Walk on to the cart and checkout to see the hidden-fee proof across pages.

To use IBM watsonx.ai in place of local Granite, copy `proxy/.env.example` to `proxy/.env` and set `WATSONX_API_KEY`; `npm run demo` reads that file. The key stays in the proxy and never reaches the extension.

### What you see

The first view, pictured at the top of this page, answers in one glance. The dial is the Trust Score. The trace under it has one channel for each row below, flat where nothing was found and raised where something was. The sentence is the verdict. Then one row for each question:

| Row      | What it answers                                                                                                                                                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Site     | Is this address what it claims to be? The address, the page, and the public records: when the domain was registered and when the site was first seen. Also the caution notices the shop prints itself ("Please note:", a restocking fee, "sold as is"), each one press from where it stands on the page |
| Trackers | Who is watching: advertising, analytics and session-recording services the page has loaded, and what loads after you press Reject                                                                                                                                                                       |
| Pressure | Countdowns, stock claims, guilt-trip wording, pre-ticked boxes, hard-to-cancel choices; how many, and how many are proven                                                                                                                                                                               |
| Price    | Fees added at checkout, paid extras ticked or switched on for you (the small shipping-protection switch in a corner of the cart), prices that are not what you pay, offers worked out to their real cost                                                                                                |
| Reviews  | What can be measured about the reviews shown: rating arithmetic, copies, same-day bursts, sorting                                                                                                                                                                                                       |
| Delivery | What the page states on delivery, shipping cost and returns, beside how past buyers say their deliveries went                                                                                                                                                                                           |

A row appears only when the page gives it something to answer; Site, Trackers and Pressure always answer. Pressing a row opens its detail.

![The More view: each row's detail in a section, with Settings beside it](docs/screens/dark-more.png)

**More** holds the detail behind each row, one section each, and **Settings**: every check can be switched off, remembering across visits can be switched on and what it holds forgotten, and "Your data" says what is sent, what is kept and what Tripwire uses.

## How it works

```
toolbar click ─▶ background service worker ─▶ injects the content script (activeTab)

content script, on the page
  1. detect   six heuristics find suspects in the visible text and controls
  2. prove    deterministic proofs: pre-ticked, size and contrast, timer reset,
              changing numbers, drip pricing across pages
  3. reveal   proven findings appear at once
  4. classify short snippets ─▶ service worker ─▶ Tripwire proxy ─▶ IBM Granite
  5. merge    Granite's verdicts and explanations update the panel in place

Tripwire proxy (proxy/)
  checks the extension's origin, size limits and rate, caches answers,
  and calls Granite: local granite4:micro via Ollama, or IBM watsonx.ai
```

The panel lives in a closed Shadow DOM, so no site's styles can reach it. It follows the system light or dark theme, honours reduced motion and reduced transparency, and works by keyboard (arrows to move, Esc to close) and screen reader.

**Permissions:** `activeTab`, `scripting` and `storage`. Tripwire never runs until you click it, unless you turn on "Scan pages as they open" in Settings; the browser then asks once for permission to read web pages.

## How the Trust Score is worked out

One number out of 100, the same rule on every kind of page. A test (`tests/scoring.test.ts`) reads this section and fails if the code stops matching it.

- **Areas.** The score is the plain average of every area the page has: Site, Trackers, Pressure (called Player on a page to watch), Price, Reviews, Delivery. An area the page does not have, or one you switched off, is left out; it is never counted as 100.
- **What an area scores.** Clear: 100. A note: 75. A warning: 40. Pressure and Price score finer than that: 100 less a sum for each trick found, by its kind and how sure Tripwire is.
- **The ceiling.** Any trick shown, or a warning in any area, holds the score at 79 or below, however clean the other areas are.
- **The words.** 100 with nothing found: "All clear". 80 to 99: "Mostly clear". 50 to 79: "Some concerns". Below 50: "Serious concerns".

## Privacy

Tripwire collects nothing: no account, no analytics, no server of ours. The extension talks to one address, the proxy on your own computer. The full policy, with every permission, service and stored key, is in [PRIVACY.md](PRIVACY.md); a test holds it to the code.

- **Sent to Granite:** at most 25 short snippets of suspect text (280 characters each), the heading nearby, the facts Tripwire measured, the summary lines, and up to 40 reviews from the page you are on, so Granite can sort how past deliveries went. Emails, phone numbers and any run of seven or more digits are removed first, and a line that greets you by name is not sent. With local Granite none of this leaves your machine, and the panel's footer says where Granite ran.
- **Kept on this device:** nothing about the sites you check; only your settings. While you shop, the readings one page is compared with on the next (countdowns, prices, stock claims, a site's public records) are held in the browser's memory, never on disk. They go when you press the cross, close the tab or are away for five minutes, and always when the browser closes. Only if you switch on **Remember across visits** (off by default) are each site's score, its prices and its claims kept in this browser, and **Forget** clears all of it.
- **Never read, never sent:** what you type into a form is not read at all, even on your device. Page addresses, cookies and the full page are never sent. The tracker list and the review arithmetic are worked out on your device.
- **Only when you ask:** when you click the Tripwire button, the site's name alone (such as `example.shop`, never the page) goes through your proxy to the public domain registry and the Internet Archive, to learn when the address was registered and when the site was first seen. Automatic scans do this only if you turn on "Check public records on automatic scans". A "Look it up" link opens that site only when you click it.
- **The report:** only the measured facts go to Granite for the summary. The report itself, with its screenshot, is built on your device and sent by you, if you choose.
- **The proxy's log:** counts and timings only, never text.
- **When it runs:** when you click. If you turn on "Scan pages as they open", also as each page loads, except sign-in pages.
- No key lives in the extension. A watsonx.ai key, if used, stays in the proxy's `proxy/.env`, which git ignores.

## What it does not cover

- **Whether a streaming site is licensed.** Tripwire says whether an address is the real one of a service on its own list, and what the page does to the person watching. A licence is a contract no page shows.
- **Blocking adverts.** Tripwire is not an ad blocker: it shows and points. An advert that opens from script alone, with no layer and no link on the page, cannot be seen before the click; when the page loads a service known for those, Tripwire says so.

- **Pages inside another company's frame.** A checkout or review widget served in a frame from another company is not read; Tripwire reads the page you are on.
- **Languages the wording checks have no words for.** The checks that read wording (pressure phrases, guilt-trip wording, delivery and returns terms) know English. A shop in another language still gets everything that is measured: timers, prices along the way, trackers, the site check and the public records.
- **Pages behind a sign-in.** Tripwire never signs in and automatic scans skip sign-in pages.
- **Reviews a shop loads only on a separate page.** Past buyers' deliveries are sorted from the reviews shown on the page in front of you.
- **Every way a site can refuse a visit.** Tripwire knows the usual block, bot-check, error and maintenance pages and gives them no score. A refusal in unusual words is read as an ordinary, empty page.
- **Products the page does not show.** "Cheapest" and "best rated" are of the items on the page in front of you, not of the shop's whole range or its next page; a shop with an unusual layout may show no list at all.
- **Comparing across shops, and calling a review fake or a site a scam.** Tripwire states what it measured on this page.

## Tests

```bash
npm test            # 513 unit tests (Vitest, jsdom)
npm run lint        # ESLint, typescript-eslint strict
npm run typecheck
npm run build && npm run e2e   # 132 end-to-end tests: the real extension in Chromium
```

The end-to-end suite loads the built extension, scans every Demo Shop page (including a marketplace page rebuilt from a real field test, with hidden dialogs and repeated tricks, and an offers page with every price trick above, a tracked page whose Reject button loads trackers anyway, a reviews page, and a block page; every vendor tag is answered locally) against the proxy in mock mode, and checks counts, scores, the badge, the offline fallback, keyboard use, reduced motion, clean teardown (no listeners left behind), contrast over white and black sites, and the settings page. It saves screenshots of both themes to `docs/screens/`.

## How IBM Bob built Tripwire

Tripwire was planned in a single brief, [`BRIEF.md`](BRIEF.md), and built in phases from order files in [`docs/bob-orders/`](docs/bob-orders/). The session-by-session log is [`BOB_LOG.md`](BOB_LOG.md).

**What IBM Bob built (Phases 0 to 2):**

- The project scaffold and toolchain: TypeScript, esbuild, ESLint, Vitest, Playwright.
- The Demo Shop fixture (product, cart, checkout, account and a clean control page), each trick documented in its source.
- All six detectors and four of the deterministic proofs (pre-ticked boxes, size and contrast asymmetry, timer reset, drip pricing).
- The confidence and Trust Score maths, and the fallback explanations.
- The proxy: origin check, size and rate limits, the Granite prompt and the watsonx.ai client.
- The first 52 unit tests, and the fixed extension ID.

**What came after.** Bob's coins ran out after Phase 2. The organisers confirmed that other AI tools are allowed, so the remaining work was written with Claude (Anthropic) in Claude Code, building on Bob's code rather than replacing it. Every change to Bob's files is marked in the code. That work:

- moved the Granite call to the service worker (from the content script it carried the page's origin, which the proxy rightly refused), and added local Granite through Ollama;
- fixed clashing candidate ids, which had paired Granite's answers with the wrong findings, plus a page-order sort that sorted nothing and a contrast check that read transparent backgrounds as black;
- added guards so Granite never parrots the site's own sales copy or explains the wrong trick;
- built the Phase 3 panel and highlights, the settings page, the icons, the changing-number check and the proof tooltips;
- field-tested it on real fragrance shops and marketplaces, and fixed what that exposed: findings on hidden elements, duplicate rows, reload claims nobody measured, and a timer proof that missed a countdown restarting at the same value;
- added price catches, deal maths and per-check settings, after a field test found a perfume listed from the price of its deodorant, and the tracker list;
- added "Reject means reject?", the review check, proof over days, the Granite-written report and the blocked-page state, after a live test on 11 shops;
- added the site check, the payment check, the optional domain-age lookup, five more tricks (confusing wording, a neutral button that starts a subscription, faint "Sponsored" labels, pop-ups with no way out, add-ons placed in the cart), the "Before you pay" card, Defuse, site trust history and optional scanning as pages open;
- wrote the end-to-end suite and 239 more unit tests, and brought the motion up to a ten-rule standard (mask reveals, skeleton-to-row handoff, blur crossfades, an odometer Trust Score, rubber band, focus staging, 44 pt targets, under 400 ms to respond), each measurable rule proven by a test.

**How it differs from other dark-pattern detectors.** Existing tools ([Dark Pattern Detector](https://chromewebstore.google.com/detail/dark-pattern-detector/hflbnjnhcpbgljocmpfgpfgjgmjpjdhj), the [Berkeley Deceptive Pattern Detector](https://www.ischool.berkeley.edu/projects/2026/deceptive-pattern-detector), and keyword-based extensions) classify text with keywords or a trained model, and some send page text to a server. Tripwire measures before it accuses (timers against the clock, numbers across reloads, button sizes, prices across pages and variants), has Granite explain only short snippets, and is the only one of these to check prices and deals, to show which trackers loaded and which kept loading after you pressed Reject, to check reviews' own arithmetic, or to hand the shopper a report they can file.

**IBM technologies used:**

- **IBM Bob:** planned against the brief and built Phases 0 to 2.
- **IBM Granite 4** (`granite4:micro`), run locally through Ollama: judges every suspect and writes each explanation.
- **IBM watsonx.ai:** supported as a backend (set `WATSONX_API_KEY`); the demo runs on local Granite.

## Fair use and disclaimer

Tripwire reports measurements of the page you are looking at, at the moment you look. It is not legal advice, and a finding is not a statement that any company broke the law or meant to mislead: stock can genuinely stay low, and some services may lawfully run without consent. Tripwire runs in your own browser, only when you click it or on the pages you open if you switch automatic scanning on, and never crawls sites, gets round bot checks or sends anything on your behalf. Company names appear only as the names of the services a page loaded.

Licensed under the [MIT License](LICENSE).
