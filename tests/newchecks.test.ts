// [Ember, 1 Dec 2026] Proof over days, "Reject means reject?", the review check,
// blocked pages and the evidence pack.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  compareWithHistory,
  historyNote,
  pageKey,
  type PageHistory,
} from '../extension/src/proof/history.js';
import { afterReject } from '../extension/src/detect/consentWatch.js';
import {
  REJECT_WORDS,
  ACCEPT_WORDS,
  isConsentModePing,
  pendingBanners,
} from '../extension/src/detect/trackers.js';
import { checkReviews } from '../extension/src/detect/reviews.js';
import { isBlockedPage } from '../extension/src/detect/blocked.js';
import { merge, proofNote, PATTERN_TITLES } from '../extension/src/merge.js';
import {
  cleanQuote,
  hasReportable,
  reference,
  reportBody,
  reportFacts,
  reportHtml,
  reportText,
  DISCLAIMER,
  type ReportInput,
} from '../extension/src/report.js';
import { scoreParts } from '../extension/src/merge.js';
import { barChart, columnChart, niceTicks, secondsTick } from '../extension/src/ui/charts.js';
import { isUsableSummary, plainSummary } from '../proxy/src/report.js';
import { reportUrl } from '../extension/src/proxyClient.js';
import type { Candidate, PatternId } from '../extension/src/types.js';

const shown = (): boolean => true;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

function cand(pattern: PatternId, text: string, evidence: string[] = []): Candidate {
  const el = document.createElement('span');
  el.textContent = text;
  document.body.append(el);
  return { id: 'c1', pattern, text, context: '', evidence, proof: false, heuristicScore: 0.65, el };
}

function load(file: string): void {
  const html = fs.readFileSync(file, 'utf8');
  document.documentElement.innerHTML = html.replace(/^<!DOCTYPE html>/i, '');
}

describe('proof over days', () => {
  const timer = (shownText: string): Candidate =>
    cand('fake_urgency', `Deal ends in ${shownText}`, [`countdown-pattern:${shownText}`]);

  it('proves a countdown whose deadline passed and came back with a new one', () => {
    const t1 = Date.UTC(2026, 11, 1, 9, 0, 0);
    const first = compareWithHistory([timer('00:30:00')], undefined, t1);
    expect(first.candidates[0]?.proof).toBe(false);
    // The next day, the same countdown runs again.
    const second = compareWithHistory([timer('00:45:00')], first.next, t1 + DAY);
    const c = second.candidates[0];
    expect(c?.proof).toBe(true);
    expect(c?.evidence.some((e) => e.startsWith('PROOF: deadline-passed'))).toBe(true);
    const note = proofNote(c?.evidence ?? []);
    expect(note).toMatch(/this countdown ran out at/);
    const [f] = merge(c ? [c] : [], []).findings;
    expect(f?.title).toBe('Countdown pressure');
    expect(f?.explanation).toBe(
      'This countdown ran out on an earlier visit, then started again with a new deadline.',
    );
  });

  it('does not prove a countdown that is still running towards the same deadline', () => {
    const t1 = Date.UTC(2026, 11, 1, 9, 0, 0);
    const first = compareWithHistory([timer('02:00:00')], undefined, t1);
    const second = compareWithHistory([timer('01:00:00')], first.next, t1 + HOUR);
    expect(second.candidates[0]?.proof).toBe(false);
  });

  it('ignores an ambiguous "04:12" (hours or minutes)', () => {
    const t1 = Date.UTC(2026, 11, 1, 9, 0, 0);
    const first = compareWithHistory([timer('04:12')], undefined, t1);
    expect(first.next.countdowns).toEqual({});
  });

  it('notes the same stock claim on different days, without calling it proof', () => {
    const t1 = Date.UTC(2026, 11, 1, 9, 0, 0);
    let h: PageHistory | undefined;
    for (let d = 0; d < 3; d++) {
      const r = compareWithHistory(
        [cand('false_scarcity', 'Only 2 left in stock')],
        h,
        t1 + d * DAY,
      );
      h = r.next;
      if (d === 2) {
        const c = r.candidates[0];
        expect(c?.proof).toBe(false);
        expect(c?.heuristicScore).toBe(0.85);
        const e = c?.evidence.find((x) => x.startsWith('same-claim-over-days'));
        expect(e).toBeDefined();
        expect(historyNote(e ?? '')).toMatch(/^Said 2 on 3 different days since/);
      }
    }
  });

  it('does not count two visits on the same day', () => {
    const t1 = Date.UTC(2026, 11, 1, 9, 0, 0);
    const a = compareWithHistory([cand('false_scarcity', 'Only 2 left')], undefined, t1);
    const b = compareWithHistory([cand('false_scarcity', 'Only 2 left')], a.next, t1 + 2 * HOUR);
    expect(b.candidates[0]?.heuristicScore).toBe(0.65);
  });

  it('keys pages without their query string', () => {
    expect(pageKey('https://shop.test/p/candle?utm_source=x#top')).toBe(
      'tripwire_history_https://shop.test/p/candle',
    );
  });
});

