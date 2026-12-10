// [Ember, 30 Nov 2026] End-to-end: the real extension in Chromium on the Demo Shop,
// with the proxy in mock-Granite mode (deterministic answers, no model needed).
import { readFileSync } from 'node:fs';
import type { Page, Worker } from '@playwright/test';
import fs from 'node:fs';
import {
  SHOP,
  badgeText,
  clickToolbar,
  expect,
  openMore,
  panel,
  stubTrackers,
  test,
  waitForFinal,
} from './extension.js';

const SCREENS = 'docs/screens';

/** Runs in the content script's isolated world (the page's own world cannot see its
 *  listeners): records every listener added to or removed from window and document. */
async function installProbe(worker: Worker): Promise<void> {
  await worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs[tabs.length - 1];
    if (tab?.id === undefined) throw new Error('no tab');
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        type Entry = { target: EventTarget; type: string; fn: unknown; capture: boolean };
        const live: Entry[] = [];
        const cap = (o: unknown): boolean =>
          typeof o === 'boolean' ? o : Boolean((o as { capture?: boolean } | undefined)?.capture);
        const add = EventTarget.prototype.addEventListener;
        const remove = EventTarget.prototype.removeEventListener;
        EventTarget.prototype.addEventListener = function (type, fn, opts) {
          if (this === window || this === document) {
            const once = typeof opts === 'object' && opts.once;
            if (!once) live.push({ target: this, type, fn, capture: cap(opts) });
          }
          add.call(this, type, fn, opts);
        };
        EventTarget.prototype.removeEventListener = function (type, fn, opts) {
          const i = live.findIndex(
            (e) => e.target === this && e.type === type && e.fn === fn && e.capture === cap(opts),
          );
          if (i !== -1) live.splice(i, 1);
          remove.call(this, type, fn, opts);
        };
        (globalThis as unknown as { __twLive: () => string[] }).__twLive = () =>
          live.map((e) => `${e.target === window ? 'window' : 'document'}:${e.type}`);
      },
    });
  });
}

async function liveListeners(worker: Worker): Promise<string[]> {
  return worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs[tabs.length - 1];
    if (tab?.id === undefined) throw new Error('no tab');
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (globalThis as unknown as { __twLive: () => string[] }).__twLive(),
    });
    return (res?.result as string[] | undefined) ?? [];
  });
}

async function pageIsClean(page: Page): Promise<void> {
  await expect(page.locator('tripwire-root')).toHaveCount(0);
  await expect(page.locator('#tripwire-marker-host')).toHaveCount(0);
  await expect(page.locator('#tripwire-highlight-style')).toHaveCount(0);
  await expect(page.locator('[data-tripwire], [data-tripwire-hot]')).toHaveCount(0);
  await expect(page.locator('html[data-tripwire-stage]')).toHaveCount(0);
}

/** Every point within ±21 px of the control's centre lands on it: a 42 px+ target
 *  measured with the hit test itself, so a ::after extension counts (Fitts, rule 8). */
async function hitBox(page: Page, host: string | null, selector: string): Promise<number> {
  return page.evaluate(
    ([hostSel, sel]) => {
      const root: Document | ShadowRoot = hostSel
        ? (document.querySelector(hostSel)?.shadowRoot ?? document)
        : document;
      const el = root.querySelector(sel);
      if (!el) throw new Error(`missing ${sel}`);
      el.scrollIntoView({ block: 'center' }); // [Ember, 1 Dec 2026] the settings page now scrolls
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let half = 0;
      for (let d = 1; d <= 30; d++) {
        const pts = [
          [cx - d, cy],
          [cx + d, cy],
          [cx, cy - d],
          [cx, cy + d],
        ] as const;
        const ok = pts.every(([x, y]) => {
          const hit = root.elementFromPoint(x, y);
          return hit === el || (hit !== null && el.contains(hit));
        });
        if (!ok) break;
        half = d;
      }
      return half * 2;
    },
    [host, selector] as const,
  );
}

test.describe('scan results on the Demo Shop', () => {
  test('product page: three tricks, numbered alike on page and panel', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    const started = Date.now();
    await clickToolbar(worker);
    const p = panel(page);
    await expect(p.dialog).toBeVisible();
    expect(Date.now() - started).toBeLessThan(1500); // includes the injection round-trip
    await waitForFinal(page);

    await expect(p.rows).toHaveCount(3);
    // [Ember, 8 Dec 2026] The average of five areas is 95 (Pressure 73, the other four
    // 100); any trick shown holds it at 79 (Sir's word).
    await expect(p.numeral).toHaveText('79');
    await expect(p.band).toHaveText('Some concerns');
    await expect(p.live).toHaveText('Scan complete: 3 findings, trust score 79.');
    // [Ember, 30 Nov 2026] First visit: the reset is not yet measured, so Medium; the reload test proves it.
    await expect(p.rows.first()).toHaveAttribute(
      'aria-label',
      /^Finding 1 of 3: Countdown pressure, judged by IBM Granite, medium confidence\./,
    );
    await expect(page.locator('[data-tripwire]')).toHaveCount(3);
    const numbers = await page
      .locator('[data-tripwire]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-tripwire')));
    expect(numbers.sort()).toEqual(['1', '2', '3']);
    expect(await badgeText(worker)).toBe('3');
    // The suite's proxy gives fixed answers in Granite's place, and the panel says so.
    await expect(p.credit).toHaveText('Granite is not running');
    // [Ember, 6 Dec 2026] The brief answers above the findings; then where the 27 lost
    // points went.
    // [Ember, 6 Dec 2026] A shop's page that states its delivery terms answers on Delivery too.
    await expect(p.brief.locator('.b-label')).toHaveText([
      'Site',
      'Trackers',
      'Pressure',
      'Price',
      'Delivery',
    ]);
    await expect(p.briefRow('pressure').locator('.b-line')).toHaveText(
      '3 possible tricks, none proven',
    );
    // One bar for each area, and the dial is their average.
    await expect(p.partsChart.locator('.ch-label')).toHaveText([
      'Site',
      'Trackers',
      'Pressure',
      'Price',
      'Delivery',
    ]);
    await expect(p.partsChart.locator('.ch-value')).toHaveText(['100', '100', '73', '100', '100']);
    await expect(p.partsChart.locator('.ch-note')).toHaveText(
      'The score is the average of these 5 areas. A trick or a warning holds it at 79 or below (−16).',
    );
    await expect(p.root.locator('.ring .marks line')).toHaveCount(5);
  });

  test('clean page: calm check, score 100, no badge', async ({ page, worker }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.numeral).toHaveText('100');
    await expect(p.band).toHaveText('All clear');
    await expect(p.calm).toContainText('Nothing to flag on this page.');
    await expect(p.rows).toHaveCount(0);
    await expect(p.trackers).toHaveCount(0);
    await expect(p.trackersHeader).toBeHidden();
    await expect(page.locator('[data-tripwire]')).toHaveCount(0);
    expect(await badgeText(worker)).toBe('');
  });

  // [Ember, 30 Nov 2026] The timer proof end to end: read, reload, read again.
  test('product page after a reload: the countdown reset is proven and rated High', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await page.waitForTimeout(2500); // let the countdown tick down
    await page.reload();
    await clickToolbar(worker);
    await waitForFinal(page);
    const row = panel(page).rows.filter({ hasText: 'Countdown pressure' });
    await expect(row).toHaveAttribute(
      'aria-label',
      /Countdown pressure, measured on the page, high confidence\./,
    );
  });

  // [Ember, 30 Nov 2026] From the field test on a real marketplace (seven bogus rows).
  test('marketplace: hidden dialogs are ignored and copies of one trick make one row', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/market.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rows).toHaveCount(1);
    await expect(p.rows.first()).toContainText('Guilt-trip wording');
    await expect(page.locator('[data-tripwire]')).toHaveCount(1);
  });

  // [Ember, 30 Nov 2026] Price tricks from real shops: four catches proven by
  // arithmetic, and every offer's real cost in the deal maths section.
  test('offers page: price catches proven, deals worked out, score untouched by deals', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/deals.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rows).toHaveCount(4);
    // Granite judged them: a price catch must not knock the scan offline.
    // The suite's proxy gives fixed answers in Granite's place, and the panel says so.
    await expect(p.credit).toHaveText('Granite is not running');
    for (const row of await p.rows.all()) await expect(row).toContainText('Price catch');
    await expect(p.rows.first()).toHaveAttribute(
      'title',
      /^\$12\.00 is the price of Deodorant 75 ml; Eau de Parfum 50 ml costs \$64\.00\n/,
    );
    await expect(p.rows.first()).toHaveAttribute(
      'aria-label',
      /Price catch, measured on the page, high confidence\./,
    );
    await expect(p.dealsHeader).toHaveText('Deal maths');
    await expect(p.deals).toHaveCount(8);
    await expect(p.deals.first()).toContainText('Take 3, pay $48.00: $16.00 each, 33% off.');
    await expect(p.deals.filter({ hasText: 'Free for 30 days' })).toContainText(
      'charged unless you cancel',
    );
    await expect(page.locator('[data-tripwire]')).toHaveCount(4);
    // Two catches of one kind take 24 off Price; a catch Tripwire is sure of holds the
    // average at 79. Deals take nothing off.
    await expect(p.numeral).toHaveText('79');
  });

  test('settings: a check switched off is not run', async ({ page, worker }) => {
    await worker.evaluate(() => chrome.storage.local.set({ checksOff: ['deals', 'price_bait'] }));
    await page.goto(`${SHOP}/deals.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.deals).toHaveCount(0);
    await expect(p.dealsHeader).toBeHidden();
    await expect(p.rows).toHaveCount(0);
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
  });

  // [Ember, 1 Dec 2026] Who is watching: listed.
  test('tracked page: trackers listed, the cookie banner noted, a note in the score', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rows).toHaveCount(0);
    // [Ember, 8 Dec 2026] Trackers found make that area a note (75): the average of
    // Site 100, Trackers 75 and Pressure 100 is 92.
    await expect(p.numeral).toHaveText('92');
    // [Ember, 6 Dec 2026] The detail waits under More.
    await openMore(page, 'trackers');
    await expect(p.trackersHeader).toHaveText('Trackers');
    await expect(p.trackers).toHaveCount(4);
    expect(await p.trackers.locator('.title').allInnerTexts()).toEqual([
      'Hotjar',
      'Meta',
      'Google Analytics',
      'Google Tag Manager',
    ]);
    await expect(p.trackers.first()).toContainText('Session recording');
    await expect(p.trackersFoot).toHaveText('These loaded before you answered the cookie banner.');
    expect(await badgeText(worker)).toBe('');
  });

  test('tracked page: no note once the banner is gone, no list when switched off', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await page.waitForLoadState('load');
    await page.evaluate(() => document.querySelector('.cookie')?.remove());
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.trackers).toHaveCount(4);
    await expect(p.trackersFoot).toBeHidden();
    await page.keyboard.press('Escape');
    await worker.evaluate(() => chrome.storage.local.set({ checksOff: ['trackers'] }));
    await page.reload();
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(p.trackers).toHaveCount(0);
    await expect(p.trackersHeader).toBeHidden();
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
  });

  // [Ember, 1 Dec 2026] "Reject means reject?": the shopper's own click on Reject.
  test('tracked page: after Reject, the trackers that loaded anyway are listed', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rejectHeader).toBeHidden();
    await page.getByRole('button', { name: 'Reject all' }).click();
    await expect(p.rejectHeader).toHaveText('After you pressed Reject');
    await expect(p.rejectRows.filter({ hasText: 'Watching what loads' })).toHaveCount(1);
    // The watch lasts eight seconds, then settles.
    await expect(p.rejectRows.filter({ hasText: 'Watching what loads' })).toHaveCount(0, {
      timeout: 12_000,
    });
    expect(await p.rejectRows.locator('.title').allInnerTexts()).toEqual(['TikTok', 'Meta']);
    await expect(p.rejectRows.first()).toContainText(
      /Advertising: contacted \d+\.\d s after you pressed Reject\./,
    );
    await expect(p.rejectFoot).toContainText(
      '1 Google Consent Mode ping that said you refused was not counted.',
    );
    await expect(p.live).toHaveText('After you pressed Reject, 2 trackers loaded.');
    // [Ember, 1 Dec 2026] A column per service, coloured by type, on a labelled axis.
    await expect(p.rejChart.locator('.ch-c')).toHaveCount(2);
    await expect(p.rejChart.locator('.ch-legend li')).toHaveText(['Advertising']);
    await expect(p.rejChart.locator('.ch-cb.ch-s1')).toHaveCount(2);
    await expect(p.rejChart.locator('.ch-gl i').last()).toHaveText(/\d s$/);
    // Trackers that kept loading after Reject make the area a warning (40): the average
    // is 80, held at 79.
    await expect(p.numeral).toHaveText('79');
  });

  test('tracked page: Accept ends the watch, nothing is listed', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    await page.getByRole('button', { name: 'Accept all' }).click();
    await page.waitForTimeout(600);
    await expect(panel(page).rejectHeader).toBeHidden();
  });

  // [Ember, 1 Dec 2026] The review check: measured facts; each row finds its reviews.
  test('reviews page: the facts are listed and a row visits each review it is about', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rows).toHaveCount(0);
    // [Ember, 8 Dec 2026] A rating that does not add up is a warning in Reviews: 79.
    await expect(p.numeral).toHaveText('79');
    // [Ember, 6 Dec 2026] The detail waits under More.
    await openMore(page, 'reviews');
    await expect(p.reviewsHeader).toHaveText('Reviews');
    expect(await p.reviews.locator('.title').allInnerTexts()).toEqual([
      'Says 4.8 stars; its own breakdown averages 3.2',
      'Says 1,284 reviews; the breakdown adds up to 870',
      '2 reviews share word-for-word the same text',
      '5 of 8 reviews shown are dated 3 Nov 2026',
      'Reviews sorted by "Highest rating" by default',
      '1 review says the product was given free',
    ]);
    await expect(p.reviewsFoot).toContainText(
      "Tripwire can't tell whether any single review is genuine",
    );
    await expect(p.revChart.locator('.ch-c')).toHaveCount(5);
    await expect(p.revChart).toContainText('The page states 4.8; these counts average 3.2.');
    const copies = p.reviews.nth(2);
    await expect(copies.locator('.conf')).toHaveText('View 2');
    await copies.click();
    await expect(copies.locator('.conf')).toHaveText('1 of 2');
    await expect(page.locator('.review-body').nth(0)).toBeInViewport();
    await copies.click();
    await expect(copies.locator('.conf')).toHaveText('2 of 2');
    await expect(page.locator('.review-body').nth(1)).toBeInViewport();
    // A row is a 44 pt target too (rule 8).
    expect(await hitBox(page, 'tripwire-root', '.row.review')).toBeGreaterThanOrEqual(42);
  });

  // [Ember, 1 Dec 2026] A block page is not a shop: no score.
  test('blocked page: no score, a plain reason, no badge', async ({ page, worker }) => {
    await page.goto(`${SHOP}/blocked.html`);
    await clickToolbar(worker);
    const p = panel(page);
    await expect(p.band).toHaveText('Not checked');
    await expect(p.summary).toHaveText('No score for this page');
    await expect(p.calmText).toContainText('block or error page');
    await expect(p.numeral).toHaveText('');
    await expect(p.reportButton).toBeHidden();
    expect(await badgeText(worker)).toBe('');
  });

  // [Ember, 1 Dec 2026] The evidence pack: written from the facts, saved by the shopper.
  test('report: a draft from the facts, with the page and a disclaimer, saved as a file', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.reportButton).toBeVisible();
    await p.reportButton.click();
    await expect(p.sheet).toBeVisible();
    await expect(p.reportDoc.locator('.rp-title')).toHaveText('localhost', { timeout: 15_000 });
    await expect(p.reportDoc.locator('.rp-url')).toHaveText('http://localhost:4173/product.html');
    await expect(p.reportDoc.locator('h2')).toHaveText([
      'Summary',
      'How the score is made',
      'Findings',
    ]);
    await expect(p.reportDoc.locator('.rp-tag')).toHaveCount(3);
    await expect(p.reportDoc.locator('blockquote').first()).not.toContainText('⏰');
    await expect(p.reportDoc).toContainText('not a finding that any law was broken');
    await expect(p.numeral).toBeHidden();
    const download = page.waitForEvent('download');
    await p.root.locator('.save').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^tripwire-report-localhost-\d{4}-\d{2}-\d{2}\.html$/);
    await expect(p.sheetStatus.locator('.ok-mark')).toBeVisible(); // the success tick
    const saved = readFileSync((await file.path()) ?? '', 'utf8');
    expect(saved).toContain('How the score is made');
    expect(saved).toContain("default-src 'none'");
    await expect(p.sheetStatus).toContainText('Saved as');
    await p.root.locator('.back').click();
    await expect(p.sheet).toBeHidden();
    await expect(p.rows).toHaveCount(3);
  });

  test('checkout after the product page: drip pricing proven, shown in the tooltip', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await page.goto(`${SHOP}/checkout.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rows).toHaveCount(2);
    await expect(p.rows.first()).toContainText('Hidden fee');
    await expect(p.rows.first()).toHaveAttribute(
      'title',
      /^Advertised \$49\.00, now \$[\d.]+ at checkout\nConfidence \d+%$/,
    );
  });

  test('offline: proven tricks still show, marked as an offline check', async ({
    page,
    worker,
  }) => {
    await worker.evaluate(() =>
      chrome.storage.local.set({ proxyUrl: 'http://localhost:3999/classify' }),
    );
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.credit).toHaveText('Granite is not running');
    await expect(p.credit).toHaveAttribute(
      'title',
      /^Checked on this device\. Granite is not running/,
    );
    // The verdict is the one written here, from the brief.
    await expect(p.verdictLine).not.toBeEmpty();
    await expect(p.rows).toHaveCount(2);
    await expect(p.rows.first()).toContainText('Pre-ticked box');
    await worker.evaluate(() => chrome.storage.local.remove('proxyUrl'));
  });
});

