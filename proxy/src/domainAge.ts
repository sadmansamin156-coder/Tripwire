// Tripwire proxy – domainAge.ts
// [Ember, 1 Dec 2026] How long a site's address has existed (Sir's order, 1 Dec 2026).
// Only when the shopper turns "Check how old a site is" on in Settings. The extension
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

const cache = new Map<string, { created: string | null; at: number }>();

/** { created } for the domain; created is null when the registry does not say. Throws
 *  when the registry cannot be reached, so the extension shows nothing rather than a
 *  wrong answer. */
export async function lookUpDomain(
  domain: string,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<{ created: string | null }> {
  const hit = cache.get(domain);
  if (hit && now - hit.at < CACHE_MS) return { created: hit.created };
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${RDAP_BASE}${encodeURIComponent(domain)}`, {
      // [Ember, 1 Dec 2026] rdap.org refuses Node's default client (403); a plain product
      // name gets through. It names the tool only, never the shopper.
      headers: {
        Accept: 'application/rdap+json, application/json',
        'User-Agent': 'Tripwire-domain-age/1.0',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (res.status === 404) {
      cache.set(domain, { created: null, at: now });
      return { created: null };
    }
    if (!res.ok) throw new Error(`RDAP ${String(res.status)}`);
    const created = registrationDate(await res.json());
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value ?? '');
    cache.set(domain, { created, at: now });
    return { created };
  } finally {
    clearTimeout(timer);
  }
}
