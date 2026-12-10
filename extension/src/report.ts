// Tripwire – the evidence pack
// [Ember, 1 Dec 2026] One button turns what Tripwire measured into a report the shopper
// can read, edit and send to a consumer body themselves. Tripwire never sends it.
//   - facts: plain sentences of what was measured, without the site's name or address;
//     the only part that goes to Granite, which writes the opening paragraph;
//   - text: the full report (site, page, time, summary, every fact, a note on what the
//     report is and is not), built on this device;
//   - html: the same, with a screenshot of the tab when one could be taken, for saving.
// Every line states what was seen. None says that a law was broken.
import type { RejectView } from './detect/consentWatch.js';
import type { Tracker, TrackerKind } from './detect/trackers.js';
import {
  CHART_CSS,
  barChart,
  columnChart,
  escapeHtml,
  secondsTick,
  starChart,
  statRow,
} from './ui/charts.js';

export interface ReportFinding {
  title: string;
  explanation: string;
  note?: string | undefined;
  /** The page's own words, as shown. Kept on the device. */
  text: string;
  proven: boolean;
}

export interface StarData {
  counts: number[];
  pct: boolean;
  average: number;
  stated: number | null;
}

export interface ReportInput {
  host: string;
  /** Origin and path only: no query string, which can carry personal tokens. */
  page: string;
  when: Date;
  findings: ReportFinding[];
  trackers: Tracker[];
  beforeConsent: boolean;
  reject: RejectView | null;
  reviews: string[];
  /** [Ember, 1 Dec 2026] Site-check warnings and cautions, one line each. They may
   *  name the site, so they stay in the report and are never sent to Granite. */
  site?: string[] | undefined;
  /** [Ember, 1 Dec 2026] For the figures and charts. */
  score?: number | null | undefined;
  band?: string | undefined;
  /** [Ember, 8 Dec 2026] Each area's score, and what a warning's hold at 79 took off. */
  areas?: { label: string; score: number }[] | undefined;
  held?: number | undefined;
  stars?: StarData | null | undefined;
}

/** [Ember, 1 Dec 2026] Fixed colour per type, matching the panel. */
const KIND_SLOT: Record<TrackerKind, number> = { ads: 1, analytics: 2, replay: 3, tags: 4 };

const KIND_WORD: Record<TrackerKind, string> = {
  replay: 'session recording',
  ads: 'advertising',
  analytics: 'analytics',
  tags: 'tag manager',
};

export const DISCLAIMER =
  'About this report: these are measurements Tripwire, a browser extension, made of this page at the time shown. ' +
  'They are not legal advice and not a finding that any law was broken. Some services may lawfully run without consent.';

const list = (items: string[]): string =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;

/** True when there is something worth putting in a report. */
export function hasReportable(input: Omit<ReportInput, 'host' | 'page' | 'when'>): boolean {
  return (
    input.findings.length > 0 ||
    input.reviews.length > 0 ||
    (input.site?.length ?? 0) > 0 ||
    (input.beforeConsent && input.trackers.some((t) => t.kind !== 'tags')) ||
    (input.reject?.state === 'done' && input.reject.trackers.length > 0)
  );
}

/** The measured facts, one sentence each, with no site name or address. */
export function reportFacts(input: ReportInput): string[] {
  const facts: string[] = [];
  for (const f of input.findings) {
    const detail = f.note ? `${f.note}.` : f.explanation;
    facts.push(`${f.title}${f.proven ? ' (measured)' : ''}: ${detail}`.replace(/\.\.$/, '.'));
  }
  const watching = input.trackers.filter((t) => t.kind !== 'tags');
  if (input.beforeConsent && watching.length > 0) {
    facts.push(
      `While the cookie banner was still waiting for an answer, the page had already loaded ${list(watching.map((t) => `${t.company} (${KIND_WORD[t.kind]})`))}.`,
    );
  }
  if (input.reject?.state === 'done') {
    facts.push(
      input.reject.trackers.length > 0
        ? `After I pressed Reject on the cookie banner, the page contacted ${list(
            input.reject.trackers.map(
              (t) =>
                `${t.company} (${KIND_WORD[t.kind]}, ${(t.afterMs / 1000).toFixed(1)} s later)`,
            ),
          )}.`
        : 'After I pressed Reject on the cookie banner, no advertising, analytics or recording service was contacted.',
    );
  }
  for (const r of input.reviews) facts.push(`Reviews: ${r}.`);
  // [Ember, 10 Dec 2026] Each sentence once: two added fees carry the same one, and
  // Granite wrote of "another item" when it read it twice.
  return [...new Set(facts)].slice(0, 15).map((f) => f.slice(0, 300));
}