test.describe('interaction', () => {
  test('Esc closes and restores the page exactly, with no listeners left', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await installProbe(worker);
    await clickToolbar(worker);
    await waitForFinal(page);
    // While open, Tripwire listens for Esc on document, scroll and resize on window.
    const open = await liveListeners(worker);
    expect(open).toEqual(
      expect.arrayContaining(['document:keydown', 'window:scroll', 'window:resize']),
    );

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await pageIsClean(page);
    expect(await liveListeners(worker)).toEqual([]);
  });

  test('the toolbar button toggles; reopening replays the cached result', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await clickToolbar(worker);
    await page.waitForTimeout(300);
    await pageIsClean(page);
    await clickToolbar(worker);
    await expect(panel(page).live).toHaveText(/^Scan complete: 4 findings/, { timeout: 2000 });
  });

  test('keyboard: focus moves into the panel, arrows walk the rows', async ({ page, worker }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.dialog).toBeFocused();
    // [Ember, 6 Dec 2026] The brief comes first in the walk, then the findings.
    await page.keyboard.press('ArrowDown');
    await expect(p.brief.nth(0)).toBeFocused();
    for (let i = 0; i < (await p.brief.count()); i++) await page.keyboard.press('ArrowDown');
    await expect(p.rows.nth(0)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(p.rows.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(p.rows.nth(0)).toBeFocused();
    // Focusing a row lifts its highlight on the page.
    await expect(page.locator('[data-tripwire-hot]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await pageIsClean(page);
  });

  test('clicking a row brings its element into view', async ({ page, worker }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await page.goto(`${SHOP}/account.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const target = page.locator('[data-tripwire="1"]');
    await panel(page).rows.first().click();
    await page.waitForTimeout(900);
    await expect(target).toBeInViewport();
  });

  test('reduced motion: everything appears at once', async ({ page, worker }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    const p = panel(page);
    await expect(p.live).toHaveText(/^Scan complete/, { timeout: 30_000 });
    // No count-up: the final number is already there, and no row waits to enter.
    await expect(p.numeral).toHaveText('79');
    await expect(page.locator('tripwire-root .row.enter')).toHaveCount(0);
  });
});

// [Ember, 30 Nov 2026] Sir's ten motion rules, the measurable ones proven here.
test.describe('motion rules', () => {
  test('rule 10: the panel answers the click in under 400 ms', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await page.evaluate(() => {
      (window as unknown as { __seen: number }).__seen = 0;
      new MutationObserver(() => {
        const w = window as unknown as { __seen: number };
        if (!w.__seen && document.querySelector('tripwire-root')) w.__seen = Date.now();
      }).observe(document.documentElement, { childList: true });
    });
    const t0 = await worker.evaluate(() => Date.now());
    await clickToolbar(worker);
    await expect(panel(page).dialog).toBeVisible();
    const seen = await page.evaluate(() => (window as unknown as { __seen: number }).__seen);
    expect(seen - t0).toBeLessThan(400);
  });

  test('rule 8: every control in the panel is a 44 pt target', async ({ page, worker }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    for (const sel of ['.close', '.shrink', '.rescan', '.report', '.row']) {
      expect(await hitBox(page, 'tripwire-root', sel), sel).toBeGreaterThanOrEqual(42);
    }
  });

  test('rule 1: Rescan turns while it checks, then shows a tick, then rests', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const rescan = panel(page).root.locator('.footer .rescan');
    await rescan.click();
    await expect(rescan).toHaveClass(/\bdone\b/, { timeout: 15_000 });
    await expect(rescan.locator('.g-check')).toHaveCSS('opacity', '1');
    await expect(rescan).not.toHaveClass(/\b(done|busy)\b/, { timeout: 4000 });
  });

  test('rule 8: the settings controls are 44 pt targets', async ({ page, worker }) => {
    const id = new URL(worker.url()).host;
    await page.goto(`chrome-extension://${id}/options.html`);
    for (const sel of [
      '#save',
      '#sensitivity [data-value="strict"]',
      '#sensitivity [data-value="all"]',
      '#pause-form .tinted',
    ]) {
      expect(await hitBox(page, null, sel), sel).toBeGreaterThanOrEqual(42);
    }
  });

  test('rules 2 and 5: skeletons hand over to rows and leave nothing behind', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    const root = page.locator('tripwire-root');
    await expect(root.locator('.group .ph')).toHaveCount(3);
    // A row is revealed by its mask while its skeleton blurs away.
    await expect(root.locator('.row.live, .ph.leave').first()).toBeAttached({ timeout: 30_000 });
    await waitForFinal(page);
    await expect(root.locator('.ph')).toHaveCount(0);
    await expect(root.locator('.group .leave, .group .live, .group .enter')).toHaveCount(0);
    await expect(panel(page).rows).toHaveCount(3);
  });

  test('rule 6: a row in focus stages the page and its siblings', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await p.rows.nth(1).hover();
    await expect(page.locator('html[data-tripwire-stage]')).toHaveCount(1);
    await expect(p.rows.nth(0)).toHaveCSS('opacity', '0.55');
    await expect(p.rows.nth(1)).toHaveCSS('opacity', '1');
    await page.mouse.move(10, 700);
    await expect(page.locator('html[data-tripwire-stage]')).toHaveCount(0);
    await expect(p.rows.nth(0)).toHaveCSS('opacity', '1');
  });

  test('rule 4: the list rubber-bands at its end and the page stays put', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const group = page.locator('tripwire-root .scroll > .group');
    const box = await group.boundingBox();
    if (!box) throw new Error('no group');
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(box.x + box.width / 2, box.y + 20);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -60);
    const pulled = await group.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42);
    expect(pulled).toBeGreaterThan(4);
    expect(pulled).toBeLessThanOrEqual(56);
    await expect
      .poll(() =>
        group.evaluate((el) => Math.abs(new DOMMatrix(getComputedStyle(el).transform).m42)),
      )
      .toBeLessThan(0.5);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  // [Ember, 6 Dec 2026] Step 11: the same rules in the More view and on the new controls.
  test('rule 4: a pane under More rubber-bands at its end and the page stays put', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await openMore(page);
    const first = page.locator('tripwire-root .more-body:not([hidden]) > :not([hidden])').first();
    const box = await page.locator('tripwire-root .more-body:not([hidden])').boundingBox();
    if (!box) throw new Error('no pane');
    const before = await page.evaluate(() => window.scrollY);
    const shift = (): Promise<number> =>
      first.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42);
    await page.mouse.move(box.x + box.width / 2, box.y + 30);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -60);
    const pulled = await shift();
    expect(pulled).toBeGreaterThan(4);
    expect(pulled).toBeLessThanOrEqual(56);
    await expect.poll(async () => Math.abs(await shift())).toBeLessThan(0.5);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('rule 8: the brief rows and the section headings are 44 pt targets', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    expect(await hitBox(page, 'tripwire-root', '.brief-row')).toBeGreaterThanOrEqual(42);
    expect(await hitBox(page, 'tripwire-root', '.more-btn')).toBeGreaterThanOrEqual(42);
    await openMore(page);
    expect(
      await hitBox(page, 'tripwire-root', '.sec:not([hidden]) > summary'),
    ).toBeGreaterThanOrEqual(42);
  });

  test('rule 10: within 400 ms of the click the brief is there, as rows or their places', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    const t0 = Date.now();
    await clickToolbar(worker);
    await expect(page.locator('tripwire-root .brief > *').first()).toBeAttached({ timeout: 400 });
    expect(Date.now() - t0).toBeLessThan(400);
  });

  test('no layout shift: a longer verdict arriving moves nothing below it', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.verdictLine).toHaveText('Nothing here looks wrong.');
    const top = (): Promise<number> =>
      p.root
        .locator('.brief-row')
        .first()
        .evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    // What Granite's sentence does when it replaces the one written here: two lines for one.
    await p.verdictLine.evaluate((el) => {
      el.textContent = 'Two of six buyers say it never arrived. Take your time before buying here.';
    });
    const lines = await p.verdictLine.evaluate(
      (el) => el.scrollHeight / parseFloat(getComputedStyle(el).lineHeight),
    );
    expect(lines).toBeGreaterThan(2);
    expect(await top()).toBe(before);
  });

  test('rule 7: reopening a result already seen appears at once', async ({ page, worker }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await clickToolbar(worker);
    await page.waitForTimeout(300);
    await clickToolbar(worker);
    const root = page.locator('tripwire-root');
    await expect(panel(page).rows).toHaveCount(4, { timeout: 1000 });
    await expect(root.locator('.ph, .row.enter, .row.live')).toHaveCount(0);
    const final = await panel(page).numeral.textContent();
    await page.waitForTimeout(400);
    expect(await panel(page).numeral.textContent()).toBe(final); // no count-up replayed
  });
});

