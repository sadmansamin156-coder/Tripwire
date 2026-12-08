// Tripwire – review check
// [Ember, 1 Dec 2026] Shoppers cannot tell which reviews to trust, and no tool can
// prove one review fake. So Tripwire checks only what can be measured on the page and
// reports it as fact, never as "fake":
//   - the rating's own maths: the stated average against the page's star breakdown,
//     and the stated count against the breakdown's total;
//   - word-for-word copies under different names;
//   - many reviews dated the same day;
//   - reviews sorted or filtered to show the best first by default;
//   - reviews that say the product was given free or paid for;
//   - who hosts the reviews (a review platform, or the shop itself).
// Review notes never change the Trust Score.

export interface ReviewNote {
  id: string;
  /** One-line fact, e.g. "Says 4.8 stars; its own breakdown averages 3.2". */
  title: string;
  /** What that means for the shopper. */
  line: string;
  /** Every element the note is about, in page order: a click on the row visits each. */
  els: Element[];
}

export interface ReviewCheck {
  notes: ReviewNote[];
  /** The review platform, when one is recognised. */
  source: string | null;
  /** [Ember, 1 Dec 2026] The star breakdown, for the chart: counts for 1 to 5 stars
   *  (percentages when `pct`), the average it gives, and the average the page states. */
  stars?: { counts: number[]; pct: boolean; average: number; stated: number | null } | undefined;
  /** [Ember, 6 Dec 2026] How many review bodies the page shows. */
  count: number;
  /** [Ember, 8 Dec 2026] Sir's order: the low-star reviews, so one press takes the buyer
   *  to them. The reviews of one or two stars on the page; or, when the reviews carry
   *  no rating of their own, the breakdown's one- and two-star rows (`ratings`). */
  low?: { els: Element[]; count: number; ratings: boolean; pct: boolean } | undefined;
}

const STAR_WORDS =
  /\b([0-5](?:[.,]\d)?)\s*(?:out of|of|\/)\s*5\b|\b([0-5](?:[.,]\d)?)[ -]?stars?\b/i;

/** [Ember, 8 Dec 2026] The rating an element states for itself, 0 to 5: a label
 *  ("4.5 out of 5"), a rating attribute, or a row of stars. Null when it states none. */
export function ratingOf(el: Element): number | null {
  const num = (t: string | null | undefined): number | null => {
    const n = Number((t ?? '').replace(',', '.'));
    return t != null && t.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 5 ? n : null;
  };
  for (const e of [el, ...Array.from(el.querySelectorAll('*'))].slice(0, 80)) {
    const direct =
      num(e.getAttribute('data-rating')) ??
      num(e.getAttribute('data-score')) ??
      num(e.getAttribute('data-stars')) ??
      (e.getAttribute('itemprop') === 'ratingValue'
        ? num(e.getAttribute('content') ?? e.textContent)
        : null);
    if (direct !== null) return direct;
    const m = STAR_WORDS.exec(
      `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`,
    );
    const said = num(m?.[1] ?? m?.[2]);
    if (said !== null) return said;
  }
  // A row of stars written out: the filled ones are the rating.
  const stars = /[★☆]{5}/.exec(el.textContent);
  return stars ? (stars[0].match(/★/g) ?? []).length : null;
}

const PLATFORMS: { name: string; selector: string; hosts: RegExp }[] = [
  { name: 'Trustpilot', selector: '.trustpilot-widget', hosts: /trustpilot\.com/ },
  { name: 'Judge.me', selector: '.jdgm-widget, [class*="jdgm-"]', hosts: /judge\.me/ },
  { name: 'Yotpo', selector: '.yotpo, [class*="yotpo-"]', hosts: /yotpo\.com/ },
  { name: 'Okendo', selector: '[class*="okendo"], [data-oke-widget]', hosts: /okendo\.io/ },
  {
    name: 'Reviews.io',
    selector: '[class*="reviewsio"], .ruk_rating_snippet',
    hosts: /reviews\.(io|co\.uk)/,
  },
  { name: 'Bazaarvoice', selector: '[data-bv-show]', hosts: /bazaarvoice\.com/ },
  { name: 'Stamped', selector: '.stamped-main-widget, [class*="stamped-"]', hosts: /stamped\.io/ },
  { name: 'Loox', selector: '#looxReviews, [class*="loox-"]', hosts: /loox\.io/ },
  { name: 'Feefo', selector: '[class*="feefo"]', hosts: /feefo\.com/ },
  { name: 'PowerReviews', selector: '[class*="pr-review"]', hosts: /powerreviews\.com/ },
];

