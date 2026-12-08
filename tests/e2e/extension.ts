// [Ember, 30 Nov 2026] Loads the built extension into Chromium for the e2e suite.
// The test copy differs from extension/dist in two ways only: it may run on the
// Demo Shop's localhost origin (programmatic injection has no activeTab), and its
// shadow roots are open so the tests can read the panel.
import {
  test as base,
  chromium,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SHOP = 'http://localhost:4173';

function testCopy(): string {
  const dist = path.resolve('extension/dist');
  if (!fs.existsSync(path.join(dist, 'content.js'))) throw new Error('Run `npm run build` first.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripwire-ext-'));
  fs.cpSync(dist, dir, { recursive: true });
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    host_permissions: string[];
  };
  manifest.host_permissions.push(`${SHOP}/*`);
  // [Ember, 1 Dec 2026] What the shopper grants by turning on automatic scanning.
  manifest.host_permissions.push('https://*/*', 'http://*/*');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const content = path.join(dir, 'content.js');
  fs.writeFileSync(
    content,
    fs.readFileSync(content, 'utf8').replaceAll('mode: "closed"', 'mode: "open"'),
  );
  return dir;
}

interface Fixtures {
  scheme: 'light' | 'dark';
  context: BrowserContext;
  worker: Worker;
  page: Page;
}

export const test = base.extend<Fixtures>({
  scheme: ['light', { option: true }],
  context: async ({ scheme }, use) => {
    const ext = testCopy();
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      colorScheme: scheme,
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    });
    await use(context);
    await context.close();
    fs.rmSync(ext, { recursive: true, force: true });
  },
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(worker);
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
  },
});

export const expect = test.expect;

/** [Ember, 1 Dec 2026] Answers the tracker fixture's vendor tags locally, so the
 *  tests never reach Google, Meta or Hotjar. */
export async function stubTrackers(context: BrowserContext): Promise<void> {
  await context.route(
    /^https:\/\/(www\.googletagmanager\.com|connect\.facebook\.net|static\.hotjar\.com|analytics\.tiktok\.com|www\.facebook\.com\/tr|www\.google-analytics\.com|cdn\.popads\.net|a\.adsterra\.com)/,
    (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* stub */' }),
  );
}

/** What a toolbar click does: inject the content script, then ask for a scan.
 *  [Ember, 8 Dec 2026] Tripwire now opens as its capsule. Nearly every test reads the
 *  whole panel, so a click that opens Tripwire also presses the capsule, unless the test
 *  asks for the capsule itself (`capsule: true`). */
export async function clickToolbar(
  worker: Worker,
  opts: { capsule?: boolean } = {},
): Promise<void> {
  await worker.evaluate(async (capsule) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs[tabs.length - 1];
    if (tab?.id === undefined) throw new Error('no tab');
    const target = { tabId: tab.id };
    await chrome.scripting.executeScript({ target, files: ['content.js'] });
    const [was] = await chrome.scripting.executeScript({
      target,
      func: () => document.querySelector('tripwire-root') !== null,
    });
    await chrome.tabs.sendMessage(tab.id, { type: 'SCAN_REQUEST' });
    if (capsule || was?.result) return;
    await chrome.scripting.executeScript({
      target,
      func: () =>
        document
          .querySelector('tripwire-root')
          ?.shadowRoot?.querySelector<HTMLElement>('.pill')
          ?.click(),
    });
  }, opts.capsule === true);
}

export async function badgeText(worker: Worker): Promise<string> {
  return worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs[tabs.length - 1];
    return chrome.action.getBadgeText({ tabId: tab?.id });
  });
}

/** The panel, read through its (test-only open) shadow root. */
export function panel(page: Page) {
  const root = page.locator('tripwire-root');
  return {
    root,
    dialog: root.locator('.panel'),
    // [Ember, 30 Nov 2026] Findings only; deal maths rows are counted on their own.
    rows: root.locator(
      '.row:not(.deal):not(.tracker):not(.review):not(.rej):not(.timer):not(.jrow):not(.safe):not(.buyer):not(.stated-row)',
    ),
    deals: root.locator('.row.deal'),
    dealsHeader: root.locator('.deals-h'),
    // [Ember, 1 Dec 2026] After Reject, the review check, the report sheet.
    rejectRows: root.locator('.row.rej'),
    rejectHeader: root.locator('.rej-h'),
    rejectFoot: root.locator('.rej-foot'),
    reviews: root.locator('.row.review'),
    reviewsHeader: root.locator('details[data-sec="reviews"] .sec-title'),
    reviewsFoot: root.locator('.rev-foot'),
    reportButton: root.locator('.footer .report'),
    sheet: root.locator('.sheet'),
    sheetStatus: root.locator('.sheet-status'),
    reportDoc: root.locator('.doc'),
    // [Ember, 6 Dec 2026] The buyer's brief, in place of the stat strip.
    brief: root.locator('.brief-row'),
    briefRow: (key: string) => root.locator(`.brief-row[data-key="${key}"]`),
    showAll: root.locator('.all'),
    verdictLine: root.locator('.verdict-line'),
    partsChart: root.locator('.card.parts'),
    rejChart: root.locator('.card.rej-chart'),
    revChart: root.locator('.card.rev-chart'),
    calmText: root.locator('.calm p'),
    // [Ember, 1 Dec 2026] The tracker list, its heading and its cookie-banner note.
    trackers: root.locator('.row.tracker'),
    trackersHeader: root.locator('details[data-sec="trackers"] .sec-title'),
    trackersFoot: root.locator('.trk-foot'),
    numeral: root.locator('.numeral'),
    band: root.locator('.band'),
    summary: root.locator('.summary'),
    credit: root.locator('.credit'),
    live: root.locator('.sr'),
    calm: root.locator('.calm'),
    close: root.locator('.close'),
    // [Ember, 1 Dec 2026] The site and payment check, and the look-it-up links.
    safety: root.locator('.row.safe'),
    safeHeader: root.locator('details[data-sec="site"] .sec-title'),
    lookups: root.locator('.lookups a'),
  };
}

/** Waits for the final result: Granite answered and the count-up settled. */
export async function waitForFinal(page: Page): Promise<void> {
  const p = panel(page);
  await expect(p.live).toHaveText(/^Scan complete/, { timeout: 30_000 });
  await page.waitForTimeout(1800);
}

/** [Ember, 6 Dec 2026] Opens the More view; with a section's `data-sec`, opens that one. */
export async function openMore(page: Page, sec?: string): Promise<void> {
  const root = page.locator('tripwire-root');
  // Already in More (a second section is wanted): the footer's button is not there.
  if (!(await root.locator('.more-view').isVisible())) await root.locator('.more-btn').click();
  await expect(root.locator('.more-view')).toBeVisible();
  if (sec === undefined) return;
  const section = root.locator(`details[data-sec="${sec}"]`);
  if (!(await section.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await section.locator('summary').click();
    await page.waitForTimeout(320); // the body opens to its height over 260 ms
  }
}