// [Ember, 6 Dec 2026] The buyer's brief: the first view answers, and never contradicts itself.
test.describe('brief', () => {
  const state = (page: Page, key: string) => panel(page).briefRow(key);

  test('reviews page: a Reviews warning lowers the dial, with no trick on the page', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.numeral).toHaveText('79');
    await expect(p.band).toHaveText('Some concerns');
    await expect(p.summary).toHaveText('Other things to know below');
    await expect(state(page, 'reviews')).toHaveAttribute('data-state', 'warning');
    await expect(state(page, 'reviews').locator('.b-line')).toHaveText(/^Says 4\.8/);
    await expect(state(page, 'reviews')).toHaveAttribute(
      'aria-label',
      /^Reviews, warning: Says 4\.8/,
    );
    await expect(state(page, 'pressure')).toHaveAttribute('data-state', 'clear');
    // No green tick and no "nothing to flag" under a row that warns.
    await expect(p.calm).toHaveClass(/held/);
    await expect(p.calm).not.toContainText('Nothing to flag');
  });

  test('checkout: Price warns, and Pressure does not claim there were no tricks', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/checkout.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(state(page, 'price')).toHaveAttribute('data-state', 'warning');
    await expect(p.band).toHaveText('Some concerns');
    await expect(state(page, 'pressure').locator('.b-line')).toHaveText(
      'No tricks apart from the price',
    );
  });

  test('clean page: every row clear, and nothing reads as a lone 0', async ({ page, worker }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    // [Ember, 6 Dec 2026] A shop's page that states its delivery terms answers on Delivery too.
    await expect(p.brief.locator('.b-label')).toHaveText([
      'Site',
      'Trackers',
      'Pressure',
      'Price',
      'Delivery',
    ]);
    for (const row of await p.brief.all()) await expect(row).toHaveAttribute('data-state', 'clear');
    await expect(p.summary).toHaveText('Nothing looked suspicious');
    await expect(p.calm).toContainText('Nothing to flag on this page.');
    const zeros = await p.dialog.evaluate(
      (el) =>
        Array.from(el.querySelectorAll('*')).filter(
          (e) => e.children.length === 0 && e.textContent.trim() === '0',
        ).length,
    );
    expect(zeros).toBe(0);
    await expect(p.root.locator('.stats')).toHaveCount(0);
  });

  test('a page that is not a shop answers on Site, Trackers and Pressure only', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.brief.locator('.b-label')).toHaveText(['Site', 'Trackers', 'Pressure']);
    await expect(state(page, 'trackers')).toHaveAttribute('data-state', 'note');
    await expect(state(page, 'trackers').locator('.b-line')).toHaveText(
      /^\d+ trackers, 1 can record your screen$/,
    );
  });

  test('a site warning holds the dial below the top band, whatever else is clear', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/market.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rows).toHaveCount(1);
    await expect(p.band).toHaveText('Some concerns');
    await expect(p.numeral).toHaveText('79');
    await expect(state(page, 'pressure')).toHaveAttribute('data-state', 'note');
  });

  test('skeletons while the page is read, then rows; a row opens More', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    const p = panel(page);
    await expect(p.root.locator('.brief .b-ph')).toHaveCount(3);
    await waitForFinal(page);
    await expect(p.root.locator('.brief .b-ph')).toHaveCount(0);
    expect(await hitBox(page, 'tripwire-root', '.brief-row')).toBeGreaterThanOrEqual(42);
    await state(page, 'site').click();
    await expect(p.dialog).toHaveAttribute('data-view', 'more');
    await page.keyboard.press('Escape');
    await expect(p.dialog).toHaveAttribute('data-view', 'main');
    await expect(state(page, 'site')).toBeFocused();
  });

  test('a proven row states its measurement in sight; Pressure quotes it', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    const ticked = p.rows.filter({ hasText: 'Pre-ticked box' }).first();
    await expect(ticked.locator('.note')).toHaveText(
      'Adds $6.99 to your order. Ticked before you touched it',
    );
    await expect(ticked.locator('.note')).toBeVisible();
    // [Ember, 8 Dec 2026] The switch in the corner of the summary, already on: found,
    // measured, and the Price row no longer says the price is what it says.
    const corner = p.root.locator('.row', { hasText: 'Switched on for you' });
    await expect(corner.locator('.note')).toHaveText(
      'Adds $2.98 to your order, in 10px print. Already switched on',
    );
    await expect(state(page, 'price')).toHaveAttribute('data-state', 'warning');
    await expect(state(page, 'price').locator('.b-line')).toHaveText(
      'Adds $6.99 to your order. Ticked before you touched it',
    );
    await expect(state(page, 'pressure')).toHaveAttribute('data-state', 'warning');
    await expect(state(page, 'pressure').locator('.b-line')).toHaveText(
      '4 tricks, 2 proven: Adds $6.99 to your order. Ticked before you touched it',
    );
    // A row with no proof shows no empty line.
    await expect(p.rows.filter({ hasText: 'Guilt-trip wording' }).locator('.note')).toBeHidden();
  });

  // [Ember, 8 Dec 2026] Sir's order: one click and Tripwire stays with the tab, page
  // after page, until the cross is pressed or the tab is closed.
  test('one click follows the tab: cart and checkout open by themselves; the cross ends it', async ({
    page,
    worker,
  }) => {
    const click = (): Promise<void> =>
      worker.evaluate(async () => {
        const tabs = await chrome.tabs.query({});
        const tab = tabs[tabs.length - 1];
        (chrome.action.onClicked as unknown as { dispatch: (t: unknown) => void }).dispatch(tab);
      });
    const following = (): Promise<number> =>
      worker.evaluate(async () => {
        const s = await chrome.storage.session.get('followTabs');
        return Array.isArray(s.followTabs) ? s.followTabs.length : 0;
      });
    await page.goto(`${SHOP}/product.html`);
    await click();
    await waitForFinal(page);
    expect(await following()).toBe(1);
    // [Ember, 8 Dec 2026] Nothing about the site is on disk; this visit's readings are
    // in the browser's memory, for the next page to be compared with.
    const kept = (store: 'local' | 'session'): Promise<string[]> =>
      worker.evaluate(
        async (s) =>
          Object.keys(await chrome.storage[s].get(null)).filter(
            (k) => k.startsWith('tripwire_') || k === 'beamHosts',
          ),
        store,
      );
    expect(await kept('local')).toEqual([]);
    expect((await kept('session')).some((k) => k.startsWith('tripwire_timers_'))).toBe(true);
    // No second click: the next pages open Tripwire themselves, as its capsule.
    await page.goto(`${SHOP}/cart.html`);
    await waitForFinal(page);
    await expect(panel(page).dialog).toHaveClass(/mini/);
    await expect(panel(page).live).toHaveText(/^Scan complete: 4 findings/);
    await page.goto(`${SHOP}/checkout.html`);
    await waitForFinal(page);
    await expect(state(page, 'price').locator('.b-line')).toHaveText(
      'Advertised $49.00, now $68.36 at checkout',
    );
    // The cross puts it away for good: the next page is left alone.
    await panel(page).root.locator('.pill').click();
    await panel(page).close.click();
    await expect.poll(following).toBe(0);
    // Job done: the readings go with it, and still nothing is on disk.
    await expect.poll(() => kept('session')).toEqual([]);
    expect(await kept('local')).toEqual([]);
    await page.goto(`${SHOP}/cart.html`);
    await page.waitForTimeout(1500);
    await expect(page.locator('tripwire-root')).toHaveCount(0);
    // Followed again, then the tab is closed: nothing is left behind.
    await click();
    await waitForFinal(page);
    expect(await following()).toBe(1);
    const other = await page.context().newPage();
    await page.close();
    await expect.poll(following).toBe(0);
    await other.close();
  });

  // [Ember, 10 Dec 2026] Audit: a shop that changes page without loading a new one. The
  // followed tab's open panel checks the new address instead of keeping the last result.
  test('a followed tab checks a page the shop changed to without loading', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs[tabs.length - 1];
      (chrome.action.onClicked as unknown as { dispatch: (t: unknown) => void }).dispatch(tab);
    });
    await waitForFinal(page);
    await panel(page).root.locator('.pill').click();
    await expect(panel(page).dialog).not.toHaveClass(/mini/);
    const before = await panel(page).live.textContent();
    // The page becomes the cart in place, as a single-page shop does it. Chrome itself
    // reports the new address to the follower: nothing is faked here.
    await page.evaluate(async () => {
      const html = await (await fetch('/cart.html')).text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      document.title = doc.title;
      for (const el of Array.from(document.body.children))
        if (el.tagName !== 'TRIPWIRE-ROOT') el.remove();
      document.body.prepend(...Array.from(doc.body.children));
      history.pushState(null, '', '/cart.html');
    });
    await expect(panel(page).live).not.toHaveText(before ?? '', { timeout: 15_000 });
    await waitForFinal(page);
    await expect(panel(page).live).toHaveText(/^Scan complete: \d+ findings?/);
  });

  // [Ember, 8 Dec 2026] Sir's order: with nobody there, Tripwire asks once and then ends
  // its own work. Set to one minute here: it asks at 30 seconds and closes at 60.
  test('away: it asks "Still there?", Stay keeps it, and then it closes itself and clears up', async ({
    page,
    worker,
  }) => {
    test.setTimeout(240_000);
    await worker.evaluate(() => chrome.storage.local.set({ stayMinutes: '1' }));
    await page.goto(`${SHOP}/product.html`);
    await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs[tabs.length - 1];
      (chrome.action.onClicked as unknown as { dispatch: (t: unknown) => void }).dispatch(tab);
    });
    await waitForFinal(page);
    const root = page.locator('tripwire-root');
    const stay = root.locator('.stay');
    await expect(stay).not.toHaveClass(/\bon\b/);
    await expect(root.locator('.stay-btn')).toBeHidden();
    // Nobody moves: the question comes with 30 seconds left, and counts down. Tripwire
    // was its capsule; it opens so the question can be seen and answered.
    await expect(root.locator('.panel')).toHaveClass(/mini/);
    await expect(stay).toHaveClass(/\bon\b/, { timeout: 45_000 });
    await expect(root.locator('.panel')).not.toHaveClass(/mini/);
    await expect(root.locator('.stay-text')).toHaveText(/^Still there\? Closing in \d+ s$/);
    await expect(root.locator('.stay-sr')).toHaveText(
      /^Still there\? Tripwire closes in \d+ seconds\. Press Stay to keep it open\.$/,
    );
    const first = Number(await root.locator('.stay-n').textContent());
    await expect
      .poll(async () => Number(await root.locator('.stay-n').textContent()))
      .toBeLessThan(first);
    await page.waitForTimeout(400); // the strip has opened
    expect(await hitBox(page, 'tripwire-root', '.stay-btn')).toBeGreaterThanOrEqual(42);
    await page.screenshot({ path: `test-results/stay-${test.info().project.name}.png` });
    // Stay: the question goes at once and the panel is still there.
    const pressed = Date.now();
    await root.locator('.stay-btn').click();
    await expect(stay).not.toHaveClass(/\bon\b/);
    expect(Date.now() - pressed).toBeLessThan(1500);
    await expect(root.locator('.panel')).toBeVisible();
    // [Ember, 10 Dec 2026] Audit: a key pressed inside the panel is someone there too.
    await expect(stay).toHaveClass(/\bon\b/, { timeout: 45_000 });
    await root.locator('.stay-btn').focus();
    await page.keyboard.press('Shift');
    await expect(stay).not.toHaveClass(/\bon\b/);
    await expect(root.locator('.panel')).toBeVisible();
    // Nobody moves again: asked, then closed, then nothing left behind.
    await expect(stay).toHaveClass(/\bon\b/, { timeout: 45_000 });
    await expect(root).toHaveCount(0, { timeout: 45_000 });
    await expect
      .poll(() =>
        worker.evaluate(async () => {
          const s = await chrome.storage.session.get(null);
          return Object.keys(s).filter(
            (k) =>
              k.startsWith('tripwire_') ||
              k === 'beamHosts' ||
              (k === 'followTabs' && (s[k] as unknown[]).length > 0),
          );
        }),
      )
      .toEqual([]);
    // It does not come back on the next page.
    await page.goto(`${SHOP}/cart.html`);
    await page.waitForTimeout(1500);
    await expect(root).toHaveCount(0);
    // The setting: three choices, five minutes as installed.
    await worker.evaluate(() => chrome.storage.local.remove('stayMinutes'));
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
    const seg = page.locator('#stay [role="radio"]');
    await expect(seg).toHaveText(['2 minutes', '5 minutes', '15 minutes']);
    await expect(seg.nth(1)).toHaveAttribute('aria-checked', 'true');
    await seg.nth(2).click();
    expect(await worker.evaluate(() => chrome.storage.local.get('stayMinutes'))).toEqual({
      stayMinutes: '15',
    });
    expect(await hitBox(page, null, '#stay [data-value="2"]')).toBeGreaterThanOrEqual(42);
  });

  // [Ember, 8 Dec 2026] Sir's order: points to check before paying, on every page of the
  // site; none where there is nothing to check.
  test('before you buy: the cart and the checkout list what to check; a page with nothing to check does not', async ({
    page,
    worker,
  }) => {
    const todo = page.locator('tripwire-root .todo:not(.find)');
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(todo).toBeHidden();
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(todo.locator('h3')).toHaveText('Before you buy');
    await expect(todo.locator('li')).toHaveText([
      'Hold your card details for now: no returns, shipping, privacy, terms or contact page',
      'Take off the extra you did not choose: it adds $6.99',
      'Take off the extra you did not choose: it adds $2.98',
      'Not stated on this page: a delivery date, the shipping cost. Find it before you pay',
    ]);
    await page.goto(`${SHOP}/checkout.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(todo.locator('li').nth(2)).toHaveText(
      'Read this before you pay: "⚠ Service fee $4.95"',
    );
    await expect(
      todo.locator('li').filter({ hasText: 'Check the total before you pay' }),
    ).toHaveText('Check the total before you pay: advertised $49.00, now $68.36 at checkout');
    await expect(todo.locator('li').filter({ hasText: 'This sale is final' })).toHaveCount(1);
  });

  // [Ember, 8 Dec 2026] Sir's order: "user should only tap it and see". A point is a
  // button; the press goes to the place on the page, or to the section that explains it.
  const lit = (page: Page, selector: string): Promise<boolean> =>
    page.evaluate(
      (sel) => (document.querySelector(sel)?.getAnimations().length ?? 0) > 0,
      selector,
    );

  test('a press on a point goes there: the low ratings, the place on the page, or its section', async ({
    page,
    worker,
  }) => {
    const todo = page.locator('tripwire-root .todo:not(.find)');
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const low = todo.locator('.todo-btn', { hasText: 'Read the low reviews first' });
    await expect(low).toHaveText(
      'Read the low reviews first: says 4.8 stars; its own breakdown averages 3.2',
    );
    expect(await hitBox(page, 'tripwire-root', '.todo-btn')).toBeGreaterThanOrEqual(42);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    // One press: the one-star row; the next: the two-star row.
    await low.click();
    const row = (label: string) =>
      page.locator('li', { has: page.locator(`span:text-is("${label}")`) });
    await expect(row('1 star')).toBeInViewport();
    await expect
      .poll(() => row('1 star').evaluate((el) => el.getAnimations().length > 0))
      .toBe(true);
    await low.click();
    await expect
      .poll(() => row('2 stars').evaluate((el) => el.getAnimations().length > 0))
      .toBe(true);
    // A point with no place on the page opens the section that explains it.
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await page.locator('tripwire-root .scroll').evaluate((el) => (el.scrollTop = 150));
    await page.screenshot({ path: 'test-results/points.png' });
    await todo.locator('.todo-btn', { hasText: 'Hold your card details' }).click();
    const root = page.locator('tripwire-root');
    await expect(root.locator('.panel')).toHaveAttribute('data-view', 'more');
    await expect(root.locator('details[data-sec="site"]')).toHaveAttribute('open', '');
    // A point about an extra goes to the extra itself.
    await root.locator('.more-back').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await todo.locator('.todo-btn', { hasText: 'it adds $2.98' }).click();
    await expect(page.locator('.protect-corner')).toBeInViewport();
  });

  // [Ember, 8 Dec 2026] Sir's order: the cheapest, the dearest, the best and the lowest
  // rated and the shop's own sort control, on a page the shop ordered to suit itself.
  test('a listing: cheapest, dearest, best and lowest rated and the sort control, each one press away', async ({
    page,
    worker,
  }) => {
    await page.setViewportSize({ width: 1280, height: 620 });
    await page.goto(`${SHOP}/jackets.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const find = page.locator('tripwire-root .todo.find');
    await expect(find.locator('h3')).toHaveText('Find it on this page');
    await expect(find.locator('.todo-btn')).toHaveText([
      'Cheapest of the 8 shown: $39.00, Trailhead Packable Vest',
      'Most expensive: $329.00, Summit Down Parka',
      'Best rated: 4.9 stars, Ridgeline Softshell',
      'Lowest rated: 2.3 stars, Harbour Rain Shell',
      'The shop sorts by "Featured": change the order here',
    ]);
    await page.screenshot({ path: 'test-results/find.png' });
    const tile = (name: string) => page.locator('.product-tile', { hasText: name });
    for (const [i, name] of [
      [0, 'Trailhead Packable Vest'],
      [1, 'Summit Down Parka'],
      [2, 'Ridgeline Softshell'],
      [3, 'Harbour Rain Shell'],
    ] as const) {
      await find.locator('.todo-btn').nth(i).click();
      await expect(tile(name)).toBeInViewport();
      await expect
        .poll(() => tile(name).evaluate((el) => el.getAnimations().length > 0), { message: name })
        .toBe(true);
    }
    await find.locator('.todo-btn').nth(4).click();
    await expect(page.locator('#sort')).toBeInViewport();
    await expect.poll(() => lit(page, '#sort')).toBe(true);
    // Not a finding, not a score: the listing is clean.
    await expect(panel(page).live).toHaveText('Scan complete: 0 findings, trust score 100.');
    // No shelf on a product page.
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(find).toBeHidden();
  });

  // [Ember, 8 Dec 2026] Sir's order: the caution signs a buyer does not look for.
  test('a caution the shop prints small is found, and one press leads to it', async ({
    page,
    worker,
    context,
  }) => {
    await context.route(`${SHOP}/lamp.html`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<title>Trail lamp</title><body style="font:16px system-ui;margin:40px"><h1>Trail lamp</h1><p>$38.00</p>
          <p>A bright, light lamp for the hills, with a strap that does not slip.</p><button>Add to basket</button>
          <div style="height:1400px"></div>
          <p id="notice" style="font-size:10px;color:#999"><strong>Please note:</strong> clearance items are sold as-is and carry a 15% restocking fee.</p>
          <footer><a href="/returns">Returns</a> <a href="/shipping">Shipping</a> <a href="/privacy">Privacy</a> <a href="/terms">Terms</a> <a href="/contact">Contact</a></footer></body>`,
      }),
    );
    await page.goto(`${SHOP}/lamp.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(state(page, 'site')).toHaveAttribute('data-state', 'note');
    await expect(state(page, 'site').locator('.b-line')).toHaveText(
      'The shop\'s notice: "Please note: clearance items are sold as-is and carry a 15% restocking fee."',
    );
    await openMore(page, 'site');
    const note = page.locator('tripwire-root .safety .row', { hasText: "The shop's notice" });
    await expect(note.locator('.conf')).toHaveText('Caution');
    await expect(note.locator('.expl')).toContainText('Read it where it stands on the page');
    await page.evaluate(() => window.scrollTo(0, 0));
    await note.click();
    await expect(page.locator('#notice')).toBeInViewport();
  });

  test('three findings show; "Show all" opens the same list in place', async ({ page, worker }) => {
    await page.goto(`${SHOP}/deals.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.rows).toHaveCount(4);
    await expect(p.rows.nth(2)).toBeVisible();
    await expect(p.rows.nth(3)).toBeHidden();
    await expect(p.showAll).toHaveText('Show all 4');
    expect(await hitBox(page, 'tripwire-root', '.all')).toBeGreaterThanOrEqual(42);
    await p.showAll.click();
    await expect(p.rows.nth(3)).toBeVisible();
    await expect(p.showAll).toHaveText('Show fewer');
    await expect(p.showAll).toHaveAttribute('aria-expanded', 'true');
    await p.showAll.click();
    await expect(p.rows.nth(3)).toBeHidden();
    // The choice lasts until the next scan.
    await p.showAll.click();
    await p.root.locator('.footer .rescan').click();
    await waitForFinal(page);
    await expect(p.rows.nth(3)).toBeHidden();
    await expect(p.showAll).toHaveText('Show all 4');
  });
});

// [Ember, 6 Dec 2026] One switch for the panel's three views: main, More and report.
test.describe('more view', () => {
  /** The class of the element holding focus inside the panel. */
  const focused = (page: Page): Promise<string> =>
    page.evaluate(
      () => document.querySelector('tripwire-root')?.shadowRoot?.activeElement?.className ?? '',
    );

  test('More opens over the first view and Back returns focus to the More button', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.dialog).toHaveAttribute('data-view', 'main');
    await expect(p.root.locator('.more-view')).toBeHidden();
    await openMore(page);
    await expect(p.dialog).toHaveAttribute('data-view', 'more');
    await expect(p.numeral).toBeHidden();
    await expect(p.rows.first()).toBeHidden();
    await expect(p.root.locator('.footer')).toBeHidden();
    await expect(p.sheet).toBeHidden();
    expect(await focused(page)).toContain('more-back');
    await expect(p.root.locator('.seg [data-tab="page"]')).toHaveAttribute('aria-selected', 'true');
    await p.root.locator('.more-back').click();
    await expect(p.dialog).toHaveAttribute('data-view', 'main');
    await expect(p.root.locator('.more-view')).toBeHidden();
    await expect(p.rows).toHaveCount(3);
    expect(await focused(page)).toContain('more-btn');
  });

  test('the two tabs switch by click and by arrow key', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const root = panel(page).root;
    await openMore(page);
    const pageTab = root.locator('.seg [data-tab="page"]');
    const settingsTab = root.locator('.seg [data-tab="settings"]');
    await settingsTab.click();
    await expect(settingsTab).toHaveAttribute('aria-selected', 'true');
    await expect(pageTab).toHaveAttribute('aria-selected', 'false');
    await expect(root.locator('.more-body[data-tab="settings"]')).toBeVisible();
    await expect(root.locator('.more-body[data-tab="page"]')).toBeHidden();
    await page.keyboard.press('ArrowLeft');
    await expect(pageTab).toHaveAttribute('aria-selected', 'true');
    await expect(pageTab).toBeFocused();
    await expect(root.locator('.more-body[data-tab="page"]')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(settingsTab).toHaveAttribute('aria-selected', 'true');
    await expect(settingsTab).toBeFocused();
    // Opening More again always starts on "This page".
    await root.locator('.more-back').click();
    await openMore(page);
    await expect(pageTab).toHaveAttribute('aria-selected', 'true');
  });

  test('Esc goes back one view, then closes the panel', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await openMore(page);
    await page.keyboard.press('Escape');
    await expect(p.dialog).toHaveAttribute('data-view', 'main');
    expect(await focused(page)).toContain('more-btn');
    await p.reportButton.click();
    await expect(p.dialog).toHaveAttribute('data-view', 'report');
    await page.keyboard.press('Escape');
    await expect(p.dialog).toHaveAttribute('data-view', 'main');
    await expect(p.root).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(p.root).toHaveCount(0);
  });

  test('the report still opens and closes through the same switch', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await p.reportButton.click();
    await expect(p.sheet).toBeVisible();
    await expect(p.root.locator('.more-view')).toBeHidden();
    await expect(p.numeral).toBeHidden();
    await expect(p.root.locator('.footer')).toBeHidden();
    expect(await focused(page)).toContain('back');
    await p.root.locator('.back').click();
    await expect(p.sheet).toBeHidden();
    await expect(p.numeral).toBeVisible();
    await expect(p.rows).toHaveCount(3);
    expect(await focused(page)).toContain('report');
  });

  test('reduced motion: the view change is a fade, with no transform', async ({ page, worker }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    // Slowed twenty times, so the 150 ms fade is still running when it is read.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.05 });
    const running = (sel: string): Promise<string[][]> =>
      page.evaluate((s) => {
        const el = document.querySelector('tripwire-root')?.shadowRoot?.querySelector(s);
        if (!el) throw new Error(`missing ${s}`);
        return el
          .getAnimations()
          .map((a) => (a.effect as KeyframeEffect).getKeyframes())
          .map((frames) => [
            ...new Set(
              frames.flatMap((f) =>
                Object.keys(f).filter(
                  (k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k),
                ),
              ),
            ),
          ]);
      }, sel);
    await openMore(page);
    expect(await running('.more-view')).toEqual([['opacity']]);
    await panel(page).root.locator('.more-back').click();
    expect(await running('.scroll')).toEqual([['opacity']]);
    await expect(panel(page).root.locator('.seg .thumb')).toHaveCSS('transition-duration', '0s');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
  });

  test('rule 8: Back and the two tabs are 44 pt targets', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    expect(await hitBox(page, 'tripwire-root', '.more-btn'), '.more-btn').toBeGreaterThanOrEqual(
      42,
    );
    await openMore(page);
    for (const sel of ['.more-back', '.seg [data-tab="page"]', '.seg [data-tab="settings"]']) {
      expect(await hitBox(page, 'tripwire-root', sel), sel).toBeGreaterThanOrEqual(42);
    }
  });
});

test.describe('settings', () => {
  test('sensitivity persists and refuses a bad proxy address', async ({ page, worker }) => {
    const id = new URL(worker.url()).host;
    await page.goto(`chrome-extension://${id}/options.html`);
    // [Ember, 1 Dec 2026] Sensitivity replaced the low-confidence switch.
    const sens = page.locator('#sensitivity');
    await expect(sens.locator('[aria-checked="true"]')).toHaveText('Balanced');
    await sens.getByRole('radio', { name: 'Everything' }).click();
    await page.reload();
    await expect(sens.locator('[aria-checked="true"]')).toHaveText('Everything');
    expect(
      await worker.evaluate(() => chrome.storage.local.get(['sensitivity', 'showLowConfidence'])),
    ).toEqual({ sensitivity: 'all', showLowConfidence: true });
    // Arrow keys move the choice, as in a native radio group.
    await sens.getByRole('radio', { name: 'Everything' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(sens.locator('[aria-checked="true"]')).toHaveText('Balanced');

    await page.locator('#proxy').fill('http://example.com/classify');
    await page.locator('#save').click();
    await expect(page.locator('#proxy-note')).toHaveText(/Use https/);
    await expect(page.locator('#proxy-note')).toHaveClass(/error/);
    expect(await worker.evaluate(() => chrome.storage.local.get('proxyUrl'))).toEqual({});
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`screens (${scheme})`, () => {
    test.use({ scheme });
    for (const name of [
      'product',
      'cart',
      'checkout',
      'clean',
      'deals',
      'tracking',
      'reviews',
      'blocked',
    ]) {
      test(`${name}`, async ({ page, worker, context }) => {
        fs.mkdirSync(SCREENS, { recursive: true });
        await stubTrackers(context);
        // Checkout's drip-pricing proof needs the product page seen first.
        // [Ember, 6 Dec 2026] The product page is the README's first picture: taken from
        // its second scan, when the timer that restarted is proven.
        if (name === 'checkout' || name === 'product') {
          await page.goto(`${SHOP}/product.html`);
          await clickToolbar(worker);
          await waitForFinal(page);
        }
        await page.goto(`${SHOP}/${name}.html`);
        await clickToolbar(worker);
        if (name === 'blocked') {
          await expect(panel(page).band).toHaveText('Not checked');
          await page.waitForTimeout(900); // let the panel finish arriving
        } else await waitForFinal(page);
        await page.screenshot({ path: `${SCREENS}/${scheme}-${name}.png` });
        // [Ember, 6 Dec 2026] The More view, for the README: a press on the Delivery row
        // opens its section and brings it into view.
        if (name === 'reviews') {
          await panel(page).briefRow('delivery').click();
          await page.waitForTimeout(600);
          await page.screenshot({ path: `${SCREENS}/${scheme}-more.png` });
        }
      });
    }

    // [Ember, 1 Dec 2026] The two new moments: after Reject, and the report draft.
    test('after Reject', async ({ page, worker, context }) => {
      await stubTrackers(context);
      await page.goto(`${SHOP}/tracking.html`);
      await page.waitForLoadState('load');
      await clickToolbar(worker);
      await waitForFinal(page);
      await page.getByRole('button', { name: 'Reject all' }).click();
      await expect(panel(page).live).toHaveText(/^After you pressed Reject/, { timeout: 12_000 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SCREENS}/${scheme}-reject.png` });
    });

    test('report draft', async ({ page, worker }) => {
      await page.goto(`${SHOP}/product.html`);
      await clickToolbar(worker);
      await waitForFinal(page);
      await panel(page).reportButton.click();
      await expect(panel(page).reportDoc.locator('.rp-title')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SCREENS}/${scheme}-report.png` });
      // [Ember, 1 Dec 2026] The saved report, as the shopper opens it.
      const download = page.waitForEvent('download');
      await panel(page).root.locator('.save').click();
      const html = readFileSync((await (await download).path()) ?? '', 'utf8');
      await page.setContent(html);
      await page.screenshot({ path: `${SCREENS}/${scheme}-report-file.png`, fullPage: true });
    });

    for (const site of ['white', 'black'] as const) {
      test(`panel over a ${site} site stays readable`, async ({ page, worker, context }) => {
        await context.route(`${SHOP}/${site}.html`, (route) =>
          route.fulfill({
            contentType: 'text/html',
            body: `<title>Checkout</title><body style="margin:0;background:${site}"><h1 style="color:${site === 'white' ? '#000' : '#fff'};font:600 28px system-ui;padding:40px">Checkout</h1><p style="color:gray;padding:0 40px">Service fee $4.95. Your order is sent within two working days.</p></body>`,
          }),
        );
        // [Ember, 6 Dec 2026] The page holds a full sentence: under fifty characters is
        // an empty page, which is not scored (Step 14).
        await page.goto(`${SHOP}/${site}.html`);
        await clickToolbar(worker);
        await waitForFinal(page);
        // [Ember, 1 Dec 2026] The panel is dark glass in both themes (the instrument):
        // it thickens over a bright site.
        const opposite = site === 'white';
        const boost = await page.locator('tripwire-root').getAttribute('data-contrast');
        expect(boost).toBe(opposite ? 'boost' : null);
        await page.screenshot({ path: `${SCREENS}/${scheme}-over-${site}.png` });
      });
    }

    test('options page', async ({ page, worker }) => {
      const id = new URL(worker.url()).host;
      await page.setViewportSize({ width: 760, height: 820 });
      await page.goto(`chrome-extension://${id}/options.html`);
      await expect(page.locator('#proxy')).toHaveValue('http://localhost:3001/classify');
      // [Ember, 30 Nov 2026] Every check starts on, and a switch is remembered.
      // [Ember, 8 Dec 2026] All but one: remembering is off until the buyer turns it on.
      await expect(page.locator('.switch.check[aria-checked="true"]')).toHaveCount(17);
      await expect(page.locator('.switch.check[data-check="history"]')).toHaveAttribute(
        'aria-checked',
        'false',
      );
      await page.screenshot({ path: `${SCREENS}/${scheme}-options.png` });
    });
  });
}

// [Ember, 1 Dec 2026] Automatic scanning: Settings turns it on, every page is checked
// as it opens, the panel opens only when something is found, then shrinks to its pill.
test.describe('automatic scanning', () => {
  async function turnOn(worker: Worker): Promise<void> {
    await worker.evaluate(() => chrome.storage.local.set({ autoScan: true }));
    await expect
      .poll(() =>
        worker.evaluate(async () =>
          (await chrome.scripting.getRegisteredContentScripts({ ids: ['tripwire-auto'] })).map(
            (c) => c.js?.join(','),
          ),
        ),
      )
      .toEqual(['auto.js,content.js']);
  }

  test('off by default: a page opens with no panel', async ({ page }) => {
    await page.goto(`${SHOP}/product.html`);
    await page.waitForTimeout(3000);
    await expect(page.locator('tripwire-root')).toHaveCount(0);
  });

  test('a page with tricks: pill, full panel, then the pill again', async ({ page, worker }) => {
    await turnOn(worker);
    await page.goto(`${SHOP}/product.html`);
    // The shopper is typing in the page: an automatic check must not take the focus.
    await page.evaluate(() => {
      const box = document.createElement('input');
      box.id = 'tw-test-search';
      document.body.prepend(box);
      box.focus();
    });
    const focused = 'INPUT';
    const p = panel(page);
    // It starts as the pill; something was found, so the full panel opens on its own…
    await expect(p.rows.first()).toBeVisible({ timeout: 30_000 });
    await expect(p.dialog).not.toHaveClass(/mini/);
    expect(await page.evaluate(() => document.activeElement?.tagName ?? '')).toBe(focused);
    await page.screenshot({ path: `${SCREENS}/auto-open.png` });
    // …then shrinks to the pill with the score, and the page markers go.
    await expect(p.dialog).toHaveClass(/mini/, { timeout: 12_000 });
    await expect(p.root.locator('.pill')).toBeVisible();
    await expect(p.root.locator('.pill .p-score')).toHaveText(/^\d+$/);
    await expect(page.locator('[data-tripwire]')).toHaveCount(0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SCREENS}/auto-pill.png` });
    // The pill opens it again, and it stays open.
    await p.root.locator('.pill').click();
    await expect(p.dialog).not.toHaveClass(/mini/);
    await page.waitForTimeout(9000);
    await expect(p.dialog).not.toHaveClass(/mini/);
    // Shrink by hand, then the toolbar button opens it rather than closing it.
    await p.root.locator('.shrink').click();
    await expect(p.dialog).toHaveClass(/mini/);
    await clickToolbar(worker);
    await expect(p.dialog).not.toHaveClass(/mini/);
  });

  test('a clean page stays a pill', async ({ page, worker }) => {
    await turnOn(worker);
    await page.goto(`${SHOP}/clean.html`);
    const p = panel(page);
    await expect(p.root.locator('.pill .p-score')).toHaveText(/^\d+$/, { timeout: 30_000 });
    await page.waitForTimeout(2000);
    await expect(p.dialog).toHaveClass(/mini/);
    await page.screenshot({ path: `${SCREENS}/auto-clean.png` });
  });

  test('the scanner beam sweeps the page, then the findings light up', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await expect(page.locator('tripwire-beam')).toHaveCount(1);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${SCREENS}/beam.png` });
    // No markers while the beam is still reading the page.
    expect(await page.locator('[data-tripwire]').count()).toBe(0);
    await expect(page.locator('tripwire-beam')).toHaveCount(0, { timeout: 3000 });
    await expect(page.locator('[data-tripwire]').first()).toBeAttached();
    await waitForFinal(page);
    await page.screenshot({ path: `${SCREENS}/instrument.png` });
  });

  test('sign-in pages are skipped', async ({ page, worker, context }) => {
    await turnOn(worker);
    await context.route(`${SHOP}/signin.html`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<title>Sign in</title><form><input name="u"><input type="password" name="p"><button>Sign in</button></form><p>Only 2 left! Offer ends in 05:00</p>',
      }),
    );
    await page.goto(`${SHOP}/signin.html`);
    await page.waitForTimeout(4000);
    await expect(page.locator('tripwire-root')).toHaveCount(0);
  });

  test('turning it off unregisters the script', async ({ worker }) => {
    await turnOn(worker);
    await worker.evaluate(() => chrome.storage.local.set({ autoScan: false }));
    await expect
      .poll(() =>
        worker.evaluate(
          async () =>
            (await chrome.scripting.getRegisteredContentScripts({ ids: ['tripwire-auto'] })).length,
        ),
      )
      .toBe(0);
  });
});

