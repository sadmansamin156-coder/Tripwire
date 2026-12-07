// Tripwire – classify.ts
// Builds the proxy request with privacy redaction and validates the response.
// Privacy rules from §4.6: send only text/context/evidence/pattern/id.
import type { Candidate, CandidatePayload, ExtensionMessage } from './types.js';
import { proofNote, type ModelResult } from './merge.js';

// ─── Redaction ───────────────────────────────────────────────────────────────

const EMAIL_RE = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g;
// [Ember, 6 Dec 2026] Phone, order, account and card numbers: seven or more digits,
// with spaces, dots, dashes or brackets between them. A price or a clock is shorter.
const LONG_NUMBER_RE = /\+?\(?\d(?:[ .\-()]{0,2}\d){6,}/g;
/** [Ember, 6 Dec 2026] "Hi Sarah", "Welcome back, Tom": text that names the buyer. */
const GREETING_RE = /\b([Hh]i|[Hh]ello|[Ww]elcome back|[Dd]ear),?\s+[A-Z][a-z]+/;

export function redact(text: string): string {
  return text.replace(EMAIL_RE, '[email]').replace(LONG_NUMBER_RE, '[number]');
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
  return (
    candidates
      // A greeting by name is not sent: the finding stays, with the explanation written here.
      .filter((c) => !shouldSkipElement(c.el) && !GREETING_RE.test(c.text))
      .sort((a, b) => b.heuristicScore - a.heuristicScore)
      .slice(0, 25)
      .map((c) => {
        // [Ember, 6 Dec 2026] What the browser measured, in the words the row shows, so
        // Granite's explanation can state it rather than describe the trick in general.
        const measured = proofNote(c.evidence);
        return {
          id: c.id,
          pattern: c.pattern,
          text: redact(c.text.slice(0, 280)),
          context: redact(c.context.slice(0, 400)),
          evidence: [...c.evidence, ...(measured ? [`MEASURED: ${measured}`] : [])].map(redact),
        };
      })
  );
}

/** [Ember, 6 Dec 2026] `backend` is which Granite answered, as the proxy reports it. */
export interface Classified {
  results: ModelResult[];
  offline: boolean;
  backend?: 'ollama' | 'watsonx' | 'mock' | undefined;
}

export type ClassifyTransport = (candidates: CandidatePayload[]) => Promise<Classified>;

const viaBackground: ClassifyTransport = async (candidates) => {
  const msg: ExtensionMessage = { type: 'CLASSIFY', candidates };
  try {
    const reply: unknown = await chrome.runtime.sendMessage(msg);
    if (reply && typeof reply === 'object' && 'results' in reply && 'offline' in reply) {
      return reply as Classified;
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
): Promise<Classified> {
  const payload = buildPayload(candidates);
  if (payload.length === 0) return { results: [], offline: false };
  return transport(payload);
}