describe('Reject means reject?', () => {
  it.each([
    'Reject all',
    'Reject',
    'Decline',
    'I decline',
    'Only necessary',
    'Essential cookies only',
    'Choose essential',
    'Use necessary cookies only',
    'Continue without accepting',
    'Reject non-essential',
  ])('reads "%s" as a refusal', (label) => {
    expect(REJECT_WORDS.test(label)).toBe(true);
  });

  it.each(['Accept all', 'Accept cookies', 'OK', 'Manage cookie settings', 'Set preferences'])(
    'does not read "%s" as a refusal',
    (label) => {
      expect(REJECT_WORDS.test(label)).toBe(false);
    },
  );

  it('"Accept all" is an accept', () => {
    expect(ACCEPT_WORDS.test('Accept all')).toBe(true);
  });

  it('lists what loaded after the click, with how long after', () => {
    const entries = [
      { name: 'https://connect.facebook.net/en_US/fbevents.js', startTime: 100 }, // before the click
      { name: 'https://www.googletagmanager.com/gtm.js?id=GTM-1', startTime: 1200 }, // a tag manager
      { name: 'https://analytics.tiktok.com/i18n/pixel/events.js', startTime: 1300 },
      { name: 'https://www.facebook.com/tr?id=0&ev=PageView', startTime: 1500 },
      { name: 'https://www.google-analytics.com/g/collect?v=2&gcs=G100', startTime: 1600 }, // consent-mode ping
    ];
    const r = afterReject(entries, 1000, 'shop.test');
    expect(r.trackers.map((t) => [t.company, t.afterMs])).toEqual([
      ['TikTok', 300],
      ['Meta', 500],
    ]);
    expect(r.skipped).toBe(1);
  });

  it('only gcs=G100 (everything refused) counts as a declared refusal', () => {
    expect(isConsentModePing('https://www.google-analytics.com/g/collect?v=2&gcs=G100')).toBe(true);
    expect(isConsentModePing('https://www.google-analytics.com/g/collect?v=2&gcs=G111')).toBe(
      false,
    );
    expect(isConsentModePing('https://www.google-analytics.com/g/collect?v=2&gcs=G110')).toBe(
      false,
    );
  });

  it('finds the banner in the tracked fixture', () => {
    load('fixtures/shop/tracking.html');
    expect(pendingBanners(document, shown)).toHaveLength(1);
  });
});

describe('the review check (fixtures/shop/reviews.html)', () => {
  it('reports every measured fact, and nothing called fake', () => {
    load('fixtures/shop/reviews.html');
    const r = checkReviews(document, shown);
    const titles = r.notes.map((n) => n.title);
    expect(titles).toEqual([
      'Says 4.8 stars; its own breakdown averages 3.2',
      'Says 1,284 reviews; the breakdown adds up to 870',
      '2 reviews share word-for-word the same text',
      '5 of 8 reviews shown are dated 3 Nov 2026',
      'Reviews sorted by "Highest rating" by default',
      '1 review says the product was given free',
    ]);
    expect(r.notes.map((n) => n.els.length)).toEqual([1, 1, 2, 5, 1, 1]);
    expect(JSON.stringify(r.notes)).not.toMatch(/\bfake\b/i);
    expect(r.source).toBeNull();
  });

  it('leaves an honest review section alone', () => {
    document.body.innerHTML = `
      <div><p>4.0 out of 5</p><p>Based on 10 reviews</p>
      <ul><li><span>5 stars</span><span>4</span></li><li><span>4 stars</span><span>3</span></li>
      <li><span>3 stars</span><span>1</span></li><li><span>2 stars</span><span>1</span></li><li><span>1 star</span><span>1</span></li></ul></div>
      <select aria-label="Sort reviews"><option selected>Most recent</option><option>Highest rating</option></select>
      <div class="review-item"><span class="review-author">A</span><p class="review-body">Good candle, burns well and smells nice in the evening.</p></div>`;
    expect(checkReviews(document, shown).notes).toEqual([]);
  });

  it('does not take a slider clone for a copy', () => {
    document.body.innerHTML = `
      <div class="review-item"><span class="review-author">A</span><p class="review-body">The same lovely words appear in this review, honestly written.</p></div>
      <div class="review-item slick-cloned"><span class="review-author">A</span><p class="review-body">The same lovely words appear in this review, honestly written.</p></div>`;
    expect(checkReviews(document, shown).notes).toEqual([]);
  });

  it('names a review platform it recognises', () => {
    document.body.innerHTML =
      '<div class="jdgm-widget"><div class="review-item"><p class="review-body">Fine.</p></div></div>';
    expect(checkReviews(document, shown).source).toBe('Judge.me');
  });
});