// [Ember, 1 Dec 2026] Sir's new things: site history, the countdown check, the price
// journey, per-site controls and Defuse.
test.describe('site controls', () => {
  test('sites left alone: added, listed, refused when not a site, removed', async ({
    page,
    worker,
  }) => {
    const id = new URL(worker.url()).host;
    await page.goto(`chrome-extension://${id}/options.html`);
    const host = page.locator('#pause-host');
    await host.fill('not a site');
    await page.locator('#pause-form .tinted').click();
    await expect(page.locator('#pause-note')).toHaveClass(/error/);
    await host.fill('https://www.Shop.example/cart');
    await page.locator('#pause-form .tinted').click();
    await expect(page.locator('#paused li .host')).toHaveText(['shop.example']);
    expect(await worker.evaluate(() => chrome.storage.local.get('autoPaused'))).toEqual({
      autoPaused: ['shop.example'],
    });
    await page.reload();
    await expect(page.locator('#paused li .host')).toHaveText(['shop.example']);
    await page.locator('#paused li .link').click();
    await expect(page.locator('#paused li')).toHaveCount(0);
  });

  test('the panel pauses automatic checks on this site', async ({ page, worker }) => {
    await worker.evaluate(() => chrome.storage.local.set({ autoScan: true }));
    await page.goto(`${SHOP}/product.html`);
    const p = panel(page);
    await expect(p.rows.first()).toBeVisible({ timeout: 30_000 });
    const pause = p.root.locator('.pause');
    await expect(pause).toBeVisible();
    // [Ember, 8 Dec 2026] Measured once the panel has finished opening: while its mask is
    // still drawing back, a point under the mask is not the button's yet (a race in this
    // test that a busy machine loses; it failed twice in whole-suite runs, never alone).
    for (const sel of ['.pause', '.shrink', '.close'])
      await expect
        .poll(() => hitBox(page, 'tripwire-root', sel), { message: sel })
        .toBeGreaterThanOrEqual(42);
    await pause.click();
    await expect(page.locator('tripwire-root')).toHaveCount(0);
    expect(await worker.evaluate(() => chrome.storage.local.get('autoPaused'))).toEqual({
      autoPaused: ['localhost'],
    });
    await page.reload();
    await page.waitForTimeout(4000);
    await expect(page.locator('tripwire-root')).toHaveCount(0);
  });

  test('the pause symbol stays hidden while automatic checks are off', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(panel(page).root.locator('.pause')).toBeHidden();
  });

  test('"Never" keeps an automatic check as the pill', async ({ page, worker }) => {
    await worker.evaluate(() => chrome.storage.local.set({ autoScan: true, autoOpen: 'never' }));
    await page.goto(`${SHOP}/product.html`);
    const p = panel(page);
    await expect(p.root.locator('.pill .p-score')).toHaveText(/^\d+$/, { timeout: 30_000 });
    await page.waitForTimeout(3000);
    await expect(p.dialog).toHaveClass(/mini/);
  });

  test('Strict shows only high-confidence findings', async ({ page, worker }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const balanced = await panel(page).rows.count();
    await panel(page).close.click();
    await expect(page.locator('tripwire-root')).toHaveCount(0);
    await worker.evaluate(() => chrome.storage.local.set({ sensitivity: 'strict' }));
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    const confs = await p.rows.locator('.conf').allTextContents();
    expect(confs.every((c) => c === 'High')).toBe(true);
    expect(confs.length).toBeLessThanOrEqual(balanced);
    if (confs.length < balanced)
      await expect(p.root.locator('.more')).toHaveText(/less certain finding/);
    // Hidden findings are never passed off as a clean page.
    if (confs.length === 0) {
      await expect(p.calmText).toHaveText(/^Nothing Tripwire is sure of\. \d+ less certain/);
      await expect(p.summary).toHaveText(/less certain findings? hidden/);
      await page.screenshot({ path: `${SCREENS}/strict.png` });
    }
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`new things (${scheme})`, () => {
    test.use({ scheme });

    test('countdown check: saved, then caught restarting', async ({ page, worker }) => {
      await page.goto(`${SHOP}/product.html`);
      await clickToolbar(worker);
      await waitForFinal(page);
      const p = panel(page);
      const row = p.root.locator('.row.timer').first();
      await expect(row).toHaveAttribute('data-state', 'first');
      // [Ember, 6 Dec 2026] The countdown check waits under More, in Proof.
      await openMore(page, 'proof');
      await expect(row.locator('.expl')).toHaveText(/Reload the page in a while/);
      await p.close.click();
      await page.waitForTimeout(6000);
      await page.reload();
      await clickToolbar(worker);
      await waitForFinal(page);
      await expect(row).toHaveAttribute('data-state', 'reset');
      await openMore(page, 'proof');
      await expect(row.locator('.title')).toHaveText('Restarted when the page loaded again');
      await expect(row.locator('.expl')).toHaveText(/A real countdown would read/);
      await row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SCREENS}/${scheme}-countdown.png` });
      // A row takes the shopper to the countdown.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await row.click();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const r = document.getElementById('countdown-timer')?.getBoundingClientRect();
            return r ? r.top >= 0 && r.bottom <= window.innerHeight : false;
          }),
        )
        .toBe(true);
    });

    test('price journey and site history across a purchase', async ({ page, worker }) => {
      // [Ember, 8 Dec 2026] The site's history is kept only when the buyer asks for it.
      await worker.evaluate(() => chrome.storage.local.set({ remember: true }));
      for (const step of ['product', 'cart', 'checkout']) {
        await page.goto(`${SHOP}/${step}.html`);
        await clickToolbar(worker);
        await waitForFinal(page);
        if (step !== 'checkout') await panel(page).close.click();
      }
      const p = panel(page);
      // [Ember, 6 Dec 2026] The journey waits under More, in Prices and deals.
      await openMore(page, 'price');
      await expect(p.root.locator('.jrn-h')).toBeVisible();
      await expect(p.root.locator('.jrn-chart .ch-cv')).toHaveText(['$49.00', '$55.99', '$68.36']);
      await expect(p.root.locator('.jrn-chart .ch-note')).toHaveText(
        'Up $19.36 (40%) from the $49.00 on the product page.',
      );
      const fees = p.root.locator('.jrn .row');
      await expect(fees.locator('.title')).toHaveText([
        'Protection plan',
        'Tax (est.)',
        'Service fee',
        'Processing fee',
      ]);
      await expect(fees.nth(2).locator('.expl')).toHaveText(
        'A fee shown for the first time at this step.',
      );
      await p.root.locator('.jrn-chart').scrollIntoViewIfNeeded();
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${SCREENS}/${scheme}-journey.png` });
      // Three checks of this site: the trend has three points, the last labelled.
      const site = p.root.locator('.site-chart');
      await openMore(page, 'proof');
      await expect(site.locator('.ch-dot')).toHaveCount(3);
      await expect(site.locator('.ch-note')).toHaveText(
        /^3 checks since .+\. Lowest \d+, average \d+\.$/,
      );
      await site.scrollIntoViewIfNeeded();
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${SCREENS}/${scheme}-site-history.png` });
    });

    test('Defuse covers the pressure tricks and the page still works', async ({ page, worker }) => {
      await page.goto(`${SHOP}/cart.html`);
      await clickToolbar(worker);
      await waitForFinal(page);
      const p = panel(page);
      const btn = p.root.locator('.defuse');
      await expect(btn).toHaveText(/^Defuse \d+ pressure tricks?$/);
      expect(await hitBox(page, 'tripwire-root', '.defuse')).toBeGreaterThanOrEqual(42);
      await btn.click();
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await expect(btn).toHaveText('Show the page as it was');
      await expect(page.locator('tripwire-defuse')).toHaveCount(1);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${SCREENS}/${scheme}-defuse.png` });
      // The guilt-trip button under its "No thanks" cover still answers a click.
      const decline = page.locator('.modal-decline');
      const box = await decline.boundingBox();
      if (!box) throw new Error('decline button not on screen');
      const hit = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.className ?? '',
        [box.x + box.width / 2, box.y + box.height / 2] as const,
      );
      expect(hit).toContain('modal-decline');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator('#promo-overlay')).toBeHidden();
      // Pressed again, the page is as it was; closing leaves nothing behind.
      await btn.click();
      await expect(page.locator('tripwire-defuse')).toHaveCount(0);
      await btn.click();
      await expect(page.locator('tripwire-defuse')).toHaveCount(1);
      await p.close.click();
      await expect(page.locator('tripwire-defuse')).toHaveCount(0);
    });
  });
}