const REVIEW_BODY =
  '[itemprop="reviewBody"], [class*="review-body" i], [class*="review-content" i], [class*="review-text" i], [class*="review__body" i], [class*="review__content" i], [class*="review__text" i], [data-review-body]';
const REVIEW_ITEM =
  '[itemprop="review"], [class*="review-item" i], [class*="review__item" i], [class*="review-card" i], li[class*="review" i], article[class*="review" i]';
const AUTHOR =
  '[itemprop="author"], [class*="author" i], [class*="reviewer" i], [class*="review-name" i]';
const DATE = '[itemprop="datePublished"], time, [class*="date" i]';
const CLONED = '.slick-cloned, .swiper-slide-duplicate, [aria-hidden="true"]';
const FREEBIE =
  /\b(received (this|the|a)?\s*(product|item)?\s*(for )?free|free (product|sample) in exchange|in exchange for (my |an )?(honest )?review|incentivi[sz]ed review|this review was (sponsored|paid)|gifted (this|the) product)\b/i;
const BEST_FIRST =
  /\b(highest|most positive|best|top)[ -]?(rated|rating|ratings|reviews?)?\b|\b5 stars?( only)?\b/i;

const clean = (t: string): string => t.replace(/\s+/g, ' ').trim();
const norm = (t: string): string =>
  clean(t)
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '');

function textOf(el: Element): string {
  return clean(el.textContent);
}

/** The star breakdown: five rows "5 stars … 310" (or a percentage). */
function breakdown(
  doc: Document,
  shown: (el: Element) => boolean,
): { counts: number[]; pct: boolean; el: Element; rows: (Element | undefined)[] } | null {
  // Walk text, not every element: reading textContent of every wrapper is slow.
  const labels: Element[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && labels.length < 60; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !/^\s*[1-5]\s*(stars?|★|☆)?\s*$/i.test(n.nodeValue ?? '')) continue;
    const row = el.parentElement?.textContent ?? '';
    if (
      row.length < 80 &&
      /stars?|★|☆|rating/i.test(`${row} ${el.parentElement?.getAttribute('aria-label') ?? ''}`)
    )
      labels.push(el);
  }
  for (const label of labels) {
    // Climb to the row (label plus a number), then to the box holding all five rows.
    let row: Element | null = label.parentElement;
    for (
      let i = 0;
      row &&
      i < 3 &&
      !/\d[\d,]*\s*%?\s*\)?\s*$/.test(textOf(row).replace(/^\s*[1-5]\s*(stars?|★|☆)?/i, ''));
      i++
    )
      row = row.parentElement;
    const box = row?.parentElement;
    if (!row || !box || !shown(box)) continue;
    const counts = [0, 0, 0, 0, 0];
    const rows: (Element | undefined)[] = [];
    let filled = 0;
    let pct = false;
    for (const r of Array.from(box.children)) {
      const m =
        /^\s*([1-5])\s*(?:stars?|★|☆)?\D*?\(?(\d[\d,]*)\s*(%)?\s*(?:reviews?|ratings?)?\s*\)?\s*$/i.exec(
          textOf(r),
        );
      if (!m) continue;
      const star = Number(m[1]);
      counts[star - 1] = Number((m[2] ?? '0').replace(/,/g, ''));
      rows[star - 1] = r;
      if (m[3]) pct = true;
      filled++;
    }
    if (filled === 5) return { counts, pct, el: box, rows };
  }
  return null;
}

