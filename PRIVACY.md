# Tripwire privacy policy

Written from the code as it stands on 8 December 2026. `tests/policy.test.ts` fails the
build if this page and the code stop agreeing.

## In one paragraph

Tripwire collects nothing. It has no account, no analytics, no advertising and no server
of its own. When you press its button it reads the page in front of you, checks it, shows
you what it found, and keeps nothing about that site afterwards. The only things saved on
your device are your own settings. Nothing you type into a form is read.

## What happens when you scan

1. **You press the button.** Until then Tripwire runs on no page at all. (Automatic checks
   are a setting, off by default.)
2. **It reads the page in your browser.** The visible text, the buttons, the prices, the
   countdowns, which boxes are ticked, and the addresses of the scripts the page loaded.
   This reading happens on your device.
   On a page there to be watched (a film, a series, anime) it also reads which element
   lies over the player, what the buttons beside it say and which other sites the page's
   links lead to. Those link destinations are counted on your device and are never sent;
   Tripwire does not press, open or fetch any of them.
3. **It asks IBM Granite about the suspect lines only.** See "What is sent" below.
4. **It shows you the result.** That is the end of it. Close the panel with the cross, or
   close the tab, and Tripwire stops; the readings it held for that visit are cleared.
5. **It closes itself if you go away.** After five minutes with no movement (two or
   fifteen, if you choose) it asks once, "Still there?", and 30 seconds later it closes
   and stops, exactly as the cross does.

## What is never read

- **What you type.** The value of a text, email, password, address or card field is never
  read, on any page, even on your own device. The only input values the code reads are the
  words on buttons (`<input type="submit">` and the like). One function,
  `buttonValue` in `extension/src/visibility.ts`, is the only place a field's value is
  read, and a test keeps it that way.
- **What you do with the pointer or the keyboard.** To close itself when you are away,
  Tripwire notices _that_ the pointer moved or pressed, the wheel turned or the screen was
  touched; it does not read where, on what, or which. Keys are not listened to at all. One
  number is held in the page's memory, the time of the last movement, and it goes when the
  panel closes. The code is `extension/src/presence.ts`, and a test keeps it from reading
  anything from a movement.
- **Cookies, browsing history, other tabs, network traffic.** Tripwire has no permission
  to see them.

## What is sent, and where

Tripwire talks to one place: the proxy, a small program that runs on your own computer
(`http://localhost:3001`). The extension has no other network code.

| What                                                                                                               | When                                                                                 | Where it goes                                                                                    |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Up to 25 suspect snippets of page text, 280 characters each, with the heading nearby and what the browser measured | Each scan that finds something to ask about                                          | Proxy, then IBM Granite                                                                          |
| The summary lines of the result (for the one-line verdict)                                                         | Each scan                                                                            | Proxy, then IBM Granite                                                                          |
| Up to 40 reviews from the page                                                                                     | When the page shows five or more reviews                                             | Proxy, then IBM Granite                                                                          |
| The facts of the result                                                                                            | Only when you ask for a report                                                       | Proxy, then IBM Granite                                                                          |
| The site's name alone, such as `example.shop`                                                                      | When you press the button (or on automatic checks, only if you turned "site age" on) | Proxy, then the public domain registry (`rdap.org`) and the Internet Archive (`web.archive.org`) |

Before anything leaves the page, email addresses, phone numbers and any number of seven
digits or more are removed, and a line that greets you by name is dropped whole.

**Where Granite runs.** By default, on your own computer, through Ollama
(`127.0.0.1:11434`): the snippets never leave the machine. If the person who set the proxy
up gave it an IBM watsonx.ai key, Granite runs at IBM instead (`iam.cloud.ibm.com` and the
watsonx.ai address), and the snippets above go there under IBM's terms. The panel says
which of the two answered.

The proxy keeps nothing. Its log records how many items were asked about and how long the
answer took, never their text.

Never sent: the full page, the page's address, cookies, anything you typed.

## What is kept

**After a scan, nothing about the site.**

| Kept                                                                                                                                                                                                                                                                                                                                    | Where                                                                | Until                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Your settings: `checksOff`, `remember`, `sensitivity`, `showLowConfidence`, `autoScan`, `autoOpen`, `autoPaused` (sites you paused yourself), `domainAge`, `stayMinutes`, `proxyUrl`                                                                                                                                                    | This browser (`chrome.storage.local`)                                | You change them or remove Tripwire                                       |
| The readings one page is compared with on the next: `tripwire_timers_` (countdowns), `tripwire_prices_` and `tripwire_journey_` (prices along the way), `tripwire_scarcity_` (stock claims), `tripwire_age_` (a site's public records), `beamHosts`, `followTabs`; and where you dragged Tripwire's capsule on the screen (`capsuleAt`) | The browser's memory only (`chrome.storage.session`), never the disk | You press the cross or close the tab; and always when the browser closes |

These readings exist because a trick is often only provable across two pages: a countdown
that starts again after a reload, a fee that appears at checkout.

**Only if you switch on "Remember across visits"** (off by default) does Tripwire keep, in
this browser and nowhere else: each site's score per visit (`tripwire_site_`), prices per
shop (`tripwire_price_`), and the claims a page made (`tripwire_history_`). That is in
effect a list of sites you checked, which is why it is yours to switch on. "Forget" in
Settings clears every one of these, and the session readings with them.

A report is saved as a file, or copied, only when you press the button for it. It goes to
your downloads or your clipboard and nowhere else.

## What Tripwire uses

**Browser permissions**

| Permission                                                                                                                                                    | Why                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `activeTab`                                                                                                                                                   | To read the one tab you pressed the button on                                                    |
| `scripting`                                                                                                                                                   | To run the checks in that tab                                                                    |
| `storage`                                                                                                                                                     | To save your settings, and hold the session readings above                                       |
| `http://localhost:3001/*`                                                                                                                                     | To reach the proxy on your own computer                                                          |
| Optional, asked for only when you turn on automatic checks or name a different proxy: `https://*/*`, `http://*/*`, `http://localhost/*`, `http://127.0.0.1/*` | To check pages as they open without a click, and to follow you from one shop's site to another's |

**Services**

| Service                                                | Used for                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| IBM Granite through Ollama, on your computer           | Judging the suspect lines, the one-line verdict, the review summary, the report |
| IBM watsonx.ai, only if the proxy is set up with a key | The same, run at IBM                                                            |
| The public domain registry, through `rdap.org`         | When a site's address was registered                                            |
| The Internet Archive, `web.archive.org`                | When the site was first seen on the web                                         |

Tripwire loads no code, fonts or rules from the web, and uses no third-party analytics,
crash reporting or advertising.

## Your controls

- **The cross** ends the check on that tab. So does being away: Settings, "Staying open" sets how long.
- **Settings, Memory:** "Remember across visits" (off by default) and "Forget".
- **Settings, every check:** each can be switched off, and a check that is off is not run.
- **Removing the extension** removes everything it saved.

## Children, sale of data, changes

Tripwire holds no personal data, so there is none to sell, share or hand to anyone, about
adults or children. If the code changes what is read, sent or kept, this page changes in
the same commit, and the test that pins it makes sure of that.