// [Ember, 1 Dec 2026] Sir's protection list: the site and payment check, the five new
// tricks, the card-box reminder, the warning that comes back, the domain age and the
// sites-checked list. The scam shop is served on a made-up address, never reached.
const SCAM = 'https://nike-deals.shop';

const SCAM_CHECKOUT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Checkout</title>
<style>body{font:16px system-ui;margin:40px;max-width:640px} input:not([type=checkbox]){display:block;margin:4px 0 12px;padding:8px;width:280px} label{display:block} li{margin:6px 0}</style></head>
<body><h1>Checkout</h1>
<ul class="cart">
  <li class="line">Air Max 90 <s>$180.00</s> <span>$29.00</span> <button type="button">Remove</button></li>
  <li class="line">Shipping protection $2.98 <button type="button" aria-label="Remove">×</button></li>
</ul>
<form action="https://collect-pay.top/charge" method="post">
  <label for="cc">Card number</label><input id="cc" name="cardnumber" autocomplete="cc-number">
  <label for="exp">Expiry</label><input id="exp" name="expiry" autocomplete="cc-exp">
  <label for="otp">Enter the code we sent to your phone</label><input id="otp" name="otp">
  <label><input type="checkbox"> Uncheck this box if you do not want to receive offers</label>
  <p><button type="button" style="font-size:18px">Continue</button></p>
  <p style="font-size:10px">By continuing you join VIP Club, billed monthly at $39.99 until you cancel.</p>