describe('blocked pages', () => {
  it('knows the fixture block page', () => {
    load('fixtures/shop/blocked.html');
    expect(isBlockedPage(document)).toBe(true);
  });

  it.each([
    [
      'Sorry, your access to this site is not possible at this time. This request was blocked by our security service.',
    ],
    ['Verify you are human by completing the action below.'],
  ])('knows "%s"', (text) => {
    document.title = 'Shop';
    document.body.innerHTML = `<p>${text}</p><script>var big = "${'x'.repeat(5000)}";</script>`;
    expect(isBlockedPage(document)).toBe(true);
  });

  it('leaves a shop page that mentions a 404 alone', () => {
    load('fixtures/shop/reviews.html');
    document.body.insertAdjacentHTML(
      'beforeend',
      `<p>Returns: if the page not found, contact us.</p>${'<p>Lots of real shop text here.</p>'.repeat(120)}`,
    );
    expect(isBlockedPage(document)).toBe(false);
  });
});

describe('the evidence pack', () => {
  const input = (): ReportInput => ({
    host: 'shop.test',
    page: 'https://shop.test/p/candle',
    when: new Date(Date.UTC(2026, 11, 1, 15, 30)),
    findings: [
      {
        title: 'Countdown pressure',
        explanation: 'x',
        note: 'Timer went from 0:10 back up to 14:59 after a reload',
        text: 'Deal ends in 14:59',
        proven: true,
      },
    ],
    trackers: [{ id: 't0', company: 'Meta', kind: 'ads', host: 'connect.facebook.net' }],
    beforeConsent: true,
    reject: {
      state: 'done',
      trackers: [
        { id: 't1', company: 'TikTok', kind: 'ads', host: 'analytics.tiktok.com', afterMs: 300 },
      ],
      skipped: 1,
      pressedAt: Date.UTC(2026, 11, 1, 15, 29),
    },
    reviews: ['Says 4.8 stars; its own breakdown averages 3.2'],
  });

  it('sends Granite facts with no site name or address', () => {
    const facts = reportFacts(input());
    expect(facts).toEqual([
      'Countdown pressure (measured): Timer went from 0:10 back up to 14:59 after a reload.',
      'While the cookie banner was still waiting for an answer, the page had already loaded Meta (advertising).',
      'After I pressed Reject on the cookie banner, the page contacted TikTok (advertising, 0.3 s later).',
      'Reviews: Says 4.8 stars; its own breakdown averages 3.2.',
    ]);
    expect(facts.join(' ')).not.toMatch(/shop\.test|https?:/);
  });

  it('writes the full report with the page, the time and the disclaimer', () => {
    const text = reportText(input(), 'I visited the website.');
    expect(text).toMatch(
      /^Report about shop\.test\nPage: https:\/\/shop\.test\/p\/candle\nChecked: /,
    );
    expect(text).toContain('The page said: "Deal ends in 14:59"');
    expect(text).toContain('TikTok: advertising, contacted 0.3 s later (analytics.tiktok.com)');
    expect(text.endsWith(DISCLAIMER)).toBe(true);
    expect(text).not.toMatch(/\b(illegal|unlawful|breach|fraud|scam)\b/i);
  });

  it('escapes the report page and only embeds a real screenshot', () => {
    const evil = {
      ...input(),
      host: '<img src=x onerror=alert(1)>',
      findings: [{ ...input().findings[0]!, text: '<script>alert(1)</script>' }],
    };
    const html = reportHtml(evil, '<b>hi</b>', true, 'javascript:alert(1)');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>hi');
    expect(html).not.toMatch(/<img /);
    expect(reportHtml(input(), 'x', false, 'data:image/jpeg;base64,AAAA')).toContain(
      '<img src="data:image/jpeg;base64,AAAA"',
    );
    expect(html).toContain("default-src 'none'");
  });

  it('lays the report out with figures, charts and the measured status', () => {
    const body = reportBody(
      {
        ...input(),
        score: 62,
        band: 'Some pressure',
        findings: [{ ...input().findings[0]!, points: 15 }],
      },
      'I visited the website.',
      true,
    );
    expect(body).toContain('Trust score');
    expect(body).toContain('Where the score went');
    expect(body).toContain('−15');
    expect(body).toContain('>Measured<');
    expect(body).toContain('After pressing Reject');
    expect(body).toContain('class="ch-col"');
    expect(body).toContain('Written by IBM Granite');
    expect(body).toContain(DISCLAIMER);
  });

  it('quotes the page without emoji and gives a stable reference', () => {
    expect(cleanQuote('⏰ Sale ends in — hurry!  14:59 🔥')).toBe('Sale ends in — hurry! 14:59');
    const r = reference(input());
    expect(r).toMatch(/^TW-\d{6}-\d{4}-[0-9A-F]{4}$/);
    expect(reference(input())).toBe(r);
  });

  it('charts escape their labels and keep bars inside the track', () => {
    const html = barChart(
      [
        { label: '<b>x</b>', value: 5, shown: '5', title: '"q"' },
        { label: 'y', value: 10, shown: '10', title: 'y' },
      ],
      'L',
    );
    expect(html).not.toContain('<b>x');
    expect(html).toContain('width:50.0%');
    expect(html).toContain('width:100.0%');
    const cc = columnChart(
      [
        { label: '<i>A</i>', value: 0.3, shown: '0.3 s', title: 'a', slot: 2 },
        { label: 'B', value: 0.1, shown: '0.1 s', title: 'b', slot: 1 },
      ],
      'T',
      secondsTick,
      [
        { slot: 1, name: 'Advertising' },
        { slot: 2, name: 'Analytics' },
      ],
    );
    expect(cc).not.toContain('<i>A');
    expect(cc).toContain('ch-cb ch-s2'); // colour follows the type, not the row
    expect(cc).toContain('height:100.0%'); // 0.3 s tops a 0 to 0.3 s axis
    expect(cc).toContain('<i>0.3 s</i>');
    expect(cc.indexOf('Advertising')).toBeLessThan(cc.indexOf('Analytics'));
    expect(niceTicks(0.3)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(1, true)).toEqual([0, 1]); // counts never tick at 0.25
    expect(niceTicks(0)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('has something to report only when there is', () => {
    expect(
      hasReportable({
        findings: [],
        trackers: [],
        beforeConsent: false,
        reject: null,
        reviews: [],
      }),
    ).toBe(false);
    expect(hasReportable({ ...input(), findings: [], reviews: [], reject: null })).toBe(true); // trackers before consent
  });

  it('accepts a plain Granite summary and refuses legal conclusions or new numbers', () => {
    const facts = reportFacts(input());
    expect(
      isUsableSummary(
        'I visited the website and a countdown went back up to 14:59 after a reload. After I pressed Reject, TikTok was contacted 0.3 s later.',
        facts,
      ),
    ).toBe(true);
    expect(
      isUsableSummary(
        'I visited the website, which illegally tracked me after I pressed Reject on the banner there.',
        facts,
      ),
    ).toBe(false);
    expect(
      isUsableSummary(
        'I visited the website and saw a countdown restart 12 times after a reload, then more.',
        facts,
      ),
    ).toBe(false);
    expect(isUsableSummary(plainSummary(facts), facts)).toBe(true);
  });

  it('splits the lost points between findings so they add up', () => {
    const f = (id: string, pattern: 'fake_urgency' | 'false_scarcity', confidence: number) =>
      ({
        id,
        pattern,
        title: id,
        explanation: '',
        confidence,
        band: confidence >= 0.8 ? 'high' : 'medium',
        el: document.body,
      }) as const;
    const findings = [
      f('a', 'fake_urgency', 0.75),
      f('b', 'false_scarcity', 0.75),
      f('c', 'false_scarcity', 0.75),
    ];
    const { parts, capped } = scoreParts([...findings], 73);
    expect(parts.reduce((n, p) => n + p.points, 0)).toBe(100 - 74);
    expect(capped).toBe(1);
    expect(scoreParts([f('h', 'fake_urgency', 0.95)], 79).capped).toBe(7);
  });

  it('finds the report address beside the classify one', () => {
    expect(reportUrl('http://localhost:3001/classify')).toBe('http://localhost:3001/report');
    expect(reportUrl('https://proxy.example/api')).toBe('https://proxy.example/api/report');
  });
});

describe('wording', () => {
  it('titles say what was seen', () => {
    expect(Object.values(PATTERN_TITLES).join(' ')).not.toMatch(/\bfake\b/i);
  });
});
