// [Ember, 1 Dec 2026] Extension self-security and speed (Sir's order, 1 Dec 2026):
// the extension asks for no more than it needs, runs no code it did not ship, talks
// only to its own proxy, installs only checked packages, and does its local work fast.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { detectFakeUrgency } from '../extension/src/detect/fakeUrgency.js';
import { detectFalseScarcity } from '../extension/src/detect/falseScarcity.js';
import { detectHiddenCosts } from '../extension/src/detect/hiddenCosts.js';
import { detectObstruction } from '../extension/src/detect/obstruction.js';
import { detectConfirmshaming } from '../extension/src/detect/confirmshaming.js';
import { detectSneaking } from '../extension/src/detect/sneaking.js';
import { detectPriceBait, findDeals } from '../extension/src/detect/pricing.js';
import {
  detectCartAddons,
  detectDisguisedAds,
  detectForcedContinuity,
  detectNagWall,
  detectTrickWording,
} from '../extension/src/detect/tricks.js';
import { addressesOnPage, findTrackers } from '../extension/src/detect/trackers.js';
import { checkReviews } from '../extension/src/detect/reviews.js';
import { checkSafety } from '../extension/src/siteSafety.js';

const root = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

/** The code with comments removed, so a word in a comment is not taken for a call. */
function code(path: string): string {
  return readFileSync(path, 'utf-8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

describe('permissions', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'extension', 'manifest.json'), 'utf-8')) as {
    permissions: string[];
    host_permissions: string[];
    optional_host_permissions?: string[];
    content_scripts?: unknown;
    content_security_policy: { extension_pages: string };
    externally_connectable?: unknown;
    web_accessible_resources?: unknown;
  };

  it('asks only for what it uses', () => {
    expect([...manifest.permissions].sort()).toEqual(['activeTab', 'scripting', 'storage']);
    expect(manifest.host_permissions).toEqual(['http://localhost:3001/*']);
  });

  it('reads no traffic, cookies, history or tabs, and runs on no page by default', () => {
    const asked = JSON.stringify(manifest);
    for (const p of [
      'webRequest',
      'cookies',
      'history',
      'tabs',
      'downloads',
      'clipboardRead',
      '<all_urls>',
      'debugger',
      'management',
    ])
      expect(asked).not.toContain(`"${p}"`);
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.externally_connectable).toBeUndefined();
    expect(manifest.web_accessible_resources).toBeUndefined();
  });

  it('runs only its own scripts', () => {
    expect(manifest.content_security_policy.extension_pages).toBe(
      "script-src 'self'; object-src 'self'",
    );
  });
});

describe('code', () => {
  const src = [
    ...files(join(root, 'extension', 'src')),
    ...files(join(root, 'proxy', 'src')),
  ].filter((f) => f.endsWith('.ts'));

  it('never evaluates text as code', () => {
    for (const f of src) {
      const c = code(f);
      expect(c, f).not.toMatch(
        /\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*['"`]|setInterval\s*\(\s*['"`]/,
      );
    }
  });

  it('talks to the network only through the proxy client', () => {
    const ext = src.filter((f) => f.includes(join('extension', 'src')));
    for (const f of ext) {
      if (f.endsWith('proxyClient.ts')) continue;
      const c = code(f);
      expect(c, f).not.toMatch(/\bfetch\b|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
    }
  });

  it('fetches no rules or code from the web', () => {
    for (const f of src)
      expect(code(f), f).not.toMatch(/\bimportScripts\s*\(|\bimport\s*\(\s*['"`]https?:/);
  });

  it('ships no eval in the built bundle either', () => {
    const dist = join(root, 'extension', 'dist');
    if (!existsSync(dist)) return;
    for (const f of files(dist).filter((p) => p.endsWith('.js'))) {
      // The inline source map holds the sources as text: check the code only.
      const js = readFileSync(f, 'utf-8').replace(/\/\/# sourceMappingURL=.*$/m, '');
      expect(js, f).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
    }
  });
});

describe('supply chain', () => {
  it('installs only checked packages from the npm registry', () => {
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf-8')) as {
      lockfileVersion: number;
      packages: Record<string, { resolved?: string; integrity?: string; link?: boolean }>;
    };
    expect(lock.lockfileVersion).toBeGreaterThanOrEqual(2);
    const entries = Object.entries(lock.packages).filter(([path, p]) => path !== '' && !p.link);
    expect(entries.length).toBeGreaterThan(50);
    for (const [path, p] of entries) {
      expect(p.resolved, path).toMatch(/^https:\/\/registry\.npmjs\.org\//);
      expect(p.integrity, path).toMatch(/^sha512-/);
    }
  });
});

describe('speed', () => {
  // jsdom is several times slower than Chrome, so a budget met here is met in the browser.
  it.each(['checkout.html', 'product.html', 'deals.html', 'reviews.html', 'market.html'])(
    'reads %s on this device in under 150 ms',
    (name) => {
      const html = readFileSync(join(root, 'fixtures', 'shop', name), 'utf-8');
      document.documentElement.innerHTML = html.replace(/<!doctype[^>]*>/i, '');
      const run = (): number => {
        const t = performance.now();
        const raw = [
          ...detectFakeUrgency(document),
          ...detectFalseScarcity(document),
          ...detectHiddenCosts(document),
          ...detectObstruction(document),
          ...detectConfirmshaming(document),
          ...detectSneaking(document),
          ...detectPriceBait(document),
          ...detectTrickWording(document),
          ...detectForcedContinuity(document),
          ...detectDisguisedAds(document),
          ...detectNagWall(document),
          ...detectCartAddons(document),
        ];
        findDeals(document);
        const addresses = addressesOnPage(document);
        findTrackers(addresses, 'shop.example');
        checkReviews(document, () => true, addresses);
        checkSafety(
          document,
          { host: 'shop.example', protocol: 'https:', href: `https://shop.example/${name}` },
          addresses,
          new Set(),
        );
        expect(raw).toBeInstanceOf(Array);
        return performance.now() - t;
      };
      run(); // warm up: the first pass compiles the code
      const best = Math.min(run(), run(), run());
      expect(best).toBeLessThan(150);
    },
  );
});