</form>
<ul><li class="result"><span style="font-size:9px;color:#e6e6e6">Sponsored</span> <a href="/socks">Crew socks</a></li></ul>
<footer><p>Questions? nikedeals.help@gmail.com</p></footer>
</body></html>`;

const SCAM_WALL = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Welcome</title>
<style>html,body{overflow:hidden;margin:0;font:16px system-ui}
.wall{position:fixed;inset:0;background:rgba(0,0,0,.6);display:grid;place-items:center}
.box{background:#fff;padding:32px;border-radius:12px;width:320px}</style></head>
<body><main style="height:3000px;padding:40px"><h1>Spring sale</h1><button>Add to cart</button></main>
<div class="wall"><div class="box"><h2>Get 50% off</h2><input placeholder="Your email"><button>Unlock my code</button></div></div>
</body></html>`;

async function serveScam(context: import('@playwright/test').BrowserContext): Promise<void> {
  await context.route(`${SCAM}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path.startsWith('/welcome')
      ? SCAM_WALL
      : path.startsWith('/checkout')
        ? SCAM_CHECKOUT
        : '';
    return body
      ? route.fulfill({ status: 200, contentType: 'text/html', body })
      : route.fulfill({ status: 404, body: '' });
  });
  // The card form's address: never contacted, but refused if anything tries.
  await context.route('https://collect-pay.top/**', (route) => route.abort());
}

test.describe('protection', () => {
  test('scam checkout: the site check, the payment check and the new tricks', async ({
    page,
    worker,
    context,
  }) => {
    await serveScam(context);
    await page.goto(`${SCAM}/checkout`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    const ids = await p.safety.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
    for (const id of [
      'site-brand',
      'site-tld',
      'pay-form-elsewhere',
      'pay-otp',
      'site-email',
      'site-discount',
    ])
      expect(ids, id).toContain(id);
    // Warnings first.
    const levels = await p.safety.evaluateAll((els) =>
      els.map((e) => (e as HTMLElement).dataset.level),
    );
    expect(levels[0]).toBe('warning');
    expect(levels.indexOf('caution')).toBeGreaterThan(levels.lastIndexOf('warning'));
    await expect(
      p.safety.filter({ hasText: "Uses the name Nike, but isn't nike.com" }),
    ).toHaveCount(1);
    await expect(p.safety.filter({ hasText: 'Card details go to collect-pay.top' })).toHaveCount(1);
    // The tricks, each proven on the page.
    const titles = await p.rows.locator('.title').allTextContents();
    for (const t of ['Confusing wording', 'Hidden subscription', 'Hidden ad'])
      expect(titles, t).toContain(t);
    // Every skeleton has handed over to a row.
    await expect(p.root.locator('.ph:not(.leave)')).toHaveCount(0);
    // A cart line with no box is never described as "ticked for you".
    await expect(p.rows.filter({ hasText: 'Added for you' }).locator('.expl')).not.toHaveText(
      /tick/i,
    );
    // Clean-sounding pages are never called calm while the site check warns.
    await expect(p.summary).toHaveText(/site warnings?/);
    // Look-it-up links: the shop's own domain, opened only by a click.
    await expect(p.lookups.first()).toHaveAttribute(
      'href',
      'https://www.trustpilot.com/review/nike-deals.shop',
    );
    await expect(p.lookups.filter({ hasText: 'Domain record' })).toHaveAttribute(
      'target',
      '_blank',
    );
    // A note with a place on the page shows it.
    // [Ember, 6 Dec 2026] The site check waits under More; a warning opens it.
    await openMore(page, 'site');
    const email = p.safety.filter({ hasText: 'Gmail' });
    await email.click();
    await expect(page.locator('footer p')).toBeInViewport();
    // 44 pt targets for the notes.
    expect(await hitBox(page, 'tripwire-root', '.row.safe:not(.fact)')).toBeGreaterThanOrEqual(42);
    expect(await hitBox(page, 'tripwire-root', '.lookups a')).toBeGreaterThanOrEqual(42);
  });

  test('card box: the reminder appears beside it, keeps the cursor, and goes', async ({
    page,
    worker,
    context,
  }) => {
    await serveScam(context);
    await page.goto(`${SCAM}/checkout`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const guard = page.locator('tripwire-guard .card');
    await expect(guard).toHaveCount(0);
    await page.locator('#cc').focus();
    await expect(guard).toBeVisible();
    await expect(guard).toHaveAttribute('data-level', 'warning');
    await expect(guard.locator('li')).toHaveCount(3);
    // [Ember, 1 Dec 2026] The panel's thick dark glass, legible over a white page.
    await expect(guard).toHaveCSS('background-color', 'rgba(14, 14, 18, 0.94)');
    await expect(guard.locator('li').first()).toHaveText(/Nike|Card details go to/);
    await expect(page.locator('#cc')).toBeFocused();
    // Beside the box, not on it.
    const box = await page.locator('#cc').boundingBox();
    const card = await guard.boundingBox();
    expect(
      box && card && (card.y + card.height <= box.y + 0.5 || card.y >= box.y + box.height - 0.5),
    ).toBe(true);
    // Typing is never blocked.
    await page.keyboard.type('4242');
    await expect(page.locator('#cc')).toHaveValue('4242');
    // Pressing a button keeps the cursor in the box.
    await guard.locator('.ok').hover();
    await page.mouse.down();
    await expect(page.locator('#cc')).toBeFocused();
    await page.mouse.up();
    await expect(guard).toHaveCount(0);
    // Put away for this page: the next card box does not bring it back.
    await page.locator('#exp').focus();
    await page.waitForTimeout(300);
    await expect(guard).toHaveCount(0);
  });

  test('card box: Escape puts it away; Show details opens the site check', async ({
    page,
    worker,
    context,
  }) => {
    await serveScam(context);
    await page.goto(`${SCAM}/checkout`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const guard = page.locator('tripwire-guard .card');
    await page.locator('#exp').focus();
    await expect(guard).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(guard).toHaveCount(0);
    // The same press leaves the panel open.
    await page.waitForTimeout(400);
    await expect(page.locator('tripwire-root')).toHaveCount(1);
    await expect(panel(page).dialog).toBeVisible();
    // A rescan re-arms it; Show details leads to the site check.
    await panel(page).root.locator('.footer .rescan').click();
    await waitForFinal(page);
    await page.locator('h1').click();
    await page.locator('#cc').focus();
    await expect(guard).toBeVisible();
    await guard.locator('.more').click();
    await expect(guard).toHaveCount(0);
    await expect(panel(page).safeHeader).toBeInViewport();
  });

  test('a clean page shows no reminder at a card box', async ({ page, worker }) => {
    await page.goto(`${SHOP}/clean.html`);
    await page.evaluate(() => {
      const i = document.createElement('input');
      i.id = 'cc';
      i.autocomplete = 'cc-number';
      document.body.appendChild(i);
    });
    await clickToolbar(worker);
    await waitForFinal(page);
    await page.locator('#cc').focus();
    await page.waitForTimeout(400);
    await expect(page.locator('tripwire-guard')).toHaveCount(0);
  });

  test('the warning comes back when the page removes it', async ({ page, worker, context }) => {
    await serveScam(context);
    await page.goto(`${SCAM}/checkout`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await page.evaluate(() => document.querySelector('tripwire-root')?.remove());
    await expect(page.locator('tripwire-root')).toHaveCount(1);
    await expect(panel(page).dialog).toBeVisible();
    // Closing it on purpose is not undone.
    await panel(page).close.click();
    await expect(page.locator('tripwire-root')).toHaveCount(0);
    await page.waitForTimeout(500);
    await expect(page.locator('tripwire-root')).toHaveCount(0);
  });

  test('a pop-up with no way out is a finding', async ({ page, worker, context }) => {
    await serveScam(context);
    await page.goto(`${SCAM}/welcome`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const row = panel(page).rows.filter({ hasText: 'No way out' });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.conf')).toHaveText('High');
  });

  // [Ember, 6 Dec 2026] The public records are asked on the buyer's click, no switch
  // needed. The suite's proxy answers "unavailable" (PUBLIC_RECORDS=off), so nothing is
  // shown until an answer is kept on the device.
  test('public records: on the click, from the kept answer; nothing when unreachable', async ({
    page,
    worker,
    context,
  }) => {
    await serveScam(context);
    await page.goto(`${SCAM}/checkout`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(panel(page).safety.filter({ hasText: 'days old' })).toHaveCount(0);
    await panel(page).close.click();
    await expect(page.locator('tripwire-root')).toHaveCount(0); // slid out
    await worker.evaluate(() =>
      chrome.storage.session.set({
        'tripwire_age_nike-deals.shop': {
          created: Date.now() - 20 * 86_400_000,
          firstSeen: Date.now() - 18 * 86_400_000,
        },
      }),
    );
    await clickToolbar(worker);
    await waitForFinal(page);
    const age = panel(page).safety.filter({ hasText: 'This address is 20 days old' });
    await expect(age).toHaveCount(1);
    await expect(age).toHaveAttribute('data-level', 'warning');
    await expect(age).toContainText('First seen on the web');
  });

  test('settings: the sites checked, searched and exported', async ({ page, worker, context }) => {
    await worker.evaluate(() => chrome.storage.local.set({ remember: true }));
    await serveScam(context);
    await page.goto(`${SCAM}/checkout`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const id = new URL(worker.url()).host;
    await page.goto(`chrome-extension://${id}/options.html`);
    const list = page.locator('#hist-list li:not(.empty) .host');
    await expect(list).toHaveText(['localhost', 'nike-deals.shop']);
    await page.locator('#hist-search').fill('nike');
    await expect(list).toHaveText(['nike-deals.shop']);
    await page.locator('#hist-search').fill('zzz');
    await expect(page.locator('#hist-list li.empty')).toHaveText(/No site matches/);
    await page.locator('#hist-search').fill('');
    const download = page.waitForEvent('download');
    await page.locator('#hist-export').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^tripwire-sites-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(readFileSync((await file.path()) ?? '', 'utf8')) as unknown;
    expect(JSON.stringify(data)).toContain('nike-deals.shop');
    // [Ember, 8 Dec 2026] The press on Export has to spring back before it is measured.
    await expect(page.locator('#hist-export')).toHaveCSS('transform', 'none');
    expect(await hitBox(page, null, '#hist-export')).toBeGreaterThanOrEqual(42);
    expect(await hitBox(page, null, '#domain-age')).toBeGreaterThanOrEqual(42);
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`protection screens (${scheme})`, () => {
    test.use({ scheme });

    test('scam checkout and the card reminder', async ({ page, worker, context }) => {
      fs.mkdirSync(SCREENS, { recursive: true });
      await serveScam(context);
      await page.goto(`${SCAM}/checkout`);
      await clickToolbar(worker);
      await waitForFinal(page);
      await openMore(page, 'site');
      await panel(page).safeHeader.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SCREENS}/${scheme}-sitecheck.png` });
      await page.locator('#cc').focus();
      await expect(page.locator('tripwire-guard .card')).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SCREENS}/${scheme}-guard.png` });
    });

    test('settings: site age and sites checked', async ({ page, worker }) => {
      fs.mkdirSync(SCREENS, { recursive: true });
      await worker.evaluate(() =>
        chrome.storage.local.set({
          'tripwire_site_nike-deals.shop': [{ s: 34, t: Date.now() - 3_600_000, p: '/checkout' }],
          'tripwire_site_candles.com': [{ s: 92, t: Date.now() - 86_400_000, p: '/' }],
        }),
      );
      const id = new URL(worker.url()).host;
      await page.setViewportSize({ width: 760, height: 820 });
      await page.goto(`chrome-extension://${id}/options.html`);
      await page.locator('#hist-h').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SCREENS}/${scheme}-options-sites.png` });
    });
  });
}

// [Ember, 6 Dec 2026] The verdict sentence (mock Granite has none, so the device's own).
test.describe('verdict', () => {
  test('a borrowed brand name: the sentence ends on the card details', async ({
    page,
    worker,
    context,
  }) => {
    await serveScam(context);
    await page.goto(`${SCAM}/checkout`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.verdictLine).toHaveText(/Do not enter card details here\.$/);
    await expect(p.briefRow('site')).toHaveAttribute('data-state', 'warning');
  });

  test('clean page: nothing here looks wrong', async ({ page, worker }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(panel(page).verdictLine).toHaveText('Nothing here looks wrong.');
  });

  test('it waits for the final result, keeps its place, and leaves with the first view', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    const p = panel(page);
    await expect(p.verdictLine).toHaveText('');
    // Layout height: the panel's entrance scale does not count.
    const before = await p.verdictLine.evaluate((el) => (el as HTMLElement).offsetHeight);
    await waitForFinal(page);
    await expect(p.verdictLine).toHaveText(
      'Says 4.8 stars; its own breakdown averages 3.2. Take your time before buying.',
    );
    // Two lines were kept for it, so nothing below moved when it arrived.
    expect(await p.verdictLine.evaluate((el) => (el as HTMLElement).offsetHeight)).toBe(before);
    await openMore(page);
    await expect(p.verdictLine).toBeHidden();
  });

  // [Ember, 6 Dec 2026] A longer sentence takes a third line and is never cut: before
  // the instrument rework the panel squeezed this one and clipped its last word.
  test('a three-line verdict is shown whole', async ({ page, worker }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const line = panel(page).verdictLine;
    await expect(line).toHaveText(
      'No returns, shipping, privacy, terms or contact page. Do not enter card details here.',
    );
    const [shown, needed] = await line.evaluate((el) => [el.clientHeight, el.scrollHeight]);
    expect(shown).toBe(needed);
  });

  // [Ember, 6 Dec 2026] The instrument's trace: a channel for each answer, in its state.
  test("the trace has one channel for each answer, in that answer's state", async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    const rows = await p.root
      .locator('.brief-row')
      .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.state));
    const channels = await p.root
      .locator('.trace path')
      .evaluateAll((els) => els.map((el) => el.getAttribute('class')?.replace('t-', '')));
    expect(channels).toEqual(rows);
    expect(channels).toContain('warning');
    await expect(p.root.locator('.strip')).toHaveAttribute('aria-hidden', 'true');
  });

  test('a page that could not be checked has no verdict', async ({ page, worker }) => {
    await page.goto(`${SHOP}/blocked.html`);
    await clickToolbar(worker);
    const p = panel(page);
    await expect(p.band).toHaveText('Not checked');
    await expect(p.verdictLine).toBeHidden();
  });
});

// [Ember, 6 Dec 2026] More, "This page": the detail sections.
test.describe('more view sections', () => {
  const secs = (page: import('@playwright/test').Page) =>
    page.locator('tripwire-root').locator('details.sec');
  const shown = async (page: import('@playwright/test').Page): Promise<string[]> =>
    secs(page).evaluateAll((els) =>
      els
        .filter((el) => !(el as HTMLElement).hidden)
        .map((el) => (el as HTMLElement).dataset.sec ?? ''),
    );

  test('a section with nothing in it is absent; counts and lines follow the brief', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    const line = await panel(page).briefRow('trackers').locator('.b-line').innerText();
    await openMore(page);
    // Trackers, and how the score is made (every page has that now).
    expect(await shown(page)).toEqual(['trackers', 'proof']);
    const trackers = secs(page).and(page.locator('[data-sec="trackers"]'));
    await expect(trackers.locator('.sec-title')).toHaveText('Trackers');
    await expect(trackers.locator('.sec-count')).toHaveText('4');
    await expect(trackers.locator('.sec-line')).toHaveText(line);
    // A note is not a warning: the section waits closed.
    expect(await trackers.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  });

  test('a warning section starts open, and the buyer closing it stands', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await openMore(page);
    const reviews = secs(page).and(page.locator('[data-sec="reviews"]'));
    expect(await reviews.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
    await expect(reviews.locator('.sec-count')).toHaveText('6');
    await expect(panel(page).reviews.first()).toBeVisible();
    // A review's "View" link still takes the page to the review, from inside More.
    const copies = panel(page).reviews.nth(2);
    await copies.click();
    await expect(page.locator('.review-body').nth(0)).toBeInViewport();
    await reviews.locator('summary').click();
    await page.waitForTimeout(320);
    await expect(panel(page).reviews.first()).toBeHidden();
  });

  test('keyboard: Tab reaches each summary, Enter opens and closes it, at 44 pt', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await openMore(page);
    const names = await shown(page);
    expect(names.length).toBeGreaterThan(1);
    await expect(
      secs(page).and(page.locator('[data-sec="proof"]')).locator('.sec-line'),
    ).toHaveText('How the score of 79 was reached');
    const focused = (): Promise<string> =>
      page.evaluate(() => {
        const el = document.querySelector('tripwire-root')?.shadowRoot?.activeElement;
        return el?.tagName === 'SUMMARY' ? (el.parentElement?.dataset.sec ?? '') : '';
      });
    const reached: string[] = [];
    for (let i = 0; i < 40 && reached.length < names.length; i++) {
      await page.keyboard.press('Tab');
      const sec = await focused();
      if (sec && !reached.includes(sec)) reached.push(sec);
    }
    expect(reached).toEqual(names);
    const last = secs(page).and(page.locator(`[data-sec="${names[names.length - 1] ?? ''}"]`));
    const was = await last.evaluate((el) => (el as HTMLDetailsElement).open);
    await page.keyboard.press('Enter');
    expect(await last.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(!was);
    await page.keyboard.press('Enter');
    expect(await last.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(was);
    expect(
      await hitBox(page, 'tripwire-root', 'details.sec:not([hidden]) > summary'),
    ).toBeGreaterThanOrEqual(44);
  });

  test('a page that could not be checked has no sections, and says so', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/blocked.html`);
    await clickToolbar(worker);
    await expect(panel(page).band).toHaveText('Not checked');
    await openMore(page);
    expect(await shown(page)).toEqual([]);
    await expect(page.locator('tripwire-root').locator('.more-empty')).toHaveText(
      'Nothing more to show for this page.',
    );
  });
});

