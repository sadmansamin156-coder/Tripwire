// Tripwire – detect/trackers.ts
// [Ember, 1 Dec 2026] Who is watching the shopper on this page. Read from what the
// page has already loaded (the browser's own resource list plus script, frame and
// image addresses in the markup); nothing is fetched and nothing leaves the device.
// Trackers are reported in their own section and never change the Trust Score:
// tracking is common and often lawful, so Tripwire states what loaded, not a verdict.
import { buttonValue } from '../visibility.js';

export type TrackerKind = 'replay' | 'ads' | 'analytics' | 'tags';

export interface Tracker {
  id: string;
  company: string;
  kind: TrackerKind;
  /** One address that matched, for the tooltip. */
  host: string;
  /** [Ember, 8 Dec 2026] An advert service that opens new windows on a click. */
  forced?: boolean;
}

interface Rule {
  company: string;
  kind: TrackerKind;
  /** Registrable domains or exact hosts; a host matches itself and its subdomains. */
  hosts: string[];
  /** Optional: the full address must also match. */
  url?: RegExp;
  forced?: true;
}

// Order matters: the first rule that matches an address wins, so the narrow Google
// rules (decided by the tag id) come before the general Tag Manager one.
const RULES: Rule[] = [
  // Session recording: can replay mouse movement, clicks and typing.
  { company: 'Hotjar', kind: 'replay', hosts: ['hotjar.com', 'hotjar.io'] },
  { company: 'Microsoft Clarity', kind: 'replay', hosts: ['clarity.ms'] },
  { company: 'FullStory', kind: 'replay', hosts: ['fullstory.com'] },
  {
    company: 'LogRocket',
    kind: 'replay',
    hosts: ['logrocket.io', 'logrocket.com', 'lr-ingest.io', 'lr-ingest.com'],
  },
  { company: 'Mouseflow', kind: 'replay', hosts: ['mouseflow.com'] },
  { company: 'Smartlook', kind: 'replay', hosts: ['smartlook.com', 'smartlook.cloud'] },
  { company: 'Contentsquare', kind: 'replay', hosts: ['contentsquare.net', 'contentsquare.com'] },
  { company: 'Quantum Metric', kind: 'replay', hosts: ['quantummetric.com'] },
  { company: 'Lucky Orange', kind: 'replay', hosts: ['luckyorange.com', 'luckyorange.net'] },
  { company: 'Yandex Metrica', kind: 'replay', hosts: ['mc.yandex.ru', 'mc.yandex.com'] },

  // Advertising and marketing: follow the shopper across sites.
  { company: 'Google Ads', kind: 'ads', hosts: ['googletagmanager.com'], url: /[?&]id=AW-/i },
  {
    company: 'Google Analytics',
    kind: 'analytics',
    hosts: ['googletagmanager.com'],
    url: /\/gtag\/js\?(?:[^#]*&)?id=G-/i,
  },
  {
    company: 'Google Ads',
    kind: 'ads',
    hosts: [
      'doubleclick.net',
      'googleadservices.com',
      'googlesyndication.com',
      'adservice.google.com',
    ],
  },
  // [Ember, 8 Dec 2026] The advert services free streaming pages are paid by: they open
  // new windows on a click (pop-unders) and send the visitor on. Each address here was
  // asked directly on 8 Dec 2026 and answered as that company. Left out because they
  // could not be confirmed that way: onclickads.net (a parked page), adsterratools.com
  // (404), exosrv.com and hilltopads.net (no answer), hilltopads.com (a bot check).
  { company: 'PropellerAds', kind: 'ads', hosts: ['propellerads.com'], forced: true },
  { company: 'Monetag', kind: 'ads', hosts: ['monetag.com'], forced: true },
  { company: 'Adsterra', kind: 'ads', hosts: ['adsterra.com'], forced: true },
  { company: 'ExoClick', kind: 'ads', hosts: ['exoclick.com'], forced: true },
  { company: 'PopAds', kind: 'ads', hosts: ['popads.net'], forced: true },
  { company: 'PopCash', kind: 'ads', hosts: ['popcash.net'], forced: true },
  { company: 'Clickadu', kind: 'ads', hosts: ['clickadu.com'], forced: true },
  { company: 'Adcash', kind: 'ads', hosts: ['adcash.com'], forced: true },
  { company: 'JuicyAds', kind: 'ads', hosts: ['juicyads.com'], forced: true },
  { company: 'TrafficStars', kind: 'ads', hosts: ['trafficstars.com'], forced: true },
  { company: 'Meta', kind: 'ads', hosts: ['connect.facebook.net'] },
  { company: 'Meta', kind: 'ads', hosts: ['facebook.com'], url: /facebook\.com\/tr\b/i },
  { company: 'TikTok', kind: 'ads', hosts: ['analytics.tiktok.com'] },
  { company: 'Pinterest', kind: 'ads', hosts: ['ct.pinterest.com'] },
  { company: 'Snapchat', kind: 'ads', hosts: ['sc-static.net', 'tr.snapchat.com'] },
  { company: 'Microsoft Advertising', kind: 'ads', hosts: ['bat.bing.com'] },
  { company: 'X (Twitter)', kind: 'ads', hosts: ['ads-twitter.com', 'analytics.twitter.com'] },
  { company: 'LinkedIn', kind: 'ads', hosts: ['snap.licdn.com', 'px.ads.linkedin.com'] },
  { company: 'Reddit', kind: 'ads', hosts: ['alb.reddit.com'] },
  { company: 'Criteo', kind: 'ads', hosts: ['criteo.com', 'criteo.net'] },
  { company: 'Amazon Ads', kind: 'ads', hosts: ['amazon-adsystem.com'] },
  { company: 'The Trade Desk', kind: 'ads', hosts: ['adsrvr.org'] },
  { company: 'Taboola', kind: 'ads', hosts: ['taboola.com'] },
  { company: 'Outbrain', kind: 'ads', hosts: ['outbrain.com'] },
  { company: 'Klaviyo', kind: 'ads', hosts: ['klaviyo.com'] },
  { company: 'Awin', kind: 'ads', hosts: ['awin1.com', 'dwin1.com'] },

  // Analytics: measure how the shopper uses this site.
  {
    company: 'Google Analytics',
    kind: 'analytics',
    hosts: ['google-analytics.com', 'analytics.google.com'],
  },
  { company: 'Adobe Analytics', kind: 'analytics', hosts: ['omtrdc.net', '2o7.net', 'demdex.net'] },
  { company: 'Segment', kind: 'analytics', hosts: ['segment.com', 'segment.io'] },
  { company: 'Mixpanel', kind: 'analytics', hosts: ['mixpanel.com', 'mxpnl.com'] },
  { company: 'Amplitude', kind: 'analytics', hosts: ['amplitude.com'] },
  { company: 'Heap', kind: 'analytics', hosts: ['heapanalytics.com', 'heap-api.com'] },

  // Tag managers: load other trackers.
  { company: 'Google Tag Manager', kind: 'tags', hosts: ['googletagmanager.com'] },
  { company: 'Tealium', kind: 'tags', hosts: ['tiqcdn.com', 'tealiumiq.com'] },
  { company: 'Adobe Launch', kind: 'tags', hosts: ['adobedtm.com'] },
];

/** What each kind means for the shopper, in one line. */
export const KIND_LINE: Record<TrackerKind, string> = {
  replay: 'Session recording: can replay your clicks, scrolling and typing.',
  ads: 'Advertising: can follow you to other sites to target ads.',
  analytics: 'Analytics: measures how you use this site.',
  tags: 'Tag manager: loads other trackers.',
};

const KIND_ORDER: TrackerKind[] = ['replay', 'ads', 'analytics', 'tags'];

function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

const under = (host: string, domain: string): boolean =>
  host === domain || host.endsWith(`.${domain}`);

/** The rule an address belongs to, or null. */
export function matchTracker(url: string): Rule | null {
  const host = hostOf(url);
  if (!host) return null;
  return (
    RULES.find((r) => r.hosts.some((d) => under(host, d)) && (!r.url || r.url.test(url))) ?? null
  );
}

/** Every address the page has loaded or points a script, frame or image at. */
export function addressesOnPage(doc: Document): string[] {
  const out = new Set<string>();
  try {
    const perf = doc.defaultView?.performance;
    for (const e of perf?.getEntriesByType('resource') ?? []) out.add(e.name);
  } catch {
    /* no resource timing: the markup alone will do */
  }
  for (const el of Array.from(doc.querySelectorAll('script[src], iframe[src], img[src]'))) {
    const src = (el as HTMLScriptElement | HTMLIFrameElement | HTMLImageElement).src;
    if (src) out.add(src);
  }
  return [...out];
}

/** The trackers among the addresses, one per company and kind, most invasive first.
 *  A company's own site is not a third party: Meta on facebook.com is skipped. */
export function findTrackers(urls: string[], pageHost: string): Tracker[] {
  const page = pageHost.toLowerCase();
  const base = (d: string): string => d.split('.').slice(-2).join('.');
  const own = new Set(
    RULES.filter((r) => r.hosts.some((d) => under(page, base(d)))).map((r) => r.company),
  );
  const seen = new Map<string, Tracker>();
  for (const url of urls) {
    const rule = matchTracker(url);
    if (!rule || own.has(rule.company)) continue;
    const key = `${rule.company}|${rule.kind}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      id: `trk-${String(seen.size)}`,
      company: rule.company,
      kind: rule.kind,
      host: hostOf(url) ?? '',
      ...(rule.forced ? { forced: true } : {}),
    });
  }
  return [...seen.values()]
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    .map((t, i) => ({ ...t, id: `trk-${String(i)}` }));
}

const CONSENT_SELECTORS = [
  '#onetrust-banner-sdk',
  '#CybotCookiebotDialog',
  '#usercentrics-root',
  '.cc-window',
  '#truste-consent-track',
  '#didomi-notice',
  '.qc-cmp2-container',
  '#cookie-law-info-bar',
  '#shopify-pc__banner',
  '[id*="cookie-banner" i]',
  '[class*="cookie-banner" i]',
  '[id*="cookie-consent" i]',
  '[class*="cookie-consent" i]',
];
const COOKIE_WORDS = /\bcookies?\b|\bconsent\b|\btracking technolog/i;
export const ACCEPT_WORDS = /^\s*(?:i\s+)?(?:accept|allow|agree|ok|okay|got it|continue)\b/i;

/** [Ember, 1 Dec 2026] Words on a button that turns tracking down. */
export const REJECT_WORDS =
  /^\s*(?:i\s+)?(?:reject|decline|deny|refuse|disagree|do not (?:accept|agree)|don'?t (?:accept|agree)|no,? thanks)\b|\b(?:essential|necessary|required)(?: cookies)? only\b|^\s*(?:only|use|choose|accept|allow) (?:the )?(?:essential|necessary|required)\b|^\s*continue without\b/i;

/** The cookie banners on screen still waiting for an answer: ones that speak of
 *  cookies and offer an accept button. `shown` is the visibility test. */
export function pendingBanners(doc: Document, shown: (el: Element) => boolean): Element[] {
  const boxes = new Set<Element>(Array.from(doc.querySelectorAll(CONSENT_SELECTORS.join(','))));
  // Otherwise: from each text that speaks of cookies, climb to the first floating
  // box (fixed, sticky or a dialog). Walking text, not every div, keeps it cheap.
  const view = doc.defaultView;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let looked = 0;
  for (let n = walker.nextNode(); n && looked < 40; n = walker.nextNode()) {
    if (!COOKIE_WORDS.test(n.nodeValue ?? '')) continue;
    looked++;
    let el = n.parentElement;
    for (let depth = 0; el && el !== doc.body && depth < 10; depth++, el = el.parentElement) {
      const pos = view ? view.getComputedStyle(el).position : '';
      if (
        pos === 'fixed' ||
        pos === 'sticky' ||
        el.matches('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog')
      ) {
        boxes.add(el);
        break;
      }
    }
  }
  const found: Element[] = [];
  for (const box of boxes) {
    if (!COOKIE_WORDS.test(box.textContent) || !shown(box)) continue;
    if (found.some((f) => f.contains(box) || box.contains(f))) continue;
    const buttons = Array.from(
      box.querySelectorAll(
        'button, a, [role="button"], input[type="button"], input[type="submit"]',
      ),
    );
    if (buttons.some((b) => ACCEPT_WORDS.test(buttonText(b)) && shown(b))) found.push(box);
  }
  return found;
}

export function buttonText(b: Element): string {
  const value = buttonValue(b);
  const words =
    value !== ''
      ? value
      : b.textContent.trim() !== ''
        ? b.textContent
        : (b.getAttribute('aria-label') ?? '');
  return words.replace(/\s+/g, ' ').trim();
}

/** True when a cookie banner is on screen, still waiting for an answer. */
export function consentPending(doc: Document, shown: (el: Element) => boolean): boolean {
  return pendingBanners(doc, shown).length > 0;
}

/** [Ember, 1 Dec 2026] Google's Consent Mode loads its tags after a refusal and sends
 *  cookieless pings that say so: gcs=G100 means ads and analytics storage both denied.
 *  Those are what the shopper asked for, so they are not counted against the site. */
export function isConsentModePing(url: string): boolean {
  return /[?&]gcs=G100\b/.test(url);
}
