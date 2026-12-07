// Tripwire – classify.ts
// Builds the proxy request with privacy redaction and validates the response.
// Privacy rules from §4.6: send only text/context/evidence/pattern/id.
import type { Candidate, CandidatePayload, ExtensionMessage } from './types.js';
import type { ModelResult } from './merge.js';

// ─── Redaction ───────────────────────────────────────────────────────────────

const EMAIL_RE = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g;
const LONG_DIGIT_RE = /\d{12,}/g;

export function redact(text: string): string {
  return text.replace(EMAIL_RE, '[email]').replace(LONG_DIGIT_RE, '[number]');
}

function shouldSkipElement(el: Element): boolean {
  // Skip password fields, card fields, and address fields
  if (el instanceof HTMLInputElement) {
    if (el.type === 'password') return true;
    const ac = el.getAttribute('autocomplete') ?? '';
    if (ac.startsWith('cc-') || ac === 'street-address') return true;
  }
  // Skip if any ancestor is a sensitive field
  const sensitive = el.closest(
    'input[type=password], input[autocomplete^="cc-"], input[autocomplete="street-address"]',
  );
  return sensitive !== null;
}

// ─── Payload ─────────────────────────────────────────────────────────────────
// [Ember, 30 Nov 2026] Redaction stays here, in the page, so nothing unredacted ever
// leaves the content script. The network call itself now lives in the background
// worker (proxyClient.ts), which is the only part that talks to the proxy.

/** Builds the redacted, capped payload (brief §4.2 cap of 25, §4.6 privacy). */
export function buildPayload(candidates: Candidate[]): CandidatePayload[] {
  return candidates
    .filter((c) => !shouldSkipElement(c.el))
    .sort((a, b) => b.heuristicScore - a.heuristicScore)
    .slice(0, 25)
    .map((c) => ({
      id: c.id,
      pattern: c.pattern,
      text: redact(c.text.slice(0, 280)),
      context: redact(c.context.slice(0, 400)),
      evidence: c.evidence.map((e) => redact(e)),
    }));
}

export type ClassifyTransport = (
  candidates: CandidatePayload[],
) => Promise<{ results: ModelResult[]; offline: boolean }>;

const viaBackground: ClassifyTransport = async (candidates) => {
  const msg: ExtensionMessage = { type: 'CLASSIFY', candidates };
  try {
    const reply: unknown = await chrome.runtime.sendMessage(msg);
    if (reply && typeof reply === 'object' && 'results' in reply && 'offline' in reply) {
      return reply as { results: ModelResult[]; offline: boolean };
    }
  } catch {
    /* worker unreachable */
  }
  return { results: [], offline: true };
};

// ─── Main classify function ───────────────────────────────────────────────────

export async function classify(
  candidates: Candidate[],
  transport: ClassifyTransport = viaBackground,
): Promise<{ results: ModelResult[]; offline: boolean }> {
  const payload = buildPayload(candidates);
  if (payload.length === 0) return { results: [], offline: false };
  return transport(payload);
}
