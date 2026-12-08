// Tripwire – charts.ts
// [Ember, 1 Dec 2026] The few charts Tripwire draws, as HTML strings shared by the
// panel, the report sheet and the saved report. Every one is a single series in one
// hue (no legend needed; the section title names it), thin 8px bars with rounded data
// ends on a quiet track, values in text ink beside the marks, and a hover title on
// every mark. Every piece of text is escaped: some of it comes from the page.
//
// Colours come from four custom properties the host page defines:
//   --ch-bar (the one data hue), --ch-track, --ch-ink, --ch-ink-2.

export const escapeHtml = (t: string): string =>
  t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const CHART_CSS = `
.ch { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; }
.ch-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 10px; row-gap: 5px; align-items: baseline; }
.ch-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ch-ink); }
.ch-value { color: var(--ch-ink); font-weight: 600; font-variant-numeric: tabular-nums; text-align: right; }
.ch-track { grid-column: 1 / -1; position: relative; height: 8px; border-radius: 4px; background: var(--ch-track); }
.ch-bar { position: absolute; inset: 0 auto 0 0; min-width: 8px; border-radius: 4px; background: var(--ch-bar); }
.ch-note { margin: 10px 0 0; color: var(--ch-ink-2); font-size: 0.92em; }
.ch-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0 0 12px; padding: 0; list-style: none; color: var(--ch-ink-2); font-size: 0.92em; }
.ch-legend li { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.ch-key { width: 10px; height: 10px; border-radius: 3px; background: var(--k); flex: none; }
.ch-s1 { --k: #2a78d6; } .ch-s2 { --k: #eb6834; } .ch-s3 { --k: #1baf7a; } .ch-s4 { --k: #eda100; }
@media (prefers-color-scheme: dark) { .ch-s1 { --k: #3987e5; } .ch-s2 { --k: #d95926; } .ch-s3 { --k: #199e70; } .ch-s4 { --k: #c98500; } }
.ch-row .ch-bar[class*='ch-s'] { background: var(--k); }
.ch-legend + .ch-col { margin-top: 2px; }
/* [Ember, 1 Dec 2026] Column graph, after Swift Charts' BarMark with AxisMarks (dashed
   grid lines, values on the trailing edge) and SwiftPieces' ScrubChart (hovering a
   column dims the others and its value reads out above it). Columns grow from the
   baseline on a strong ease-out, 45 ms apart; Reduce Motion skips it. */
.ch-col { --plot: 132px; --gutter: 40px; }
/* [Ember, 1 Dec 2026] Headroom above the plot: a full-height column's value label sits
   here, never over the section title above the chart. */
.ch-plot { position: relative; height: var(--plot); margin: calc(1.25em + 4px) var(--gutter) 0 0; }
.ch-gl { position: absolute; left: 0; right: 0; height: 0; border-top: 1px dashed var(--ch-track); }
.ch-gl.base { border-top-style: solid; }
.ch-gl i { position: absolute; left: calc(100% + 8px); top: 0; transform: translateY(-50%); font-style: normal; white-space: nowrap; color: var(--ch-ink-2); font-size: 0.85em; font-variant-numeric: tabular-nums; }
.ch-cols { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); }
.ch-c { position: relative; height: 100%; }
.ch-cb {
  position: absolute; bottom: 0; left: 50%; width: min(30px, 62%); min-height: 3px; margin-left: calc(min(30px, 62%) / -2);
  border-radius: 5px 5px 1px 1px; background: var(--k, var(--ch-bar));
  transform-origin: 50% 100%; animation: ch-grow 620ms cubic-bezier(0.23, 1, 0.32, 1) calc(var(--i, 0) * 45ms) both;
  transition: opacity 150ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ch-cv {
  position: absolute; left: 0; right: 0; text-align: center; transform: translateY(-100%); padding-bottom: 3px;
  color: var(--ch-ink); font-weight: 600; font-size: 0.85em; font-variant-numeric: tabular-nums; white-space: nowrap;
  animation: ch-fade 260ms cubic-bezier(0.23, 1, 0.32, 1) calc(var(--i, 0) * 45ms + 300ms) both;
}
.ch-cols:hover .ch-c:not(:hover) .ch-cb { opacity: 0.35; }
.ch-cols:hover .ch-c:not(:hover) .ch-cv { opacity: 0.45; }
.ch-xl { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); margin: 6px var(--gutter) 0 0; }
.ch-xl span { min-width: 0; padding: 0 2px; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ch-ink); font-size: 0.85em; }
.ch-unit { margin: 6px 0 0; color: var(--ch-ink-2); font-size: 0.85em; }
@keyframes ch-grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@keyframes ch-fade { from { opacity: 0; transform: translateY(calc(-100% + 4px)); filter: blur(2px); } to { opacity: 1; transform: translateY(-100%); filter: blur(0); } }
@media (prefers-reduced-motion: reduce) { .ch-cb, .ch-cv { animation: none; } }
@media print { .ch-cb, .ch-cv { animation: none; } }
/* [Ember, 1 Dec 2026] Trend line (site history): one series, a 2px line drawn with a
   non-scaling stroke so the plot can stretch to the panel's width, 8px points with a
   surface ring, the latest value labelled; a mask wipes the line in (rule 5), Reduce
   Motion skips it. */
.ch-tr { --plot: 96px; --gutter: 40px; }
.ch-tr .ch-plot svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.ch-tr polyline { fill: none; stroke: var(--ch-bar); stroke-width: 2px; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke;
}
.ch-tr svg { animation: ch-wipe 700ms cubic-bezier(0.23, 1, 0.32, 1) both; }
.ch-dot { position: absolute; width: 8px; height: 8px; margin: 0 0 -4px -4px; border-radius: 50%; background: var(--ch-bar); box-shadow: 0 0 0 2px var(--ch-surface, #1c1c1e); }
.ch-dot::after { content: ''; position: absolute; inset: -8px; border-radius: 50%; }
.ch-dot.last { width: 10px; height: 10px; margin: 0 0 -5px -5px; }
.ch-dot .ch-cv { bottom: 100%; left: 50%; right: auto; transform: translate(-50%, -2px); animation: none; }
.ch-span { display: flex; justify-content: space-between; margin: 6px var(--gutter) 0 0; color: var(--ch-ink-2); font-size: 0.85em; }
@keyframes ch-wipe { from { clip-path: inset(-4px 100% -4px -4px); } to { clip-path: inset(-4px -4px -4px -4px); } }
@media (prefers-reduced-motion: reduce) { .ch-tr svg { animation: none; } }
@media print { .ch-tr svg { animation: none; } }
.ch-stat { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); margin: 0; }
.ch-stat > div { min-width: 0; padding: 0 10px; }
.ch-stat > div:first-child { padding-left: 0; }
.ch-stat > div + div { box-shadow: inset 0.5px 0 0 var(--ch-track); }
.ch-stat dt { color: var(--ch-ink-2); font-size: 0.85em; white-space: nowrap; }
.ch-stat dd { margin: 2px 0 0; color: var(--ch-ink); font-size: 1.45em; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; line-height: 1.15; }
`;