// [Ember, 6 Dec 2026] More, "Settings": what a buyer changes while shopping.
test.describe('settings in the panel', () => {
  const openSettings = async (page: import('@playwright/test').Page) => {
    await openMore(page);
    const root = page.locator('tripwire-root');
    await root.locator('#tw-tab-settings').click();
    await expect(root.locator('.switch[data-check="trackers"]')).toBeVisible();
    return root;
  };

  test('a switch turned off in the panel is off on the settings page, and the reverse', async ({
    page,
    worker,
    context,
  }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const root = await openSettings(page);
    const deals = root.locator('.switch[data-check="deals"]');
    await expect(deals).toHaveAttribute('aria-checked', 'true');
    await deals.click();
    await expect(deals).toHaveAttribute('aria-checked', 'false');
    await expect(root.locator('.set-apply')).toHaveText('Rescan to apply');
    await expect(root.locator('.set-apply')).toBeVisible();
    const id = new URL(worker.url()).host;
    const options = await context.newPage();
    await options.goto(`chrome-extension://${id}/options.html`);
    await expect(options.locator('#chk-deals')).toHaveAttribute('aria-checked', 'false');
    await options.locator('#chk-reviews').click();
    await options.locator('#chk-deals').click();
    await options.close();
    // The panel is built again on the next look, from what is stored now.
    await page.reload();
    await clickToolbar(worker);
    await waitForFinal(page);
    const again = await openSettings(page);
    await expect(again.locator('.switch[data-check="reviews"]')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(again.locator('.switch[data-check="deals"]')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
  });

  test('Trackers off, then Rescan: the section goes and the row reads "Switched off"', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(panel(page).briefRow('trackers')).toHaveAttribute('data-state', 'note');
    const root = await openSettings(page);
    await root.locator('.switch[data-check="trackers"]').click();
    // The footer's Rescan is out of sight under More: this button does the same.
    await root.locator('.set-apply').click();
    await waitForFinal(page);
    await expect(panel(page).briefRow('trackers').locator('.b-line')).toHaveText('Switched off');
    await expect(panel(page).briefRow('trackers')).toHaveAttribute('data-state', 'clear');
    await openMore(page);
    await expect(root.locator('details[data-sec="trackers"]')).toBeHidden();
    await root.locator('#tw-tab-settings').click();
    await expect(root.locator('.set-apply')).toBeHidden();
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
  });

  test('Forget empties what Tripwire remembers and says so', async ({ page, worker }) => {
    await worker.evaluate(() => chrome.storage.local.set({ remember: true }));
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    // [Ember, 6 Dec 2026] Both stores: what lasts, and what is kept for this session.
    const kept = (): Promise<string[]> =>
      worker.evaluate(async () =>
        [
          ...Object.keys(await chrome.storage.local.get(null)),
          ...Object.keys(await chrome.storage.session.get(null)),
        ].filter((k) => k.startsWith('tripwire_') || k === 'beamHosts'),
      );
    const before = await kept();
    expect(before.some((k) => k.startsWith('tripwire_site_'))).toBe(true);
    expect(before.some((k) => k.startsWith('tripwire_timers_'))).toBe(true);
    const root = await openSettings(page);
    const forget = root.locator('.set-forget');
    await expect(forget).toHaveText('Forget 1 site');
    await forget.click();
    await expect(forget).toHaveText('Forgotten');
    await expect(forget).toBeDisabled();
    expect(await kept()).toEqual([]);
  });

  test('nothing remembered: the button says so; every switch is a 44 pt target', async ({
    page,
    worker,
  }) => {
    // [Ember, 8 Dec 2026] As installed: remembering is off until the buyer turns it on.
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const root = await openSettings(page);
    await expect(root.locator('.set-forget')).toHaveText('Nothing remembered');
    await expect(root.locator('.set-forget')).toBeDisabled();
    await expect(root.locator('.switch')).toHaveCount(19);
    // The probe stops a pixel inside each edge: 42 measured is a 44 pt target.
    expect(await hitBox(page, 'tripwire-root', '.more-body .switch')).toBeGreaterThanOrEqual(42);
    expect(await hitBox(page, 'tripwire-root', '.set-all')).toBeGreaterThanOrEqual(42);
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
  });

  // [Ember, 6 Dec 2026] Step 12: the settings page has the panel's groups, labels and order.
  test('the settings page lists the checks as the panel does, group for group', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const root = await openSettings(page);
    const groups = ['Tricks', 'Prices', 'Site', 'Tracking', 'Memory'];
    const heads = await root.locator('.more-body:not([hidden]) > h3.sect').allTextContents();
    expect(heads.slice(0, 5)).toEqual(groups);
    const inPanel = await root.locator('.set-row:has(.switch) .set-label').allTextContents();
    const id = new URL(worker.url()).host;
    await page.goto(`chrome-extension://${id}/options.html`);
    await expect(page).toHaveTitle('Tripwire: all settings');
    await expect(page.locator('#checks > h2')).toHaveText(groups);
    const onPage = await page.locator('#checks label').allTextContents();
    expect(onPage).toHaveLength(18);
    // The panel has one switch more, after the checks: "Show low-confidence findings".
    expect(inPanel.slice(0, 18)).toEqual(onPage);
  });

  // [Ember, 6 Dec 2026] One source for the privacy wording: the panel and the settings
  // page say the same four things, word for word.
  test('Your data in the panel and Privacy on the settings page read the same', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const root = await openSettings(page);
    const titles = [
      'Sent to Granite',
      'Kept on this device',
      'Never read, never sent',
      'Only when you ask',
      'What Tripwire uses',
    ];
    // The panel adds one part the page does not need: how to bring Granite back.
    await expect(root.locator('.set-data-h')).toHaveText([...titles, 'If Granite is not running']);
    const inPanel = (await root.locator('.set-data p').allTextContents()).slice(0, 5);
    const id = new URL(worker.url()).host;
    await page.goto(`chrome-extension://${id}/options.html`);
    const cells = page.locator('section[aria-labelledby="privacy-h"] .cell');
    await expect(cells.locator('h3')).toHaveText([...titles, 'When it runs']);
    expect((await cells.locator('p').allTextContents()).slice(0, 5)).toEqual(inPanel);
  });
});

// [Ember, 6 Dec 2026] What past buyers say: deliveries sorted, counted and quoted.
test.describe('buyers and delivery', () => {
  test('reviews page: four bars with their counts, the stated times, and a quote each', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    const row = p.briefRow('delivery');
    // Two of six on time is not good news: a note, never a clear answer.
    await expect(row).toHaveAttribute('data-state', 'note');
    await expect(row.locator('.b-line')).toHaveText('2 of 6 buyers say it came on time');
    await openMore(page, 'delivery');
    const sec = p.root.locator('details[data-sec="delivery"]');
    await expect(sec.locator('.sec-count')).toHaveText('6');
    await expect(sec.locator('.dlv-h')).toHaveText('How past deliveries went');
    await expect(sec.locator('.dlv-chart .ch-label')).toHaveText([
      'On time',
      'Late',
      'Never arrived',
      'Arrived damaged',
    ]);
    await expect(sec.locator('.dlv-chart .ch-value')).toHaveText(['2', '2', '1', '1']);
    await expect(sec.locator('.dlv-chart .ch-note')).toHaveText('Stated times: 5 to 21 days');
    await expect(sec.locator('.dlv-foot')).toHaveText(
      'Sorted from 6 of 8 reviews on this page that mention delivery, by IBM Granite.',
    );
    const rows = sec.locator('.row.buyer');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(2).locator('.expl')).toContainText('My second order never arrived.');
    // The review check's own rows are still six, and none of these is counted a finding.
    await expect(p.reviews).toHaveCount(6);
    await expect(p.rows).toHaveCount(0);
    await expect(p.numeral).toHaveText('79');
  });

  // [Ember, 6 Dec 2026] The section asked for is the one in view, not one below the fold.
  test('a press on the Delivery row opens More with Delivery in view', async ({ page, worker }) => {
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await p.briefRow('delivery').click();
    const pane = p.root.locator('.more-body:not([hidden])');
    const sec = p.root.locator('details[data-sec="delivery"]');
    await expect(sec).toHaveAttribute('open', '');
    const [paneBox, headBox, rowBox] = await Promise.all([
      pane.boundingBox(),
      sec.locator('summary').boundingBox(),
      sec.locator('.row.buyer').first().boundingBox(),
    ]);
    if (!paneBox || !headBox || !rowBox) throw new Error('no boxes');
    // The heading sits at the top of the pane, and its first row is inside it.
    expect(headBox.y - paneBox.y).toBeLessThan(8);
    expect(rowBox.y + rowBox.height).toBeLessThan(paneBox.y + paneBox.height);
  });

  test('a press on "Never arrived" goes to that review; "Late" visits each in turn', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await openMore(page, 'delivery');
    const rows = panel(page).root.locator('details[data-sec="delivery"] .row.buyer');
    await page.evaluate(() => window.scrollTo(0, 0));
    await rows.nth(2).click();
    await expect(page.locator('.review-body', { hasText: 'never arrived' })).toBeInViewport();
    await expect(rows.nth(2).locator('.conf')).toHaveText('Shown');
    const late = rows.nth(1);
    await expect(late.locator('.conf')).toHaveText('View 2');
    await late.click();
    await expect(late.locator('.conf')).toHaveText('1 of 2');
    await late.click();
    await expect(late.locator('.conf')).toHaveText('2 of 2');
    expect(await hitBox(page, 'tripwire-root', '.row.buyer')).toBeGreaterThanOrEqual(42);
  });

  test('a page with no reviews says nothing of past buyers', async ({ page, worker }) => {
    await page.goto(`${SHOP}/clean.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    // The page states its own terms, so the row is there; no buyer is spoken for.
    await expect(panel(page).briefRow('delivery').locator('.b-line')).not.toContainText('buyers');
    await openMore(page, 'delivery');
    const sec = panel(page).root.locator('details[data-sec="delivery"]');
    await expect(sec.locator('.dlv-h')).toBeHidden();
    await expect(sec.locator('.row.buyer')).toHaveCount(0);
  });

  test('the review check switched off: no reviews are read', async ({ page, worker }) => {
    await worker.evaluate(() => chrome.storage.local.set({ checksOff: ['reviews'] }));
    await page.goto(`${SHOP}/reviews.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(panel(page).briefRow('delivery')).toHaveCount(0);
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
  });
});

