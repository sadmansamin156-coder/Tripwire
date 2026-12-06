// Tripwire – siteSafety.ts
// [Ember, 1 Dec 2026] The site and payment check, put together for the content script:
// the address, the page, the payment, the product's price history and (only when the
// shopper turns it on) the domain's age, as one list of notes, warnings first. Plus the
// links that let the shopper look the site up elsewhere, opened only by their click.
import {
  AGE_PREFIX,
  ageNote,
  checkAddress,
  checkPage,
  isLocalHost,
  looksLikeShop,
  sortNotes,
  splitHost,
  type SafetyNote,
} from './detect/siteCheck.js';
import { checkPayment } from './detect/payment.js';
import type { ExtensionMessage } from './types.js';

export type SafetyKind = 'site' | 'pay' | 'price';

export interface KindedNote extends SafetyNote {
  kind: SafetyKind;
}

export interface Safety {
  notes: KindedNote[];
  /** The year the page says the business began, for the domain-age check. */
  since: number | null;
  isShop: boolean;
}

export function kindOf(id: string): SafetyKind {
  if (id.startsWith('pay-')) return 'pay';
  if (id.startsWith('price-')) return 'price';
  return 'site';
}

export function withKinds(notes: SafetyNote[]): KindedNote[] {
  return sortNotes(notes).map((n) => ({ ...n, kind: kindOf(n.id) }));
}

/** Everything that can be read now, on this device. `off` holds the checks the shopper
 *  switched off ("site", "payment"). */
export function checkSafety(
  doc: Document,
  where: { host: string; protocol: string; href: string },
  addresses: string[],
  off: Set<string>,
  now: number = Date.now(),
): Safety {
  const isShop = looksLikeShop(doc, where.href);
  const notes: SafetyNote[] = [];
  let since: number | null = null;
  if (!off.has('site')) {
    notes.push(...checkAddress(where.host, where.protocol));
    const page = checkPage(doc, where.host, where.href, new Date(now).getFullYear());
    notes.push(...page.notes);
    since = page.since;
  }
  if (!off.has('payment')) {
    notes.push(...checkPayment(doc, where, addresses, isShop).notes);
  }
  // An unencrypted page with card boxes says so once, as the payment warning.
  const ids = new Set(notes.map((n) => n.id));
  const deduped = ids.has('pay-http') ? notes.filter((n) => n.id !== 'site-http') : notes;
  return { notes: withKinds(deduped), since, isShop };
}

export interface LookupLink {
  label: string;
  href: string;
}

/** Where the shopper can look the site up: reviews, scam checkers, discussion, the
 *  domain record, and the product photo. Opened only when they click; nothing is sent
 *  until then. */
export function lookupLinks(host: string, doc: Document, isShop: boolean): LookupLink[] {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (!h || isLocalHost(h)) return [];
  const domain = splitHost(h).domain;
  const q = encodeURIComponent(domain);
  const links: LookupLink[] = [
    { label: 'Trustpilot', href: `https://www.trustpilot.com/review/${q}` },
    { label: 'ScamAdviser', href: `https://www.scamadviser.com/check-website/${q}` },
    {
      label: 'Reddit',
      href: `https://www.reddit.com/search/?q=${encodeURIComponent(`"${domain}"`)}`,
    },
    { label: 'Domain record', href: `https://lookup.icann.org/en/lookup?name=${q}` },
  ];
  const photo = isShop ? productPhoto(doc) : null;
  if (photo) {
    links.push({
      label: 'Search this photo',
      href: `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(photo)}`,
    });
  }
  return links;
}

/** The largest photo on a product page, if it is a public web address. */
function productPhoto(doc: Document): string | null {
  let best: { src: string; area: number } | null = null;
  for (const img of Array.from(doc.images)) {
    const src = img.currentSrc || img.src;
    if (!src.startsWith('https://')) continue;
    const r = img.getBoundingClientRect();
    const area = r.width * r.height;
    if (r.width < 200 || r.height < 200) continue;
    if (!best || area > best.area) best = { src, area };
  }
  return best?.src ?? null;
}

const AGE_TTL = 7 * 86_400_000;

/** The domain's age as a note, when the shopper turned the lookup on. Looked up once a
 *  week at most; the answer is kept on this device. Null when off, local, or unknown. */
export async function domainAgeNote(
  host: string,
  since: number | null,
  now: number = Date.now(),
): Promise<KindedNote | null> {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (isLocalHost(h)) return null;
  const domain = splitHost(h).domain;
  const key = `${AGE_PREFIX}${domain}`;
  try {
    const stored = await chrome.storage.local.get(['domainAge', key]);
    if (stored.domainAge !== true) return null;
    const cached = stored[key] as { created?: unknown; at?: unknown } | undefined;
    let created: number | null;
    if (cached && typeof cached.at === 'number' && now - cached.at < AGE_TTL) {
      created = typeof cached.created === 'number' ? cached.created : null;
    } else {
      // The worker answers a time, null (the registry does not say) or "unknown".
      const reply: unknown = await chrome.runtime.sendMessage({
        type: 'DOMAIN_AGE',
        domain,
      } satisfies ExtensionMessage);
      if (typeof reply === 'number') created = reply;
      else if (reply === null) created = null;
      else return null;
      await chrome.storage.local.set({ [key]: { created, at: now } });
    }
    if (created === null || created > now) return null;
    return { ...ageNote(created, now, since), kind: 'site' };
  } catch {
    return null;
  }
}