/** The page's words without emoji or decoration, for quoting in a report. */
export function cleanQuote(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/** A short reference to quote in correspondence, e.g. TW-261201-1530-4F2A. */
export function reference(input: Pick<ReportInput, 'page' | 'when'>): string {
  const w = input.when;
  const two = (n: number): string => String(n).padStart(2, '0');
  let h = 0x811c9dc5;
  for (const ch of `${input.page}|${String(w.getTime())}`)
    h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  const tag = (h & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `TW-${two(w.getFullYear() % 100)}${two(w.getMonth() + 1)}${two(w.getDate())}-${two(w.getHours())}${two(w.getMinutes())}-${tag}`;
}

function stamp(when: Date): string {
  const date = when.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const time = when.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  return `${date}, ${time}`;
}

/** The whole report as plain text, ready to paste into a complaint form. */
export function reportText(input: ReportInput, summary: string): string {
  const lines: string[] = [
    `Report about ${input.host}`,
    `Page: ${input.page}`,
    `Checked: ${stamp(input.when)}`,
    `Reference: ${reference(input)}`,
    ...(typeof input.score === 'number'
      ? [`Trust score: ${String(input.score)} of 100${input.band ? ` (${input.band})` : ''}`]
      : []),
    '',
    summary,
    '',
    'What Tripwire measured',
  ];
  let n = 0;
  for (const f of input.findings) {
    n++;
    lines.push(`${String(n)}. ${f.title}${f.proven ? ' (measured)' : ''}`);
    const said = cleanQuote(f.text);
    if (said) lines.push(`   The page said: "${said}"`);
    lines.push(`   ${f.note ? `${f.note}.` : f.explanation}`.replace(/\.\.$/, '.'));
  }
  const watching = input.trackers.filter((t) => t.kind !== 'tags');
  if (watching.length > 0) {
    n++;
    lines.push(
      `${String(n)}. Trackers on the page${input.beforeConsent ? ', loaded before the cookie banner was answered' : ''}`,
    );
    for (const t of watching) lines.push(`   ${t.company}: ${KIND_WORD[t.kind]} (${t.host})`);
  }
  if (input.reject?.state === 'done') {
    n++;
    lines.push(
      `${String(n)}. After pressing Reject on the cookie banner (${stamp(new Date(input.reject.pressedAt))})`,
    );
    if (input.reject.trackers.length === 0)
      lines.push('   No advertising, analytics or recording service was contacted.');
    for (const t of input.reject.trackers) {
      lines.push(
        `   ${t.company}: ${KIND_WORD[t.kind]}, contacted ${(t.afterMs / 1000).toFixed(1)} s later (${t.host})`,
      );
    }
  }
  if (input.reviews.length > 0) {
    n++;
    lines.push(`${String(n)}. Reviews`);
    for (const r of input.reviews) lines.push(`   ${r}`);
  }
  if (input.site && input.site.length > 0) {
    n++;
    lines.push(`${String(n)}. Site check`);
    for (const r of input.site) lines.push(`   ${r}`);
  }
  lines.push('', DISCLAIMER);
  return lines.join('\n');
}

/** The report's figures, for the stat row. */
function figures(input: ReportInput): { label: string; value: string }[] {
  const watching = input.trackers.filter((t) => t.kind !== 'tags').length;
  const out: { label: string; value: string }[] = [];
  if (typeof input.score === 'number')
    out.push({ label: 'Trust score', value: String(input.score) });
  out.push({ label: 'Findings', value: String(input.findings.length) });
  out.push({ label: 'Measured', value: String(input.findings.filter((f) => f.proven).length) });
  out.push({ label: 'Trackers', value: String(watching) });
  return out;
}

const KIND_TITLE: Record<TrackerKind, string> = {
  replay: 'Session recording',
  ads: 'Advertising',
  analytics: 'Analytics',
  tags: 'Tag manager',
};

/** [Ember, 1 Dec 2026] The report as a structured document: figures, the summary,
 *  where the score went, each finding with the page's own words, the trackers, what
 *  loaded after Reject as coloured bars, the review maths, and the disclaimer. Shown in
 *  the panel's sheet and in the saved file. Every piece of text is escaped. */
export function reportBody(input: ReportInput, summary: string, byGranite: boolean): string {
  const e = escapeHtml;
  const parts: string[] = [];
  parts.push(
    `<header class="rp-head"><h1 class="rp-title">${e(input.host)}</h1>` +
      `<p class="rp-sub">Evidence report${input.band ? `, ${e(input.band.toLowerCase())}` : ''}</p>` +
      `<dl class="rp-meta"><div><dt>Page</dt><dd class="rp-url">${e(input.page)}</dd></div>` +
      `<div><dt>Checked</dt><dd>${e(stamp(input.when))}</dd></div>` +
      `<div><dt>Reference</dt><dd class="rp-mono">${e(reference(input))}</dd></div></dl></header>`,
  );
  parts.push(`<section class="rp-figures">${statRow(figures(input))}</section>`);
  parts.push(
    `<section><h2>Summary</h2><p class="rp-summary">${e(summary)}</p>` +
      `<p class="rp-credit">${byGranite ? 'Written by IBM Granite from the measured facts only.' : 'Written on this device from the measured facts.'}</p></section>`,
  );

  // [Ember, 8 Dec 2026] One bar for each area; the score is their average.
  const areas = input.areas ?? [];
  if (typeof input.score === 'number' && areas.length > 0) {
    const chart = barChart(
      areas.map((a) => ({
        label: a.label,
        value: a.score,
        shown: String(a.score),
        title: `${a.label}: ${String(a.score)} of 100`,
      })),
      'The score of each area, out of 100',
      100,
    );
    const held =
      (input.held ?? 0) > 0 ? ` A warning holds it at 79 or below (−${String(input.held)}).` : '';
    parts.push(
      `<section><h2>How the score is made</h2>${chart}<p class="ch-note">Every area Tripwire checked has a score out of 100: clear 100, a note 75, a warning 40; Pressure and Price lose points for each trick, by its type and how sure Tripwire is. The Trust Score is the average.${e(held)}</p></section>`,
    );
  }

  if (input.findings.length > 0) {
    const items = input.findings
      .map((f, i) => {
        const quote = cleanQuote(f.text);
        const detail = (f.note ? `${f.note}.` : f.explanation).replace(/\.\.$/, '.');
        return (
          `<li class="rp-finding"><div class="rp-fhead"><span class="rp-n">${String(i + 1)}</span>` +
          `<span class="rp-ftitle">${e(f.title)}</span>` +
          `<span class="rp-tag${f.proven ? ' on' : ''}">${f.proven ? 'Measured' : 'Not confirmed'}</span></div>` +
          (quote ? `<blockquote>${e(quote)}</blockquote>` : '') +
          `<p>${e(detail)}</p></li>`
        );
      })
      .join('');
    parts.push(`<section><h2>Findings</h2><ol class="rp-findings">${items}</ol></section>`);
  }

  const watching = input.trackers.filter((t) => t.kind !== 'tags');
  if (watching.length > 0) {
    const kinds = (['ads', 'analytics', 'replay'] as const)
      .map((k, i) => ({ k, n: watching.filter((t) => t.kind === k).length, slot: i + 1 }))
      .filter((x) => x.n > 0);
    const chart = columnChart(
      kinds.map(({ k, n, slot }) => ({
        label: KIND_TITLE[k],
        value: n,
        shown: String(n),
        title: `${KIND_TITLE[k]}: ${String(n)}`,
        slot,
      })),
      'Trackers by type',
      (v) => String(v),
    );
    const rows = watching
      .map(
        (t) =>
          `<li><span class="rp-who">${e(t.company)}</span><span class="rp-what">${e(KIND_TITLE[t.kind])}, ${e(t.host)}</span></li>`,
      )
      .join('');
    parts.push(
      `<section><h2>Trackers on the page</h2>${chart}<ul class="rp-list">${rows}</ul>` +
        (input.beforeConsent
          ? '<p class="ch-note">These loaded before the cookie banner was answered.</p>'
          : '') +
        '</section>',
    );
  }

  if (input.reject?.state === 'done') {
    const rj = input.reject;
    const body =
      rj.trackers.length === 0
        ? '<p>No advertising, analytics or recording service was contacted in the 8 seconds after Reject.</p>'
        : columnChart(
            rj.trackers.map((t) => ({
              label: t.company,
              value: t.afterMs / 1000,
              shown: `${(t.afterMs / 1000).toFixed(1)} s`,
              slot: KIND_SLOT[t.kind],
              title: `${t.company} (${KIND_WORD[t.kind]}): ${(t.afterMs / 1000).toFixed(1)} s after Reject, ${t.host}`,
            })),
            'Services contacted after Reject, by seconds after the click',
            secondsTick,
            (['ads', 'analytics', 'replay'] as const)
              .filter((k) => rj.trackers.some((t) => t.kind === k))
              .map((k) => ({ slot: KIND_SLOT[k], name: KIND_TITLE[k] })),
          ) +
          `<ul class="rp-list">${rj.trackers
            .map(
              (t) =>
                `<li><span class="rp-who">${e(t.company)}</span><span class="rp-what">${e(KIND_TITLE[t.kind])}, ${(t.afterMs / 1000).toFixed(1)} s after Reject</span></li>`,
            )
            .join('')}</ul>`;
    const skipped =
      rj.skipped > 0
        ? ` ${String(rj.skipped)} Google Consent Mode ping${rj.skipped === 1 ? '' : 's'} recording the refusal ${rj.skipped === 1 ? 'is' : 'are'} not counted.`
        : '';
    parts.push(
      `<section><h2>After pressing Reject</h2>${body}<p class="ch-note">Reject pressed ${e(stamp(new Date(rj.pressedAt)))}. Watched for 8 seconds.${e(skipped)}</p></section>`,
    );
  }

  if (input.reviews.length > 0 || input.stars) {
    const chart = input.stars ? starChart(input.stars) : '';
    const rows = input.reviews.map((r) => `<li><span class="rp-who">${e(r)}</span></li>`).join('');
    parts.push(
      `<section><h2>Reviews</h2>${chart}${rows ? `<ul class="rp-list">${rows}</ul>` : ''}</section>`,
    );
  }

  if (input.site && input.site.length > 0) {
    const rows = input.site.map((r) => `<li><span class="rp-who">${e(r)}</span></li>`).join('');
    parts.push(`<section><h2>Site check</h2><ul class="rp-list">${rows}</ul></section>`);
  }

  parts.push(`<footer class="rp-disclaimer">${e(DISCLAIMER)}</footer>`);
  return `<article class="rp">${parts.join('')}</article>`;
}

/** The report's look. Colours come from --rp-* properties the host defines. */
export const REPORT_CSS = `${CHART_CSS}
.rp { --ch-bar: var(--rp-bar); --ch-track: var(--rp-line); --ch-ink: var(--rp-ink); --ch-ink-2: var(--rp-ink-2); color: var(--rp-ink); }
.rp section { padding: 18px 0; border-top: 0.5px solid var(--rp-line); }
.rp h2 { margin: 0 0 12px; font-size: 1em; font-weight: 600; letter-spacing: -0.005em; }
.rp p { margin: 0; }
.rp .ch-note { margin-top: 10px; }
.rp-head { padding-bottom: 16px; }
.rp-title { margin: 0; font-size: 1.55em; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; overflow-wrap: anywhere; }
.rp-sub { margin-top: 2px !important; color: var(--rp-ink-2); }
.rp-meta { margin: 14px 0 0; display: grid; gap: 6px; }
.rp-meta > div { display: grid; grid-template-columns: 74px minmax(0, 1fr); gap: 8px; }
.rp-meta dt { color: var(--rp-ink-2); }
.rp-meta dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.rp-mono { font-family: ui-monospace, 'SF Mono', Menlo, monospace; font-size: 0.92em; letter-spacing: 0.01em; }
.rp-figures { padding: 14px 0 !important; }
.rp-summary { line-height: 1.5; }
.rp-credit { margin-top: 8px !important; color: var(--rp-ink-2); font-size: 0.92em; }
.rp-findings { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 16px; }
.rp-fhead { display: flex; align-items: center; gap: 8px; }
.rp-n { flex: none; width: 20px; height: 20px; border-radius: 50%; background: var(--rp-num); color: #fff; font-size: 11px; font-weight: 600; line-height: 20px; text-align: center; font-variant-numeric: tabular-nums; }
.rp-ftitle { flex: 1; min-width: 0; font-weight: 600; }
.rp-tag { flex: none; padding: 2px 8px; border-radius: 999px; background: var(--rp-fill); color: var(--rp-ink-2); font-size: 0.85em; font-weight: 500; }
.rp-tag.on { background: var(--rp-accent-fill); color: var(--rp-accent); }
.rp-finding blockquote { margin: 8px 0 6px 28px; padding: 2px 0 2px 10px; border-left: 2px solid var(--rp-line); color: var(--rp-ink); font-style: italic; overflow-wrap: anywhere; }
.rp-finding p { margin-left: 28px; color: var(--rp-ink-2); }
.rp-list { margin: 14px 0 0; padding: 0; list-style: none; }
.rp-list li { display: flex; flex-direction: column; gap: 1px; padding: 8px 0; border-top: 0.5px solid var(--rp-line); }
.rp-list li:first-child { border-top: 0; padding-top: 0; }
.rp-who { font-weight: 500; overflow-wrap: anywhere; }
.rp-what { color: var(--rp-ink-2); font-size: 0.92em; overflow-wrap: anywhere; }
.rp-disclaimer { padding-top: 16px; border-top: 0.5px solid var(--rp-line); color: var(--rp-ink-2); font-size: 0.88em; line-height: 1.45; }
`;

/** A self-contained page for saving: the document, and the screenshot when there is one. */
export function reportHtml(
  input: ReportInput,
  summary: string,
  byGranite: boolean,
  picture: string | null,
): string {
  const img =
    picture && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(picture)
      ? `<section class="rp-shot"><h2>The page at the time</h2><figure><img src="${picture}" alt="The page as it looked when the report was made"><figcaption>Screenshot taken by Tripwire when the report was made, with its markers on the page.</figcaption></figure></section>`
      : '';
  const body = reportBody(input, summary, byGranite).replace(
    /<footer class="rp-disclaimer">/,
    `${img}<footer class="rp-disclaimer">`,
  );
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Tripwire report: ${escapeHtml(input.host)}</title>
<style>
:root { color-scheme: light dark; --bg: #f5f5f7; --paper: #fff; --rp-ink: #1d1d1f; --rp-ink-2: #6e6e73; --rp-line: #d2d2d7;
  --rp-fill: rgba(118,118,128,.12); --rp-bar: #0a6fd8; --rp-num: #d70015; --rp-accent: #0a6fd8; --rp-accent-fill: rgba(10,111,216,.1); }
@media (prefers-color-scheme: dark) { :root { --bg: #000; --paper: #1c1c1e; --rp-ink: #f5f5f7; --rp-ink-2: #a1a1a6; --rp-line: #38383a;
  --rp-fill: rgba(118,118,128,.24); --rp-bar: #409cff; --rp-num: #ff453a; --rp-accent: #409cff; --rp-accent-fill: rgba(64,156,255,.16); } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); font: 15px/1.45 -apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
.brand { max-width: 760px; margin: 0 auto; padding: 28px 16px 12px; display: flex; justify-content: space-between; align-items: baseline; color: var(--rp-ink-2); font-size: 13px; }
.brand b { color: var(--rp-ink); font-weight: 600; letter-spacing: -0.01em; font-size: 15px; }
main { max-width: 760px; margin: 0 auto 48px; padding: 32px 40px 28px; background: var(--paper); border-radius: 16px; box-shadow: 0 0 0 0.5px var(--rp-line), 0 8px 30px rgba(0,0,0,.06); }
@media (max-width: 640px) { main { padding: 24px 16px; border-radius: 0; } }
.rp-title { font-size: 28px !important; }
figure { margin: 0; } img { display: block; width: 100%; height: auto; border-radius: 10px; box-shadow: 0 0 0 0.5px var(--rp-line); }
figcaption { margin-top: 8px; color: var(--rp-ink-2); font-size: 13px; }
${REPORT_CSS}
@media print {
  :root { --bg: #fff; --paper: #fff; --rp-ink: #000; --rp-ink-2: #444; --rp-line: #bbb; }
  @page { margin: 16mm; }
  body { font-size: 11pt; }
  .brand { padding: 0 0 8px; }
  main { box-shadow: none; padding: 0; margin: 0; max-width: none; }
  .rp section, .rp-finding, .ch-row { break-inside: avoid; }
  .rp-shot { break-before: page; }
}
</style></head>
<body><div class="brand"><b>Tripwire</b><span>Evidence report ${escapeHtml(reference(input))}</span></div><main>${body}</main></body></html>`;
}

export function reportFileName(host: string, when: Date): string {
  const day = `${String(when.getFullYear())}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
  return `tripwire-report-${host.replace(/[^a-z0-9.-]/gi, '')}-${day}.html`;
}
