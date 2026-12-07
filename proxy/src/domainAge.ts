// Tripwire proxy – domainAge.ts
// [Ember, 1 Dec 2026] How long a site's address has existed (Sir's order, 1 Dec 2026).
// [Ember, 6 Dec 2026] Asked when the buyer clicks the Tripwire button; on automatic
// scans only when "Check public records on automatic scans" is on. The extension
// sends the bare domain (e.g. "example.shop") and nothing else; the proxy asks the
// public domain registry through RDAP (rdap.org forwards to the registry for that
// ending) and returns the registration date. No key, no account, no page content.
import { z } from 'zod';

export const DomainRequestSchema = z.object({
  domain: z
    .string()
    .min(3)
    .max(253)
    .regex(/^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/),
});

export const RDAP_BASE = 'https://rdap.org/domain/';
const TIMEOUT_MS = 6000;
const CACHE_MS = 24 * 3_600_000;
const CACHE_MAX = 500;

const RdapSchema = z.object({
  events: z
    .array(z.object({ eventAction: z.string(), eventDate: z.string().optional() }))
    .optional(),
});

/** The registration date in an RDAP answer, as ISO text, or null. */
export function registrationDate(body: unknown): string | null {
  const parsed = RdapSchema.safeParse(body);
  if (!parsed.success) return null;
  const ev = parsed.data.events?.find((e) => e.eventAction.toLowerCase() === 'registration');
  if (!ev?.eventDate) return null;
  const t = Date.parse(ev.eventDate);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

// [Ember, 6 Dec 2026] The second public record: when the Internet Archive first saved the
// site. Asked beside the registry, with the bare domain only.
export const ARCHIVE_BASE = 'https://web.archive.org/cdx/search/cdx';

/** The first capture in a CDX answer ([["timestamp"],["20000620191309"]]), as ISO text. */
export function firstCapture(body: unknown): string | null {
  const parsed = z.array(z.array(z.string())).safeParse(body);
  const stamp = parsed.success ? parsed.data[1]?.[0] : undefined;
  if (!stamp || !/^\d{14}$/.test(stamp)) return null;
  const at = (from: number, to: number): string => stamp.slice(from, to);
  const t = Date.parse(
    `${at(0, 4)}-${at(4, 6)}-${at(6, 8)}T${at(8, 10)}:${at(10, 12)}:${at(12, 14)}Z`,
  );
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export interface DomainRecords {
  created: string | null;
  firstSeen: string | null;
}

const cache = new Map<string, DomainRecords & { at: number }>();

async function getJson(url: string, accept: string, fetchImpl: typeof fetch): Promise<Response> {
  return fetchImpl(url, {
    // [Ember, 1 Dec 2026] rdap.org refuses Node's default client (403); a plain product
    // name gets through. It names the tool only, never the shopper.
    headers: { Accept: accept, 'User-Agent': 'Tripwire-domain-age/1.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function registered(domain: string, fetchImpl: typeof fetch): Promise<string | null> {
  const res = await getJson(
    `${RDAP_BASE}${encodeURIComponent(domain)}`,
    'application/rdap+json, application/json',
    fetchImpl,
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`RDAP ${String(res.status)}`);
  return registrationDate(await res.json());
}

async function firstSeenOn(domain: string, fetchImpl: typeof fetch): Promise<string | null> {
  const res = await getJson(
    `${ARCHIVE_BASE}?url=${encodeURIComponent(domain)}&limit=1&fl=timestamp&output=json`,
    'application/json',
    fetchImpl,
  );
  if (!res.ok) throw new Error(`Archive ${String(res.status)}`);
  return firstCapture(await res.json());
}

/** When the address was registered and when the site was first saved, each null when
 *  its source does not say. The two are asked together; one failing leaves the other's
 *  answer. Throws only when neither could be reached, so the extension shows nothing
 *  rather than a wrong answer. A full answer is kept for a day. */
export async function lookUpDomain(
  domain: string,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<DomainRecords> {
  const hit = cache.get(domain);
  if (hit && now - hit.at < CACHE_MS) return { created: hit.created, firstSeen: hit.firstSeen };
  const [reg, seen] = await Promise.allSettled([
    registered(domain, fetchImpl),
    firstSeenOn(domain, fetchImpl),
  ]);
  if (reg.status === 'rejected' && seen.status === 'rejected') throw reg.reason;
  const records = {
    created: reg.status === 'fulfilled' ? reg.value : null,
    firstSeen: seen.status === 'fulfilled' ? seen.value : null,
  };
  if (reg.status === 'fulfilled' && seen.status === 'fulfilled') {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value ?? '');
    cache.set(domain, { ...records, at: now });
  }
  return records;
}
