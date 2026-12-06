// [Ember, 30 Nov 2026] Renders the toolbar and store icons from the Tripwire mark
// (a ring with a taut wire across it) with headless Chromium. Run: node scripts/make-icons.mjs
import { chromium } from '@playwright/test';

const svg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
  <rect x="4" y="4" width="120" height="120" rx="28" fill="#1c1c1e"/>
  <circle cx="64" cy="64" r="36" fill="none" stroke="#f5f5f7" stroke-width="${size <= 16 ? 11 : size <= 32 ? 9 : 8}"/>
  <path d="M18 74h30l9-14 9 14h44" fill="none" stroke="#ff453a" stroke-width="${size <= 16 ? 12 : size <= 32 ? 10 : 9}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg(size)}`);
  await page.locator('svg').screenshot({ path: `extension/icons/icon${size}.png`, omitBackground: true });
}
await browser.close();
console.log('icons written');