/** "4.8 out of 5", "Rated 4.8", "4.8 stars" and "1,284 reviews" near the breakdown. */
function stated(scope: Element): { average: number | null; count: number | null; el: Element } {
  const text = textOf(scope);
  const avg =
    /\b([0-4]\.\d|5\.0)\s*(?:out of 5|\/\s*5|stars?|★)/i.exec(text) ??
    /\brated\s*([0-4]\.\d|5\.0)\b/i.exec(text);
  const count = /\b(\d[\d,]*)\s*(?:reviews|ratings|customer reviews)\b/i.exec(text);
  return {
    average: avg ? Number(avg[1]) : null,
    count: count ? Number((count[1] ?? '').replace(/,/g, '')) : null,
    el: scope,
  };
}

function platform(doc: Document, urls: string[]): string | null {
  for (const p of PLATFORMS) {
    if (doc.querySelector(p.selector) || urls.some((u) => p.hosts.test(u))) return p.name;
  }
  return null;
}

/** The reviews as the shopper sees them: shown, not a carousel's copy, outermost only. */
function reviewBodies(doc: Document, shown: (el: Element) => boolean): Element[] {
  return Array.from(doc.querySelectorAll(REVIEW_BODY)).filter(
    (el) => !el.closest(CLONED) && !el.parentElement?.closest(REVIEW_BODY) && shown(el),
  );
}

/** [Ember, 6 Dec 2026] The reviews' own words, for Granite to label: at most 40, each
 *  cut to 300 characters, with the element each came from. Hidden text is never sent. */
export function reviewTexts(
  doc: Document,
  shown: (el: Element) => boolean,
): { text: string; el: Element }[] {
  return (
    reviewBodies(doc, shown)
      // The words as written: Granite reads sentences, not the comparison form.
      .map((el) => ({ text: textOf(el).replace(/\s+/g, ' ').trim().slice(0, 300), el }))
      .filter((r) => r.text !== '')
      .slice(0, 40)
  );
}

