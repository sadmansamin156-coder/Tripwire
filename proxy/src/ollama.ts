// Tripwire proxy – ollama.ts
// [Ember, 30 Nov 2026] Local IBM Granite through Ollama. Granite's weights are open
// (Apache 2.0), so the same model family runs on the presenter's own machine: no
// cloud account, no key to leak, and the demo survives a dead venue Wi-Fi.
import { SYSTEM_MESSAGE, buildUserMessage, type CandidatePayload } from './prompt.js';

export const OLLAMA_URL = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? 'granite4:micro';

/** Local-only addition to the brief's system prompt. Measured on this CPU: compact
 *  JSON cuts Granite's output by about a third (5 candidates: 16 s down to 11 s). */
export const LOCAL_PROMPT_SUFFIX =
  "\n- Never repeat or paraphrase the site's own sales wording; explain the trick instead." +
  '\n- Write the JSON on a single line with no spaces or line breaks between tokens.';

/** JSON schema handed to Ollama's structured-output mode. `pattern` is left out: the
 *  proxy already knows it, and every token costs time on a CPU. The proxy adds it back
 *  and zod validates the full §4.3 shape afterwards. */
const RESPONSE_FORMAT = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          isDarkPattern: { type: 'boolean' },
          confidence: { type: 'number' },
          explanation: { type: 'string' },
        },
        required: ['id', 'isDarkPattern', 'confidence', 'explanation'],
      },
    },
  },
  required: ['results'],
} as const;

interface OllamaChatReply {
  message?: { content?: string };
}

/** Returns Granite's JSON with each answer's `pattern` restored from the candidate
 *  it names (unvalidated otherwise; the caller validates it). */
export async function callOllama(
  candidates: CandidatePayload[],
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  const res = await fetchImpl(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      keep_alive: '30m',
      format: RESPONSE_FORMAT,
      options: { temperature: 0 },
      messages: [
        { role: 'system', content: SYSTEM_MESSAGE + LOCAL_PROMPT_SUFFIX },
        { role: 'user', content: buildUserMessage(candidates) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama call failed: ${String(res.status)}`);
  const body = (await res.json()) as OllamaChatReply;
  const parsed = JSON.parse(body.message?.content ?? '') as unknown;
  const patterns = new Map(candidates.map((c) => [c.id, c.pattern]));
  if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { results?: unknown }).results)
  ) {
    for (const r of (parsed as { results: unknown[] }).results) {
      if (r && typeof r === 'object' && 'id' in r) {
        const pattern = patterns.get(String(r.id));
        if (pattern) Object.assign(r, { pattern });
      }
    }
  }
  return parsed;
}
