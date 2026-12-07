// Tripwire – proxyClient.ts (background service worker only)
// [Ember, 30 Nov 2026] The proxy call moved here from classify.ts. A fetch from a
// content script carries the *page's* Origin, so the proxy's extension-origin check
// (brief §4.5) refused it, and https pages block http://localhost outright. From the
// service worker the request carries chrome-extension://<id>, as the brief intended.
import { z } from 'zod';
import type { ModelResult } from './merge.js';
import type { CandidatePayload, ReportReply } from './types.js';

import { DEFAULT_PROXY_URL } from './config.js';

export { DEFAULT_PROXY_URL };

/** Local Granite on a CPU can take a while for a full page; the panel shows a
 *  scanning state meanwhile, and proofs still render if this runs out. */
export const PROXY_TIMEOUT_MS = 45_000;

const ProxyResponseSchema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      pattern: z.enum([
        'fake_urgency',
        'false_scarcity',
        'hidden_costs',
        'obstruction',
        'confirmshaming',
        'sneaking',
        'price_bait', // [Ember, 30 Nov 2026]
        'trick_wording', // [Ember, 1 Dec 2026]
        'forced_continuity',
        'disguised_ads',
      ]),
      isDarkPattern: z.boolean(),
      confidence: z.number().min(0).max(1),
      explanation: z.string().max(400),
    }),
  ),
  /** [Ember, 6 Dec 2026] Which Granite answered. An older proxy does not say. */
  backend: z.enum(['ollama', 'watsonx', 'mock']).optional(),
});

export interface ClassifyReply {
  results: ModelResult[];
  offline: boolean;
  backend?: 'ollama' | 'watsonx' | 'mock' | undefined;
}

async function proxyUrl(): Promise<string> {
  try {
    const stored = await chrome.storage.local.get('proxyUrl');
    const value = stored.proxyUrl;
    if (typeof value === 'string' && /^https?:\/\//.test(value)) return value;
  } catch {
    /* storage unavailable: use the default */
  }
  return DEFAULT_PROXY_URL;
}

export async function callProxy(
  candidates: CandidatePayload[],
  fetchImpl: typeof fetch = fetch,
  url?: string,
): Promise<ClassifyReply> {
  if (candidates.length === 0) return { results: [], offline: false };
  const target = url ?? (await proxyUrl());
  const ids = new Set(candidates.map((c) => c.id));

  // One retry, then fall back (brief §4.4).
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, PROXY_TIMEOUT_MS);
    try {
      const response = await fetchImpl(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidates }),
        signal: controller.signal,
      });
      if (!response.ok) continue;
      const parsed = ProxyResponseSchema.safeParse(await response.json());
      if (!parsed.success) continue;
      // Only accept answers about candidates we actually sent.
      const results = parsed.data.results.filter((r) => ids.has(r.id));
      return { results, offline: false, backend: parsed.data.backend };
    } catch {
      // A timeout is not worth repeating: the second try would take as long.
      if (controller.signal.aborted) break;
    } finally {
      clearTimeout(timer);
    }
  }
  return { results: [], offline: true };
}

/** [Ember, 1 Dec 2026] The report address sits beside the classify one. */
export function reportUrl(classifyUrl: string): string {
  const swapped = classifyUrl.replace(/\/classify\/?$/, '/report');
  return swapped !== classifyUrl ? swapped : `${classifyUrl.replace(/\/$/, '')}/report`;
}

const ReportSchema = z.object({ summary: z.string().max(1200), byGranite: z.boolean() });

/** Granite's summary of the measured facts, or null when the proxy cannot be reached
 *  (the report then opens with a summary written on the device). */
export async function callReport(
  facts: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<ReportReply | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, PROXY_TIMEOUT_MS);
  try {
    const response = await fetchImpl(reportUrl(await proxyUrl()), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facts }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const parsed = ReportSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** [Ember, 6 Dec 2026] The verdict address sits beside the classify one. */
export function verdictUrl(classifyUrl: string): string {
  const swapped = classifyUrl.replace(/\/classify\/?$/, '/verdict');
  return swapped !== classifyUrl ? swapped : `${classifyUrl.replace(/\/$/, '')}/verdict`;
}

const VerdictSchema = z.object({ verdict: z.string().max(400).nullable() });

/** Granite's verdict on the brief's facts, or null when it has none to give (the
 *  panel then keeps the sentence written on the device). */
export async function callVerdict(
  facts: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, PROXY_TIMEOUT_MS);
  try {
    const response = await fetchImpl(verdictUrl(await proxyUrl()), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facts }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const parsed = VerdictSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.verdict : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// [Ember, 6 Dec 2026] Past buyers' reviews, labelled by Granite (proxy/src/buyers.ts).
const BuyersSchema = z.object({
  delivery: z
    .array(
      z.object({
        i: z.number().int().min(1).max(40),
        outcome: z.enum(['on_time', 'late', 'not_arrived', 'damaged']),
        days: z.number().int().min(0).max(365).nullable(),
      }),
    )
    .max(40),
});
export type BuyersReply = z.infer<typeof BuyersSchema>;
export type DeliveryOutcome = BuyersReply['delivery'][number]['outcome'];

/** Granite's labels for the reviews, or null when the proxy could not give any. Local
 *  Granite reads up to 40 reviews here, so this call is given two minutes. */
export async function callBuyers(
  reviews: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<BuyersReply | null> {
  try {
    const response = await fetchImpl(
      verdictUrl(await proxyUrl()).replace(/\/verdict$/, '/buyers'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviews }),
        signal: AbortSignal.timeout(120_000),
      },
    );
    if (!response.ok) return null;
    const parsed = BuyersSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** [Ember, 1 Dec 2026] The domain-age address sits beside the classify one too. */
export function domainUrl(classifyUrl: string): string {
  const swapped = classifyUrl.replace(/\/classify\/?$/, '/domain');
  return swapped !== classifyUrl ? swapped : `${classifyUrl.replace(/\/$/, '')}/domain`;
}

const DomainSchema = z.object({
  created: z.string().nullable(),
  firstSeen: z.string().nullable().optional(),
});

export interface DomainDates {
  created: number | null;
  firstSeen: number | null;
}

const toTime = (iso: string | null | undefined): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? null : t;
};

/** When the domain was registered and when the site was first seen on the web (ms),
 *  each null when its source does not say; undefined when the proxy or both sources
 *  could not be reached. Sends the bare domain only. */
export async function callDomainAge(
  domain: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DomainDates | undefined> {
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain)) return undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, 10_000);
  try {
    const response = await fetchImpl(domainUrl(await proxyUrl()), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain }),
      signal: controller.signal,
    });
    if (!response.ok) return undefined;
    const parsed = DomainSchema.safeParse(await response.json());
    if (!parsed.success) return undefined;
    return { created: toTime(parsed.data.created), firstSeen: toTime(parsed.data.firstSeen) };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
