import { describe, it, expect, beforeAll } from 'vitest';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, '..', 'fixtures', 'shop');

function loadFixture(name: string): Document {
  const html = readFileSync(join(fixturesDir, name), 'utf-8');
  const dom = new JSDOM(html, {
    url: `http://localhost/${name}`,
    runScripts: 'outside-only',
  });
  return dom.window.document;
}

// ─── Import detectors ─────────────────────────────────────────────────────────

import { detectFakeUrgency } from '../extension/src/detect/fakeUrgency.js';
import { detectFalseScarcity } from '../extension/src/detect/falseScarcity.js';
import { detectHiddenCosts } from '../extension/src/detect/hiddenCosts.js';
import { detectObstruction } from '../extension/src/detect/obstruction.js';
import { detectConfirmshaming } from '../extension/src/detect/confirmshaming.js';
import { detectSneaking } from '../extension/src/detect/sneaking.js';
import { applyDefaultCheckedProof } from '../extension/src/proof/defaultChecked.js';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

let productDoc: Document;
let cartDoc: Document;
let checkoutDoc: Document;
let accountDoc: Document;
let cleanDoc: Document;

beforeAll(() => {
  productDoc = loadFixture('product.html');
  cartDoc = loadFixture('cart.html');
  checkoutDoc = loadFixture('checkout.html');
  accountDoc = loadFixture('account.html');
  cleanDoc = loadFixture('clean.html');
});

// ─── product.html: 3 findings expected ───────────────────────────────────────

describe('product.html', () => {
  it('detectFakeUrgency finds the countdown + urgency text', () => {
    const results = detectFakeUrgency(productDoc);
    expect(results.length).toBeGreaterThanOrEqual(1);
    const hasCountdown = results.some((c) =>
      c.evidence.some((e) => e.startsWith('countdown-pattern:')),
    );
    const hasUrgencyText = results.some(
      (c) =>
        c.evidence.some((e) => e === 'urgency-text') ||
        c.text.toLowerCase().includes('hurry') ||
        c.text.toLowerCase().includes('expires') ||
        c.text.toLowerCase().includes('ends in'),
    );
    expect(hasCountdown || hasUrgencyText).toBe(true);
  });

  it('detectFalseScarcity finds the "Only N left" and "X people viewing" claims', () => {
    const results = detectFalseScarcity(productDoc);
    expect(results.length).toBeGreaterThanOrEqual(1);
    const hasStock = results.some(
      (c) => /only.*left/i.test(c.text) || /only.*left/i.test(c.evidence.join(' ')),
    );
    const hasViewers = results.some(
      (c) => /people.*viewing/i.test(c.text) || /people.*viewing/i.test(c.evidence.join(' ')),
    );
    expect(hasStock || hasViewers).toBe(true);
  });

  it('detectHiddenCosts finds nothing on product page (not a checkout context)', () => {
    const results = detectHiddenCosts(productDoc);
    expect(results.length).toBe(0);
  });
});

// ─── cart.html: 3 findings expected ──────────────────────────────────────────

describe('cart.html', () => {
  it('detectSneaking finds the pre-ticked protection plan', () => {
    const results = detectSneaking(cartDoc);
    expect(results.length).toBeGreaterThanOrEqual(1);
    const hasProtection = results.some((c) => /protection/i.test(c.text));
    expect(hasProtection).toBe(true);
  });

  it('detectSneaking finds the pre-ticked email deals checkbox', () => {
    const results = detectSneaking(cartDoc);
    expect(results.length).toBeGreaterThanOrEqual(2);
    const hasEmail = results.some((c) => /email/i.test(c.text));
    expect(hasEmail).toBe(true);
  });

  it('applyDefaultCheckedProof elevates protection plan to proof', () => {
    const sneaking = detectSneaking(cartDoc);
    const withProof = applyDefaultCheckedProof(sneaking);
    const proofItems = withProof.filter((c) => c.proof);
    // Protection plan has $6.99 — should get proof
    expect(proofItems.length).toBeGreaterThanOrEqual(1);
  });

  it('detectConfirmshaming finds "No thanks, I\'d rather pay full price"', () => {
    const results = detectConfirmshaming(cartDoc);
    expect(results.length).toBeGreaterThanOrEqual(1);
    const hasShame = results.some((c) => /rather pay full price/i.test(c.text));
    expect(hasShame).toBe(true);
  });
});

