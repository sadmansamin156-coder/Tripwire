// Bob, Phase 0: the shell. Ember, 30 Nov 2026: wired for Phase 4 — the Demo Shop
// and the proxy (mock Granite) start with the suite; the extension loads in
// Chromium (the headless shell cannot load extensions).
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1, // one browser, one proxy on :3001
  reporter: [['list']],
  use: {
    viewport: { width: 1280, height: 800 },
  },
  webServer: [
    {
      command: 'node tests/e2e/serve.mjs',
      port: 4173,
      reuseExistingServer: false,
    },
    {
      command: 'node scripts/build-proxy.mjs && node proxy/dist/server.js',
      port: 3001,
      reuseExistingServer: false,
      env: { GRANITE_BACKEND: 'mock', PUBLIC_RECORDS: 'off', PORT: '3001', TRIPWIRE_EXTENSION_ID: 'imaapgefbdbjbkedeilpafodfgkigcag' },
    },
  ],
});
