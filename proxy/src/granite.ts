// Tripwire proxy – granite.ts
// [Ember, 30 Nov 2026] Picks the Granite backend and caches answers.
//   GRANITE_BACKEND=ollama   local Granite via Ollama (the default without a key)
//   GRANITE_BACKEND=watsonx  IBM watsonx.ai (the default when WATSONX_API_KEY is set)
//   GRANITE_BACKEND=mock     deterministic answers, for tests (also WATSONX_MOCK=1)
import { createHash } from 'node:crypto';
import type { CandidatePayload } from './prompt.js';
import { callOllama, OLLAMA_MODEL } from './ollama.js';
import { onlyKnownNumbers } from './report.js';
import { callWatsonx, GraniteResponseSchema, type GraniteResponse } from './watsonx.js';
import { mockClassify } from './mock.js';

export type Backend = 'ollama' | 'watsonx' | 'mock';

export function selectBackend(env: NodeJS.ProcessEnv = process.env): Backend {
  const explicit = env.GRANITE_BACKEND;
  if (explicit === 'ollama' || explicit === 'watsonx' || explicit === 'mock') return explicit;
  if (env.WATSONX_MOCK === '1') return 'mock';
  return (env.WATSONX_API_KEY ?? '') !== '' ? 'watsonx' : 'ollama';
}

export function describeBackend(backend: Backend): string {
  if (backend === 'mock') return 'MOCK MODE: Granite not called';
  if (backend === 'ollama') return `Granite (local, Ollama): ${OLLAMA_MODEL}`;
  return `Granite (IBM watsonx.ai): ${process.env.WATSONX_MODEL_ID ?? 'default model'}`;
}

// Answers are cached per candidate, keyed by content (not by the per-scan id), so a
// rehearsed page replays instantly and a re-scan only asks about what changed. Digits
// are masked in the key: a live countdown or a random "Only 3 left" changes per load.
type Result = GraniteResponse['results'][number];
type Answer = Omit<Result, 'id'>;
const CACHE_LIMIT = 500;
const cache = new Map<string, Answer>();

function cacheKey(backend: Backend, c: CandidatePayload): string {
  const mask = (t: string): string => t.replace(/\d+/g, '#');
  return createHash('sha256')
    .update(
      JSON.stringify([backend, c.pattern, mask(c.text), mask(c.context), c.evidence.map(mask)]),
    )
    .digest('hex');
}

/** True when an explanation is fit to show the shopper: at most 20 words (the prompt
 *  asks for 16) and not an echo of the site's own copy, which small models sometimes
 *  return instead of an explanation ("Only 2 left in stock — order soon!"). */
/** Words that name each trick. [Ember] A small model sometimes copies the prompt's
 *  example ("This timer restarts…") onto a different trick, such as a pre-ticked box. */
const TRICK_WORDS: Record<CandidatePayload['pattern'], RegExp> = {
  fake_urgency: /\b(timers?|countdowns?|deadlines?|clock|expir\w*|ends?|hurry|urgent|rush\w*)\b/i,
  false_scarcity:
    /\b(stock|left|remaining|viewing|watching|demand|scarc\w*|sell(ing)?|popular|people)\b/i,
  hidden_costs: /\b(fees?|charges?|surcharges?|costs?|totals?|price|pay\w*|extra)\b/i,
  obstruction:
    /\b(cancel\w*|leave|leaving|quit|stop|unsubscrib\w*|hard(er)?|hidden|buried|block\w*|clos\w*|pop-?ups?|way out|escape)\b/i,
  confirmshaming: /\b(guilt\w*|shame\w*|embarrass\w*|decline|no thanks|bad|wording|pressur\w*)\b/i,
  sneaking: /\b(ticked|checked|pre-?\w+|selected|opt\w*|untick\w*|automatically|added|default)\b/i,
  price_bait:
    /\b(prices?|pay\w*|cost\w*|cheap\w*|deal|saving|save|rebate|conditions?|small print|item|each)\b/i,
  // [Ember, 1 Dec 2026]
  trick_wording:
    /\b(word\w*|negative\w*|confus\w*|opposite|means?|tick\w*|box(es)?|choice|mislead\w*)\b/i,
  forced_continuity:
    /\b(subscri\w*|recurring|renew\w*|monthly|membership|charged?|trial|button)\b/i,
  disguised_ads: /\b(ad|ads|advert\w*|sponsored|paid|promoted|label\w*|listing)\b/i,
};

