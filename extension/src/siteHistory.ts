// Tripwire – siteHistory.ts
// [Ember, 1 Dec 2026] Site trust history (Sir's order): every finished check of a site
// keeps its score and time on this device (chrome.storage.local), so the panel can show
// how that site has behaved across visits. Keyed by host; one entry per page visit (a
// rescan of the same page within half an hour replaces it rather than adding one).
// Settings' "Remember across visits" switch covers it, and "Forget" clears it.

export const SITE_PREFIX = 'tripwire_site_';
const MAX_VISITS = 30;
const SAME_VISIT_MS = 30 * 60 * 1000;

export interface Visit {
  /** Trust score, 0–100. */
  s: number;
  /** When, ms since the epoch. */
  t: number;
  /** The page's path, so a rescan replaces its own entry. */
  p: string;
}

export interface SiteTrend {
  visits: Visit[];
  low: number;
  high: number;
  average: number;
  since: number;
}

/** Adds a visit, replacing the last one when it is the same page checked again soon. */
export function addVisit(list: Visit[], v: Visit): Visit[] {
  const last = list[list.length - 1];
  const base = last?.p === v.p && v.t - last.t < SAME_VISIT_MS ? list.slice(0, -1) : list;
  return [...base, v].slice(-MAX_VISITS);
}

/** The figures beside the line. Null below two visits: one point is not a trend. */
export function trendOf(visits: Visit[]): SiteTrend | null {
  if (visits.length < 2) return null;
  const scores = visits.map((v) => v.s);
  return {
    visits,
    low: Math.min(...scores),
    high: Math.max(...scores),
    average: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
    since: visits[0]?.t ?? 0,
  };
}

export function siteKey(host: string): string {
  return `${SITE_PREFIX}${host.replace(/^www\./, '')}`;
}

/** Records this check and returns the site's trend (null when storage is unavailable). */
export async function recordVisit(
  host: string,
  path: string,
  score: number,
  now: number = Date.now(),
): Promise<SiteTrend | null> {
  const key = siteKey(host);
  try {
    const stored = await chrome.storage.local.get(key);
    const past = Array.isArray(stored[key]) ? (stored[key] as Visit[]) : [];
    const next = addVisit(past, { s: score, t: now, p: path });
    await chrome.storage.local.set({ [key]: next });
    return trendOf(next);
  } catch {
    return null;
  }
}

/** The trend without recording anything (a replay of a cached result). */
export async function readTrend(host: string): Promise<SiteTrend | null> {
  const key = siteKey(host);
  try {
    const stored = await chrome.storage.local.get(key);
    return trendOf(Array.isArray(stored[key]) ? (stored[key] as Visit[]) : []);
  } catch {
    return null;
  }
}

/** "https://www.Shop.com/x" → "shop.com"; null when it is not a site. */
export function siteOf(raw: string): string | null {
  const t = raw.trim();
  if (t === '') return null;
  try {
    const host = new URL(/^[a-z][\w+.-]*:\/\//i.test(t) ? t : `https://${t}`).hostname
      .toLowerCase()
      .replace(/^www\./, '');
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || host === 'localhost' ? host : null;
  } catch {
    return null;
  }
}