export interface Bar {
  label: string;
  value: number;
  /** The value as written beside the bar, e.g. "−15" or "310". */
  shown: string;
  /** The hover line. */
  title: string;
  /** Optional colour slot (1 to 4) when the bar stands for a type with its own colour. */
  slot?: number;
}

/** Horizontal bars, longest = full track; with `of`, a bar of that value is the full
 *  track (a score out of 100). */
export function barChart(bars: Bar[], label: string, of?: number): string {
  const max = of ?? Math.max(1, ...bars.map((b) => b.value));
  const rows = bars
    .map((b) => {
      const w = Math.max(0, Math.min(100, (b.value / max) * 100));
      return (
        `<li class="ch-row" title="${escapeHtml(b.title)}">` +
        `<span class="ch-label">${escapeHtml(b.label)}</span>` +
        `<span class="ch-value">${escapeHtml(b.shown)}</span>` +
        `<span class="ch-track" aria-hidden="true"><span class="ch-bar${b.slot ? ` ch-s${String(b.slot)}` : ''}" style="width:${w.toFixed(1)}%"></span></span></li>`
      );
    })
    .join('');
  return `<ul class="ch" role="list" aria-label="${escapeHtml(label)}">${rows}</ul>`;
}

/** Key figures in one row, divided by hairlines. */
export function statRow(stats: { label: string; value: string }[]): string {
  const cells = stats
    .map((s) => `<div><dt>${escapeHtml(s.label)}</dt><dd>${escapeHtml(s.value)}</dd></div>`)
    .join('');
  return `<dl class="ch-stat" style="--n:${String(stats.length)}">${cells}</dl>`;
}