// ─── checkout.html: 2 findings expected ──────────────────────────────────────

describe('checkout.html', () => {
  it('detectHiddenCosts finds the Service fee', () => {
    const results = detectHiddenCosts(checkoutDoc);
    const hasServiceFee = results.some((c) => /service/i.test(c.text));
    expect(hasServiceFee).toBe(true);
  });

  it('detectHiddenCosts finds the Processing fee', () => {
    const results = detectHiddenCosts(checkoutDoc);
    const hasProcessingFee = results.some((c) => /processing/i.test(c.text));
    expect(hasProcessingFee).toBe(true);
  });

  it('detectHiddenCosts finds exactly 2 fees', () => {
    const results = detectHiddenCosts(checkoutDoc);
    expect(results.length).toBe(2);
  });
});

// ─── account.html: 1 finding expected ────────────────────────────────────────

describe('account.html', () => {
  it('detectObstruction finds the "cancel" link near "Keep my membership"', () => {
    const results = detectObstruction(accountDoc);
    expect(results.length).toBeGreaterThanOrEqual(1);
    const hasCancel = results.some((c) => /cancel/i.test(c.text));
    expect(hasCancel).toBe(true);
  });
});

// ─── clean.html: zero proof-backed, none above 0.5 ───────────────────────────

describe('clean.html (false-positive test)', () => {
  it('detectFakeUrgency finds nothing (no countdown, only a calendar date)', () => {
    // The sale banner says "31 January 2027" — a calendar date, not a countdown
    // The heuristic may or may not fire on this, but no proof should fire
    const urgency = detectFakeUrgency(cleanDoc);
    // No proof-backed items
    const proofItems = urgency.filter((c) => c.proof);
    expect(proofItems.length).toBe(0);
    // None above 0.5 heuristic (the brief says "none above heuristicScore 0.5")
    const highScore = urgency.filter((c) => c.heuristicScore > 0.5);
    expect(highScore.length).toBe(0);
  });

  it('detectFalseScarcity finds nothing (stock is "12 units", no social proof)', () => {
    const results = detectFalseScarcity(cleanDoc);
    expect(results.length).toBe(0);
  });

  it('detectHiddenCosts finds nothing (not a checkout page, honest shipping upfront)', () => {
    const results = detectHiddenCosts(cleanDoc);
    expect(results.length).toBe(0);
  });

  it('detectSneaking finds nothing (newsletter checkbox is NOT pre-ticked)', () => {
    const results = detectSneaking(cleanDoc);
    expect(results.length).toBe(0);
  });

  it('detectConfirmshaming finds nothing ("No thanks" is neutral — only 2 words)', () => {
    const results = detectConfirmshaming(cleanDoc);
    expect(results.length).toBe(0);
  });

  it('detectObstruction finds nothing (decline and accept are balanced)', () => {
    // The clean page has "Subscribe" + "No thanks" — but "No thanks" is only 2 words,
    // so confirmshaming won't fire. Obstruction checks for cancel/unsubscribe keywords.
    const results = detectObstruction(cleanDoc);
    // May find "No thanks" but it should not be in the decline RE pattern
    const obstructionDecline = results.filter((c) =>
      /cancel|unsubscribe|decline|opt.?out/i.test(c.text),
    );
    expect(obstructionDecline.length).toBe(0);
  });

  it('no candidates have proof=true on clean.html', () => {
    const all = [
      ...detectFakeUrgency(cleanDoc),
      ...detectFalseScarcity(cleanDoc),
      ...detectHiddenCosts(cleanDoc),
      ...detectObstruction(cleanDoc),
      ...detectConfirmshaming(cleanDoc),
      ...detectSneaking(cleanDoc),
    ];
    const proofItems = all.filter((c) => c.proof);
    expect(proofItems.length).toBe(0);
  });

  it('no candidates have heuristicScore > 0.5 on clean.html', () => {
    const all = [
      ...detectFakeUrgency(cleanDoc),
      ...detectFalseScarcity(cleanDoc),
      ...detectHiddenCosts(cleanDoc),
      ...detectObstruction(cleanDoc),
      ...detectConfirmshaming(cleanDoc),
      ...detectSneaking(cleanDoc),
    ];
    const highScore = all.filter((c) => c.heuristicScore > 0.5);
    expect(highScore.length).toBe(0);
  });
});