/** Runs every review check. `urls` are the addresses the page loaded (for the host). */
export function checkReviews(
  doc: Document,
  shown: (el: Element) => boolean,
  urls: string[] = [],
): ReviewCheck {
  const notes: ReviewNote[] = [];
  const add = (title: string, line: string, els: Element[]): void => {
    const inOrder = [...new Set(els)].sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    notes.push({ id: `rev-${String(notes.length)}`, title, line, els: inOrder });
  };

  // 1. The rating's own maths.
  const bars = breakdown(doc, shown);
  let stars: ReviewCheck['stars'];
  if (bars) {
    const total = bars.counts.reduce((a, b) => a + b, 0);
    if (total > 0) {
      const average = bars.counts.reduce((sum, n, i) => sum + n * (i + 1), 0) / total;
      // The figures live in the section around the breakdown.
      let scope: Element = bars.el;
      for (let i = 0; i < 3 && scope.parentElement && stated(scope).average === null; i++)
        scope = scope.parentElement;
      const said = stated(scope);
      stars = { counts: bars.counts, pct: bars.pct, average, stated: said.average };
      if (said.average !== null && Math.abs(said.average - average) >= 0.3) {
        add(
          `Says ${said.average.toFixed(1)} stars; its own breakdown averages ${average.toFixed(1)}`,
          'The headline rating does not match the star counts shown beneath it.',
          [bars.el],
        );
      }
      if (
        !bars.pct &&
        said.count !== null &&
        said.count > 0 &&
        Math.abs(said.count - total) / said.count > 0.05
      ) {
        add(
          `Says ${said.count.toLocaleString('en-GB')} reviews; the breakdown adds up to ${total.toLocaleString('en-GB')}`,
          'Part of the review count is not in the star breakdown.',
          [bars.el],
        );
      }
    }
  }

  // The reviews themselves, as the shopper sees them.
  const bodies = reviewBodies(doc, shown);
  const items = bodies.map((body) => {
    const item = body.closest(REVIEW_ITEM) ?? body.parentElement ?? body;
    const author = item.querySelector(AUTHOR);
    const date = item.querySelector(DATE);
    return {
      body,
      text: norm(textOf(body)),
      author: author ? norm(textOf(author)) : '',
      date: date
        ? clean(date.getAttribute('datetime') ?? date.getAttribute('content') ?? textOf(date))
        : '',
    };
  });

  // 2. Word-for-word copies under different names.
  const byText = new Map<string, typeof items>();
  for (const it of items) {
    if (it.text.length < 40) continue;
    byText.set(it.text, [...(byText.get(it.text) ?? []), it]);
  }
  const copies = [...byText.values()].filter(
    (group) => new Set(group.map((g) => g.author)).size > 1,
  );
  if (copies.length > 0) {
    const n = copies.reduce((sum, g) => sum + g.length, 0);
    add(
      `${String(n)} reviews share word-for-word the same text`,
      'The same review appears under different names. Click to see each copy.',
      copies.flat().map((c) => c.body),
    );
  }

  // 3. Many reviews dated the same day (relative dates such as "2 days ago" are not
  // dates; they are skipped).
  const dated = items.filter((it) => /\d/.test(it.date) && !/\bago\b/i.test(it.date));
  if (dated.length >= 5) {
    const byDay = new Map<string, number>();
    for (const it of dated) {
      const day = /^\d{4}-\d{2}-\d{2}/.test(it.date) ? it.date.slice(0, 10) : it.date;
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    const [day, most] = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (most >= 4 && most / dated.length >= 0.5) {
      const sameDay = (d: string): string => (/^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : d);
      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
      const said = iso
        ? new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))).toLocaleDateString(
            'en-GB',
            {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'UTC',
            },
          )
        : day;
      add(
        `${String(most)} of ${String(dated.length)} reviews shown are dated ${said}`,
        'Many reviews arrived on a single day. Click to see each one.',
        dated.filter((it) => sameDay(it.date) === day).map((it) => it.body),
      );
    }
  }

  // 4. Best first by default.
  for (const select of Array.from(doc.querySelectorAll('select'))) {
    const around = `${select.getAttribute('aria-label') ?? ''} ${select.name} ${select.id} ${textOf(select.parentElement ?? select)}`;
    if (!/sort|order|filter|review|rating/i.test(around) || !shown(select)) continue;
    // [Ember, 8 Dec 2026] Sir's field test: a shop's product sort, set to "Best selling",
    // was reported as its reviews' order. A control that sorts by price or by sales
    // sorts products.
    if (Array.from(select.options).some((o) => /price|best[ -]?sell|featured/i.test(textOf(o))))
      continue;
    const chosen = select.selectedOptions[0];
    if (chosen && BEST_FIRST.test(textOf(chosen)) && select.options.length > 1) {
      add(
        `Reviews sorted by "${textOf(chosen)}" by default`,
        'The best reviews are shown first; lower ratings sit further down.',
        [select],
      );
      break;
    }
  }

  // 5. Given free or paid for.
  const freebies = items.filter((it) => FREEBIE.test(textOf(it.body)));
  if (freebies.length > 0) {
    add(
      `${String(freebies.length)} ${freebies.length === 1 ? 'review says' : 'reviews say'} the product was given free`,
      'Reviewers who were given the product may rate it more kindly. Click to see each one.',
      freebies.map((it) => it.body),
    );
  }

  const source = notes.length > 0 || items.length > 0 || bars ? platform(doc, urls) : null;
  // [Ember, 8 Dec 2026] The low-star reviews: those on the page, else where they are counted.
  const lowEls = bodies
    .map((b) => b.closest(REVIEW_ITEM) ?? b)
    .filter((it) => {
      const r = ratingOf(it);
      return r !== null && r <= 2;
    });
  const lowRows = bars ? [bars.rows[0], bars.rows[1]].filter((r): r is Element => !!r) : [];
  const lowCount = bars ? (bars.counts[0] ?? 0) + (bars.counts[1] ?? 0) : 0;
  const low: ReviewCheck['low'] =
    lowEls.length > 0
      ? { els: lowEls, count: lowEls.length, ratings: false, pct: false }
      : lowCount > 0 && lowRows.length > 0
        ? { els: lowRows, count: lowCount, ratings: true, pct: bars?.pct === true }
        : undefined;
  return { notes, source, stars, count: bodies.length, low };
}
