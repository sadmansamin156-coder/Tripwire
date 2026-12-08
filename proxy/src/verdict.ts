// Tripwire proxy – verdict.ts
// [Ember, 6 Dec 2026] The verdict sentence. The extension sends the brief's rows as
// facts ("Site (warning): …"), never the page address or the site's name. Granite
// weighs them and says, in one or two sentences, what matters most and what to do.
// The sentence is checked before it is used: its length, its numbers (each must come
// from the facts) and its words (no legal conclusions, nothing called fake). A mock
// backend, a failed call or an unusable answer gives null, and the extension then
// shows the sentence it wrote on the device.
import { z } from 'zod';
import { OLLAMA_MODEL, OLLAMA_URL } from './ollama.js';
import type { Backend } from './granite.js';
import { LEGAL_WORDS, onlyKnownNumbers } from './report.js';
import { watsonxChat } from './watsonx.js';

export const VerdictRequestSchema = z.object({
  facts: z.array(z.string().min(1).max(200)).min(1).max(6),
});

// [Ember, 6 Dec 2026] The plan's prompt, tightened after the live run: granite4:micro had
// read a countdown that reset as "a problem with the site's functionality", left out
// the card advice, read the facts back with their labels and called a site
// "legitimate". Hence the middle sentences, the two bans and one worked example (below).
export const VERDICT_SYSTEM = `\
You advise a person looking at a website. You are given up to six facts a browser extension measured, each marked clear, note or warning. Write one or two sentences, at most 40 words, plain British English, addressed to 'you'. Lead with the most serious fact, then say what to do. A warning is a way the website may mislead or pressure the reader, never a fault in how it works: say plainly what was measured. When the Site fact is a warning, tell the reader not to enter card details there; otherwise tell them to take their time. Use only the facts given; copy numbers and names exactly. Do not repeat the labels or the words in brackets. Never call the website safe, legitimate or trustworthy. Do not say scam, fraud, fake or illegal. No lists, no headings.`;

/** True when Granite's sentence is fit to show. */
export function isUsableVerdict(text: string, facts: string[]): boolean {
  const words = text.match(/[A-Za-z0-9'£$%]+/g) ?? [];
  if (words.length < 8 || words.length > 45) return false;
  if (LEGAL_WORDS.test(text) || /\bfake\w*/i.test(text)) return false;
  if (/^\s*(#|-|\*|\d+\.)/m.test(text)) return false;
  // The facts read back with their labels are not a verdict; nor may Tripwire vouch.
  if (/\((clear|note|warning)\)|^\s*you:/i.test(text)) return false;
  if (/\b(safe|legitimate|trustworthy|reputable|genuine|good to go|nothing to worry)\b/i.test(text))
    return false;
  // [Ember, 6 Dec 2026] Live, on the Demo Shop: "The timer read 14:59 after a reload,
  // indicating it's not a real site." Nor may Tripwire condemn: it states what it measured.
  if (/\b(not|isn't|aren't) (a |an )?real\b|\b(untrustworthy|unsafe|dishonest)\b/i.test(text))
    return false;
  // A warning about the site itself must reach the reader as advice about their card.
  if (facts.some((f) => f.startsWith('Site (warning)')) && !/\bcard\b/i.test(text)) return false;
  return onlyKnownNumbers(text, facts);
}

/** One worked example, given to the local model as a turn already answered: told in
 *  the prompt itself, granite4:micro read the facts back instead of answering. */
const EXAMPLE_FACTS = [
  'Site (clear): Nothing odd about this address',
  'Trackers (note): 2 trackers: Google, Meta',
  'Pressure (warning): 2 tricks, 1 proven: Ticked before you touched it',
];
const EXAMPLE_ANSWER =
  'A box was ticked before you touched it, one of 2 pressure tricks on this page. Take your time and untick anything you did not choose.';

const factList = (facts: string[]): string =>
  `Facts:\n${facts.map((f, i) => `${String(i + 1)}. ${f}`).join('\n')}`;

async function askOllama(facts: string[], fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      keep_alive: '30m',
      options: { temperature: 0, num_predict: 90 },
      messages: [
        { role: 'system', content: VERDICT_SYSTEM },
        { role: 'user', content: factList(EXAMPLE_FACTS) },
        { role: 'assistant', content: EXAMPLE_ANSWER },
        { role: 'user', content: factList(facts) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama verdict call failed: ${String(res.status)}`);
  const body = (await res.json()) as { message?: { content?: string } };
  return (body.message?.content ?? '').trim();
}

/** Granite's sentence, or null. Never throws: the brief stands without it. */
export async function writeVerdict(
  facts: string[],
  backend: Backend,
  fetchImpl: typeof fetch = fetch,
): Promise<{ verdict: string | null }> {
  if (backend === 'mock') return { verdict: null };
  try {
    const raw =
      backend === 'watsonx'
        ? await watsonxChat(VERDICT_SYSTEM, factList(facts), 120)
        : await askOllama(facts, fetchImpl);
    const verdict = raw.replace(/\s+/g, ' ').trim();
    if (isUsableVerdict(verdict, facts)) return { verdict };
  } catch {
    /* Granite unreachable: the device's own sentence stands */
  }
  return { verdict: null };
}