/** True when the line describes some other trick and not the one it is about. */
function describesAnotherTrick(explanation: string, pattern: CandidatePayload['pattern']): boolean {
  // [Ember, 30 Nov 2026] Field test: a pre-ticked box was explained as a countdown,
  // and the stray word "automatically" passed it as being about the box. A timer
  // named on a row that is not a countdown is always the prompt's example copied.
  if (pattern !== 'fake_urgency' && /\b(timers?|countdowns?)\b/i.test(explanation)) return true;
  let other = false;
  for (const [name, words] of Object.entries(TRICK_WORDS)) {
    if (!words.test(explanation)) continue;
    if (name === pattern) return false;
    other = true;
  }
  return other;
}

export function isUsableExplanation(explanation: string, candidate: CandidatePayload): boolean {
  const words = (t: string): string[] => t.toLowerCase().match(/[a-z']+/g) ?? [];
  const said = words(explanation);
  // [Ember, 6 Dec 2026] Room to state a measurement (the prompt asks for 24 words), and
  // no number the browser did not send: a figure in an explanation is a measured one.
  if (said.length === 0 || said.length > 28) return false;
  if (!onlyKnownNumbers(explanation, [candidate.text, ...candidate.evidence])) return false;
  if (describesAnotherTrick(explanation, candidate.pattern)) return false;
  const site = new Set(words(candidate.text));
  const echoed = said.filter((w) => w.length > 3 && site.has(w)).length;
  const meaningful = said.filter((w) => w.length > 3).length;
  return meaningful === 0 || echoed / meaningful < 0.5;
}

function remember(key: string, answer: Answer): void {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, answer);
}

/** Asks Granite about candidates not already cached; returns answers by candidate id.
 *  One batched request either way: on a CPU, parallel requests each re-read the prompt
 *  and were measured slower (5 candidates: 50 s in parallel against 11 s batched). */
async function ask(
  backend: 'ollama' | 'watsonx',
  misses: CandidatePayload[],
): Promise<Map<string, Answer>> {
  const answer =
    backend === 'watsonx'
      ? await callWatsonx(misses)
      : GraniteResponseSchema.parse(await callOllama(misses));
  const sent = new Map(misses.map((c) => [c.id, c]));
  const found = new Map<string, Answer>();
  for (const { id, ...rest } of answer.results) {
    const candidate = sent.get(id);
    if (!candidate) continue;
    const explanation = rest.explanation.trim();
    // An unusable explanation keeps Granite's verdict but drops its wording; the
    // extension then shows its own plain explanation for the pattern (merge.ts).
    found.set(id, {
      ...rest,
      explanation: isUsableExplanation(explanation, candidate) ? explanation : '',
    });
  }
  return found;
}

/** Throws when Granite is unreachable or its answer fails validation; the server
 *  turns that into a 502 so the extension shows its offline fallback (§4.4). */
export async function callGranite(
  candidates: CandidatePayload[],
  backend: Backend = selectBackend(),
): Promise<GraniteResponse> {
  if (backend === 'mock') return mockClassify(candidates);

  const keys = candidates.map((c) => cacheKey(backend, c));
  const misses = candidates.filter((_, i) => !cache.has(keys[i] ?? ''));
  if (misses.length > 0) {
    const fresh = await ask(backend, misses);
    candidates.forEach((c, i) => {
      const answer = fresh.get(c.id);
      if (answer) remember(keys[i] ?? '', answer);
    });
  }

  // Only answers about candidates we sent come back, under this scan's ids.
  const results = candidates.flatMap((c, i): Result[] => {
    const answer = cache.get(keys[i] ?? '');
    return answer ? [{ ...answer, id: c.id }] : [];
  });
  return { results };
}