// [Ember, 6 Dec 2026] Delivery and returns: what the page itself promises.
test.describe('delivery stated', () => {
  test('product page: the row states all three parts, and each goes to its place', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.briefRow('delivery')).toHaveAttribute('data-state', 'clear');
    await expect(p.briefRow('delivery').locator('.b-line')).toHaveText(
      'Arrives 12 to 15 Dec. $6.95 shipping. Returns within 30 days',
    );
    await openMore(page, 'delivery');
    const sec = p.root.locator('details[data-sec="delivery"]');
    await expect(sec.locator('.stated-h')).toHaveText('What this page states');
    await expect(sec.locator('.stated-row .title')).toHaveText([
      'Arrives 12 to 15 Dec',
      '$6.95 shipping',
      'Returns within 30 days',
    ]);
    await expect(sec.locator('.dlv-h')).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await sec.locator('.stated-row').first().click();
    await expect(page.locator('.delivery-line')).toBeInViewport();
    expect(await hitBox(page, 'tripwire-root', '.stated-row')).toBeGreaterThanOrEqual(42);
    // What a page states is never a finding.
    await expect(p.rows.filter({ hasText: 'Arrives' })).toHaveCount(0);
  });

  test('checkout: "Final sale: no returns" makes the row a note', async ({ page, worker }) => {
    await page.goto(`${SHOP}/checkout.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const row = panel(page).briefRow('delivery');
    await expect(row).toHaveAttribute('data-state', 'note');
    await expect(row.locator('.b-line')).toContainText('No returns');
  });

  test('a page that is not a shop has no Delivery row; switched off, a shop has none', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/tracking.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(panel(page).briefRow('delivery')).toHaveCount(0);
    await worker.evaluate(() => chrome.storage.local.set({ checksOff: ['delivery'] }));
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(panel(page).briefRow('delivery')).toHaveCount(0);
    await openMore(page);
    await expect(panel(page).root.locator('details[data-sec="delivery"]')).toBeHidden();
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
  });
});

// [Ember, 8 Dec 2026] Sir's order: a click opens Tripwire as its capsule; the capsule
// moves by mouse, opens to the whole panel, and is found where it was left.
test.describe('the capsule', () => {
  test('a click opens the capsule; it is dragged, opened, shrunk and kept in its place', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker, { capsule: true });
    const p = panel(page);
    const pill = p.root.locator('.pill');
    const box = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
      const b = await pill.boundingBox();
      if (!b) throw new Error('no capsule');
      return b;
    };
    await expect(p.dialog).toHaveClass(/mini/);
    await expect(pill.locator('.p-score')).toHaveText(/^\d+$/, { timeout: 30_000 });
    await expect(pill.locator('.p-open')).toBeVisible();
    await expect(page.locator('[data-tripwire]')).toHaveCount(0); // no markers while small
    await page.waitForTimeout(700);
    const a = await box();
    expect(a.height).toBeGreaterThanOrEqual(44);
    expect(Math.round(a.x + a.width)).toBe(1280 - 16);

    // Dragged far past the bottom-left corner: it follows, and stops 8 px from the edges.
    await page.mouse.move(a.x + 20, a.y + 22);
    await page.mouse.down();
    await page.mouse.move(-300, 1200, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const b = await box();
    expect(Math.round(b.x)).toBe(8);
    expect(Math.round(b.y + b.height)).toBe(800 - 8);
    await expect(p.dialog).toHaveClass(/mini/); // the press that ended the drag opened nothing

    // A press opens the whole panel, which slides until all of it is on the screen.
    await pill.click();
    await expect(p.dialog).not.toHaveClass(/mini/);
    await page.waitForTimeout(900);
    const full = await p.dialog.boundingBox();
    if (!full) throw new Error('no panel');
    expect(full.x).toBeGreaterThanOrEqual(8);
    expect(full.y).toBeGreaterThanOrEqual(8);
    expect(full.x + full.width).toBeLessThanOrEqual(1280 - 8);
    expect(full.y + full.height).toBeLessThanOrEqual(800 - 8);

    // The header drags the open panel; a press on its buttons is still a press.
    const head = await p.root.locator('.header .name').boundingBox();
    if (!head) throw new Error('no header');
    await page.mouse.move(head.x + 4, head.y + 4);
    await page.mouse.down();
    await page.mouse.move(head.x + 304, head.y - 96, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const moved = await p.dialog.boundingBox();
    expect(Math.round((moved?.x ?? 0) - full.x)).toBe(300);
    // Upwards it goes as far as the screen allows: a tall panel stops 8 px from the top.
    expect(Math.round(moved?.y ?? 0)).toBe(Math.max(8, Math.round(full.y - 100)));

    // Shrunk, the capsule is where the panel was left; the next page finds it there too.
    await p.root.locator('.shrink').click();
    await expect(p.dialog).toHaveClass(/mini/);
    await page.waitForTimeout(900);
    const c = await box();
    expect(Math.round(c.x + c.width)).toBe(Math.round((moved?.x ?? 0) + full.width));
    await page.goto(`${SHOP}/cart.html`);
    await clickToolbar(worker, { capsule: true });
    await expect(pill.locator('.p-score')).toHaveText(/^\d+$/, { timeout: 30_000 });
    await page.waitForTimeout(700);
    const d = await box();
    expect(Math.round(d.x + d.width)).toBe(Math.round(c.x + c.width));
    expect(Math.round(d.y)).toBe(Math.round(c.y));
  });
});

// [Ember, 8 Dec 2026] The capsule by keyboard: arrows move it, Enter opens it, Escape
// closes Tripwire. The place is kept as a drag's is.
test.describe('the capsule by keyboard', () => {
  test('arrows move it inside the screen, Enter opens it, Escape closes Tripwire', async ({
    page,
    worker,
  }) => {
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker, { capsule: true });
    const p = panel(page);
    const pill = p.root.locator('.pill');
    await expect(pill.locator('.p-score')).toHaveText(/^\d+$/, { timeout: 30_000 });
    await page.waitForTimeout(700);
    const box = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
      const b = await pill.boundingBox();
      if (!b) throw new Error('no capsule');
      return b;
    };
    const settle = (): Promise<void> => page.waitForTimeout(450);
    const a = await box();
    await pill.focus();
    await page.keyboard.press('ArrowLeft');
    await settle();
    const b = await box();
    expect(Math.round(b.x - a.x)).toBe(-16);
    expect(Math.round(b.y - a.y)).toBe(0);
    await page.keyboard.press('Shift+ArrowDown');
    await settle();
    const c = await box();
    expect(Math.round(c.y - b.y)).toBe(64);
    // Held inside the screen: however often Right is pressed, it stops 8 px from the edge.
    for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
    await settle();
    const d = await box();
    expect(Math.round(d.x + d.width)).toBe(1280 - 8);
    // The place is kept for the visit, as after a drag.
    const kept = await worker.evaluate(() => chrome.storage.session.get('capsuleAt'));
    expect(kept.capsuleAt).toMatchObject({ y: expect.any(Number), x: expect.any(Number) });
    // The page did not scroll under the arrow keys.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.keyboard.press('Enter');
    await expect(p.dialog).not.toHaveClass(/mini/);
    await p.root.locator('.shrink').click();
    await expect(p.dialog).toHaveClass(/mini/);
    await pill.focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('tripwire-root')).toHaveCount(0);
  });
});

// [Ember, 8 Dec 2026] Sir's screenshot: a click on chrome://extensions left an error on
// Tripwire's card. One of the browser's own pages is not a fault: no error, a quiet sign.
test.describe('a page no extension may read', () => {
  test('a click there logs no error and the toolbar says why', async ({ page, worker }) => {
    const errors: string[] = [];
    worker.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto('chrome://version');
    const title = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs[tabs.length - 1];
      if (!tab?.id) throw new Error('no tab');
      (chrome.action.onClicked as unknown as { dispatch(t: chrome.tabs.Tab): void }).dispatch(tab);
      await new Promise((r) => setTimeout(r, 800));
      return {
        badge: await chrome.action.getBadgeText({ tabId: tab.id }),
        title: await chrome.action.getTitle({ tabId: tab.id }),
      };
    });
    expect(title.badge).toBe('–');
    expect(title.title).toContain('cannot check this page');
    expect(errors).toEqual([]);
  });
});

// [Ember, 8 Dec 2026] The streaming check, on the two Demo Stream pages.
test.describe('stream', () => {
  test('the free page: every trick found, "Before you watch", one press to each place', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await page.goto(`${SHOP}/stream-free.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    const root = p.root;
    // The two tricks, named for what was measured, each marked Measured.
    await expect(
      root.locator('.row .title', { hasText: 'Invisible layer over the player' }),
    ).toHaveCount(1);
    await expect(
      root.locator('.row .title', { hasText: 'A Play button that leads elsewhere' }),
    ).toHaveCount(2);
    await expect(root.locator('.row .src[data-src="measured"]').first()).toHaveText('Measured');
    await expect(
      root.locator('.row .note', { hasText: 'your first click goes to win-prizes.example' }),
    ).toHaveCount(1);
    // The list, headed for a page to watch, in the plan's order, capped at five.
    await expect(root.locator('#tw-todo-h')).toHaveText('Before you watch');
    await expect(root.locator('.todo:not(.find) .todo-btn')).toHaveText([
      'Your first click on the player goes elsewhere: see the layer',
      '2 buttons that say Play lead to other sites: see which',
      'Give no card for a free account: see where it asks',
      'Do not press Allow: it lets this site send adverts',
      'Adverts may open by themselves: close them, install nothing',
    ]);
    expect(await hitBox(page, 'tripwire-root', '.todo-btn')).toBeGreaterThanOrEqual(42);
    await expect(p.briefRow('site')).toHaveAttribute('data-state', 'warning');
    await expect(p.numeral).not.toHaveText('100');
    await page.screenshot({ path: `${SCREENS}/stream-free.png` });
    // One press to each place.
    const todo = root.locator('.todo:not(.find) .todo-btn');
    await todo.nth(1).click();
    await expect(page.locator('.controls a').first()).toBeInViewport();
    await todo.nth(2).click();
    await expect(page.locator('#cc')).toBeInViewport();
    await todo.nth(3).click();
    await expect(page.locator('#allow-box')).toBeInViewport();
    await todo.nth(0).click();
    await expect(page.locator('video')).toBeInViewport();
    await todo.nth(4).click();
    await expect(root.locator('details[data-sec="trackers"]')).toHaveAttribute('open', '');
    await expect(root.locator('.row.tracker .expl').first()).toHaveText(
      'Opens adverts in new windows when you click',
    );
  });

  test('the paid page: its price stated, no streaming warnings', async ({ page, worker }) => {
    await page.goto(`${SHOP}/stream-paid.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.root.locator('.row .title', { hasText: 'Invisible layer' })).toHaveCount(0);
    await expect(p.root.locator('.row .title', { hasText: 'A Play button' })).toHaveCount(0);
    await expect(p.briefRow('site')).not.toHaveAttribute('data-state', 'warning');
    await openMore(page, 'site');
    await expect(
      p.safety.filter({ hasText: 'A paid streaming service: $9.99 a month' }),
    ).toHaveCount(1);
  });

  // [Ember, 8 Dec 2026] Sir's field test: a free film page whose player is another
  // site's frame. Nothing on the page itself is a trick, and an advert opened on the
  // press. Tripwire says so beforehand, in a film page's words, and nothing of shops.
  test('the film page: an advert may open on the press, said before it; no shop wording', async ({
    page,
    worker,
    context,
  }) => {
    await context.route('https://lanternfilms.example/**', (route) =>
      route.fulfill({ path: 'fixtures/shop/stream-film.html', contentType: 'text/html' }),
    );
    await context.route('https://embed-host.example/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<body></body>' }),
    );
    await page.goto('https://lanternfilms.example/film/tidefall');
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.brief.locator('.b-label')).toHaveText(['Site', 'Trackers', 'Player']);
    await expect(p.briefRow('site')).toHaveAttribute('data-state', 'note');
    await expect(p.briefRow('site')).toContainText('A press on the player may open an advert');
    await expect(p.briefRow('pressure')).toContainText('No hidden layer or false button found');
    await expect(p.verdictLine).toHaveText(
      'A press on the player may open an advert. Look before you press play.',
    );
    await expect(p.root.locator('#tw-todo-h')).toHaveText('Before you watch');
    await expect(p.root.locator('.todo-btn:visible')).toHaveText([
      'A press on the player may open an advert: close it, install nothing',
    ]);
    await expect(p.numeral).toHaveText('92'); // (75 + 100 + 100) / 3
    const all = (await p.dialog.innerText()).toLowerCase();
    for (const word of ['pressure', 'buying', 'hurry', 'buy']) expect(all).not.toContain(word);
    await openMore(page, 'site');
    await expect(
      p.safety.filter({ hasText: 'the player belongs to another site, embed-host.example' }),
    ).toContainText('the same film is offered from 3 servers');
    await page.screenshot({ path: `${SCREENS}/stream-film.png` });
  });

  // Sir's second field test: the same kind of site's front page has no player at all,
  // and a press on a film's picture opened a casino. It is said there too.
  test("the film site's front page, no player: an advert may open, said before the press", async ({
    page,
    worker,
    context,
  }) => {
    const tiles = ['Tidefall', 'Harbour Lights', 'The Long Shore', 'Night Ferry', 'Salt Road']
      .map((t, i) => `<a href="/movie/${String(i)}">Watch ${t}</a>`)
      .join(' ');
    await context.route('https://lanternfilms.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Lantern Films - Watch Free Movies Online</title><body style="background:#111;color:#eee"><h1>What's hot?</h1><p>Watch movies online for free, without an account.</p>${tiles}</body>`,
      }),
    );
    await page.goto('https://lanternfilms.example/');
    await clickToolbar(worker);
    await waitForFinal(page);
    const p = panel(page);
    await expect(p.briefRow('site')).toContainText('A press on this page may open an advert');
    await expect(p.verdictLine).toHaveText(
      'A press on this page may open an advert. Look before you press play.',
    );
    await expect(p.root.locator('.todo-btn:visible')).toHaveText([
      'A press on this page may open an advert: close it, install nothing',
    ]);
    await expect(p.numeral).toHaveText('92');
  });

  test('switched off, the free page shows none of it; a shop page never does', async ({
    page,
    worker,
    context,
  }) => {
    await stubTrackers(context);
    await worker.evaluate(() => chrome.storage.local.set({ checksOff: ['stream'] }));
    await page.goto(`${SHOP}/stream-free.html`);
    await page.waitForLoadState('load');
    await clickToolbar(worker);
    await waitForFinal(page);
    const root = panel(page).root;
    await expect(root.locator('.row .title', { hasText: 'Invisible layer' })).toHaveCount(0);
    await expect(root.locator('.todo-btn', { hasText: 'Do not press Allow' })).toHaveCount(0);
    await worker.evaluate(() => chrome.storage.local.remove('checksOff'));
    await page.goto(`${SHOP}/product.html`);
    await clickToolbar(worker);
    await waitForFinal(page);
    await expect(root.locator('#tw-todo-h')).toHaveText('Before you buy');
  });
});