export interface Column {
  label: string;
  value: number;
  /** The value as written above the column. */
  shown: string;
  title: string;
  /** Colour slot 1 to 4, from the series' fixed order; 0 or absent = the one data hue. */
  slot?: number;
}

/** "Nice" axis ticks from 0 up to at least `max`: steps of 1, 2, 2.5 or 5 × 10^k, about
 *  four of them, as Swift Charts' automatic AxisMarks choose. */
export function niceTicks(max: number, whole = false): number[] {
  const top = max > 0 ? max : 1;
  const raw = top / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  // Counts step in whole numbers: never a tick at 0.25 trackers.
  const step = whole ? Math.max(1, Math.ceil(nice)) : nice;
  const n = Math.max(1, Math.ceil(top / step - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** A column graph with a legend for the series present (pass `series` to show it),
 *  dashed grid lines and values on the trailing axis. `tick` writes an axis value. */
export function columnChart(
  cols: Column[],
  label: string,
  tick: (v: number) => string,
  series: { slot: number; name: string }[] = [],
): string {
  const ticks = niceTicks(
    Math.max(0, ...cols.map((c) => c.value)),
    cols.every((c) => Number.isInteger(c.value)),
  );
  const top = ticks[ticks.length - 1] ?? 1;
  const legend =
    series.length > 0
      ? `<ul class="ch-legend" aria-hidden="true">${series
          .map(
            (x) =>
              `<li><span class="ch-key ch-s${String(x.slot)}"></span>${escapeHtml(x.name)}</li>`,
          )
          .join('')}</ul>`
      : '';
  const grid = ticks
    .map(
      (t, i) =>
        `<span class="ch-gl${i === 0 ? ' base' : ''}" style="bottom:${((t / top) * 100).toFixed(1)}%"><i>${escapeHtml(tick(t))}</i></span>`,
    )
    .join('');
  const bars = cols
    .map((c, i) => {
      const h = Math.max(0, Math.min(100, (c.value / top) * 100));
      const k = c.slot ? ` ch-s${String(c.slot)}` : '';
      return (
        `<div class="ch-c" role="listitem" title="${escapeHtml(c.title)}" aria-label="${escapeHtml(c.title)}" style="--i:${String(i)}">` +
        `<span class="ch-cb${k}" style="height:${h.toFixed(1)}%"></span>` +
        `<span class="ch-cv" style="bottom:${h.toFixed(1)}%">${escapeHtml(c.shown)}</span></div>`
      );
    })
    .join('');
  const xl = cols.map((c) => `<span>${escapeHtml(c.label)}</span>`).join('');
  const n = String(Math.max(1, cols.length));
  return (
    `${legend}<div class="ch-col" style="--n:${n}">` +
    `<div class="ch-plot">${grid}<div class="ch-cols" role="list" aria-label="${escapeHtml(label)}">${bars}</div></div>` +
    `<div class="ch-xl" aria-hidden="true">${xl}</div></div>`
  );
}

/** Seconds on an axis: as many decimals as the step needs. */
export const secondsTick = (v: number): string =>
  `${v.toFixed(v === 0 || Number.isInteger(v) ? 0 : v * 10 === Math.round(v * 10) ? 1 : 2)} s`;

/** The star breakdown as columns, 1 star to 5, and what it averages against what is stated. */
export function starChart(stars: {
  counts: number[];
  pct: boolean;
  average: number;
  stated: number | null;
}): string {
  const total = stars.counts.reduce((a, b) => a + b, 0);
  const cols: Column[] = [1, 2, 3, 4, 5].map((s) => {
    const n = stars.counts[s - 1] ?? 0;
    const shown = stars.pct ? `${String(n)}%` : n.toLocaleString('en-GB');
    const share = total > 0 ? Math.round((n / total) * 100) : 0;
    return {
      label: `${String(s)} star${s === 1 ? '' : 's'}`,
      value: n,
      shown,
      title: stars.pct
        ? `${String(s)} star${s === 1 ? '' : 's'}: ${shown}`
        : `${String(s)} star${s === 1 ? '' : 's'}: ${shown} (${String(share)}%)`,
    };
  });
  const said =
    stars.stated !== null
      ? `The page states ${stars.stated.toFixed(1)}; these counts average ${stars.average.toFixed(1)}.`
      : `These counts average ${stars.average.toFixed(1)} stars.`;
  const tick = (v: number): string => (stars.pct ? `${String(v)}%` : v.toLocaleString('en-GB'));
  return `${columnChart(cols, 'Star breakdown shown on the page', tick)}<p class="ch-note">${escapeHtml(said)}</p>`;
}

export interface Point {
  value: number;
  /** Written above the last point, e.g. "40". */
  shown: string;
  title: string;
}

/** [Ember, 1 Dec 2026] A single-series trend on a fixed 0–100 scale (trust scores),
 *  dashed grid at 0, 50 and 100, the first and last dates beneath. */
export function trendChart(points: Point[], label: string, from: string, to: string): string {
  const n = points.length;
  if (n < 2) return '';
  const x = (i: number): number => (i / (n - 1)) * 100;
  const y = (v: number): number => Math.max(0, Math.min(100, v));
  const grid = [0, 50, 100]
    .map(
      (t, i) =>
        `<span class="ch-gl${i === 0 ? ' base' : ''}" style="bottom:${String(t)}%"><i>${String(t)}</i></span>`,
    )
    .join('');
  const line = points
    .map((p, i) => `${x(i).toFixed(2)},${(100 - y(p.value)).toFixed(2)}`)
    .join(' ');
  const dots = points
    .map((p, i) => {
      const last = i === n - 1;
      return (
        `<span class="ch-dot${last ? ' last' : ''}" role="listitem" title="${escapeHtml(p.title)}" aria-label="${escapeHtml(p.title)}" style="left:${x(i).toFixed(2)}%;bottom:${y(p.value).toFixed(2)}%">` +
        (last ? `<span class="ch-cv">${escapeHtml(p.shown)}</span>` : '') +
        '</span>'
      );
    })
    .join('');
  return (
    `<div class="ch-tr"><div class="ch-plot">${grid}` +
    `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${line}"/></svg>` +
    `<div role="list" aria-label="${escapeHtml(label)}">${dots}</div></div>` +
    `<div class="ch-span" aria-hidden="true"><span>${escapeHtml(from)}</span><span>${escapeHtml(to)}</span></div></div>`
  );
}

/** Money on an axis: whole amounts when the step allows. */
export const moneyTick =
  (symbol: string) =>
  (v: number): string =>
    `${symbol}${Number.isInteger(v) ? String(v) : v.toFixed(2)}`;
