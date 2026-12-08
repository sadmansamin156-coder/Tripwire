// [Ember, 8 Dec 2026] Sir's order: the policy is written from the code. This test reads
// both and fails when they part: every permission, every stored key and every outside
// address in the code is named in PRIVACY.md, nothing a buyer typed is read, and
// nothing about a site is kept unless the buyer asked.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVACY } from '../extension/src/privacyText.js';
import { checksOffFrom } from '../extension/src/settings.js';
import { buttonValue } from '../extension/src/visibility.js';
import { buildPayload } from '../extension/src/classify.js';
import { detectFakeUrgency } from '../extension/src/detect/fakeUrgency.js';
import { detectFalseScarcity } from '../extension/src/detect/falseScarcity.js';
import { detectHiddenCosts } from '../extension/src/detect/hiddenCosts.js';
import { detectObstruction } from '../extension/src/detect/obstruction.js';
import { detectConfirmshaming } from '../extension/src/detect/confirmshaming.js';
import { detectSneaking } from '../extension/src/detect/sneaking.js';
import { detectPriceBait } from '../extension/src/detect/pricing.js';
import {
  detectCartAddons,
  detectDisguisedAds,
  detectForcedContinuity,
  detectNagWall,
  detectTrickWording,
} from '../extension/src/detect/tricks.js';
import { addressesOnPage } from '../extension/src/detect/trackers.js';
import { checkSafety } from '../extension/src/siteSafety.js';

const root = join(__dirname, '..');
const policy = readFileSync(join(root, 'PRIVACY.md'), 'utf-8');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
/** The code with comments removed. */
const code = (path: string): string =>
  readFileSync(path, 'utf-8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const ext = files(join(root, 'extension', 'src'));
const all = ext.map(code).join('\n');

describe('the policy names what the code uses', () => {
  it('every permission the manifest asks for', () => {
    const m = JSON.parse(readFileSync(join(root, 'extension', 'manifest.json'), 'utf-8')) as {
      permissions: string[];
      host_permissions: string[];
      optional_host_permissions: string[];
    };
    for (const p of [...m.permissions, ...m.host_permissions, ...m.optional_host_permissions])
      expect(policy, p).toContain(`\`${p}\``);
    for (const p of m.permissions) expect(PRIVACY.uses, p).toContain(p);
  });

  it('every key the extension stores', () => {
    const prefixes = new Set(all.match(/tripwire_[a-z]+_/g));
    expect(prefixes.size).toBeGreaterThanOrEqual(8);
    for (const k of prefixes) expect(policy, k).toContain(`\`${k}\``);
    // Settings and the two session lists: every literal key written to either store.
    const written = [...all.matchAll(/storage\.(?:local|session)\.set\(\{\s*(\w+):/g)].map(
      (m) => m[1] ?? '',
    );
    const named = [...all.matchAll(/(?:FOLLOW_KEY|PAUSED_KEY|OPEN_KEY) = '(\w+)'/g)].map(
      (m) => m[1] ?? '',
    );
    for (const k of new Set([...written, ...named, 'autoOpen', 'domainAge', 'stayMinutes']))
      expect(policy, k).toContain(`\`${k}\``);
  });

  it('every address outside this computer that the proxy calls', () => {
    const proxy = files(join(root, 'proxy', 'src'))
      .map(code)
      .join('\n');
    const hosts = new Set(
      [...proxy.matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/g)].map((m) => m[1] ?? ''),
    );
    expect(hosts.size).toBeGreaterThanOrEqual(3);
    for (const h of hosts) {
      // The watsonx.ai region address is the proxy owner's own setting.
      if (h.endsWith('ml.cloud.ibm.com')) expect(policy).toContain('watsonx.ai');
      else expect(policy, h).toContain(h);
    }
  });
});

describe('nothing a buyer typed is read', () => {
  it('a field answers with nothing; a button answers with its words', () => {
    document.body.innerHTML =
      '<input id="t" type="text" value="4111 1111 1111 1111"><input id="e" type="email" value="sam@example.com">' +
      '<input id="p" type="password" value="hunter2"><input id="n" value="Sam Buyer">' +
      '<input id="s" type="submit" value="Pay now"><textarea id="a">12 Home Street</textarea>';
    for (const id of ['t', 'e', 'p', 'n', 'a'])
      expect(buttonValue(document.getElementById(id) as Element), id).toBe('');
    expect(buttonValue(document.getElementById('s') as Element)).toBe('Pay now');
  });

  // The Demo Shop's checkout, filled in as a buyer would, then read by every detector.
  it('a filled-in checkout: none of it is in what Tripwire found or would send', () => {
    const html = readFileSync(join(root, 'fixtures', 'shop', 'checkout.html'), 'utf-8');
    document.documentElement.innerHTML = html.replace(/<!doctype[^>]*>/i, '');
    const typed: Record<string, string> = {
      email: 'sam.buyer@example.com',
      fname: 'Samantha',
      lname: 'Buyerson',
      address: '12 Privet Close',
      city: 'Springfield',
      zip: 'SW1A 2AA',
      'card-num': '4111 1111 1111 1111',
      expiry: '09 / 29',
      cvv: '737',
    };
    for (const [id, value] of Object.entries(typed)) {
      const field = document.getElementById(id);
      expect(field, id).toBeInstanceOf(HTMLInputElement);
      (field as HTMLInputElement).value = value;
    }
    const found = [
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
    expect(found.length).toBeGreaterThan(0);
    const safety = checkSafety(
      document,
      { host: 'shop.example', protocol: 'https:', href: 'https://shop.example/checkout.html' },
      addressesOnPage(document),
      new Set(),
    );
    const read = JSON.stringify([
      found.map((c) => [c.text, c.context, c.evidence]),
      buildPayload(found),
      safety.notes.map((n) => [n.title, n.line]),
    ]);
    for (const value of Object.values(typed)) expect(read, value).not.toContain(value);
  });

  it('no other code reads the value of a field', () => {
    for (const f of ext) {
      if (/visibility\.ts$|options\.ts$/.test(f)) continue; // options: Tripwire's own settings form
      const c = code(f);
      expect(c, f).not.toMatch(/HTML(Input|TextArea|Select)Element\s*\?\s*\w+\.value/);
      expect(c, f).not.toMatch(/as HTML(Input|TextArea|Select)Element\)\.value/);
      expect(c, f).not.toMatch(/new FormData|\.selectionStart|document\.cookie|localStorage/);
    }
  });
});

describe('nothing about a site is kept unless the buyer asked', () => {
  it('remembering starts off', () => {
    expect(checksOffFrom({}).has('history')).toBe(true);
    expect(checksOffFrom({ remember: true }).has('history')).toBe(false);
  });

  it('only the three memory stores write a site to disk, each behind that switch', () => {
    const writers = ext.filter((f) => /storage\.local\.set\(\{\s*\[/.test(code(f)));
    expect(writers.map((f) => f.split('/').slice(-1)[0]).sort()).toEqual([
      'history.ts',
      'priceHistory.ts',
      'siteHistory.ts',
    ]);
    const content = code(join(root, 'extension', 'src', 'content.ts'));
    for (const call of ['applyHistoryCheck(', 'applyPriceHistory(', 'recordVisit(', 'readTrend('])
      expect(content, call).toMatch(
        new RegExp(`checksOff\\.has\\('history'\\)[^;]*${call.replace('(', '\\(')}`),
      );
  });
});
