// Tripwire proxy – report.ts
// [Ember, 1 Dec 2026] The evidence pack's summary. The extension sends only the facts
// it measured (never the page address or the site's name: the site is "the website"
// here, and the extension puts the name back on the device). Granite writes three or
// four plain sentences a shopper can file with a consumer body. Every line is checked:
// no legal conclusions, nothing the facts do not say; otherwise a summary built from
// the facts themselves is used.
import { z } from 'zod';
import { OLLAMA_MODEL, OLLAMA_URL } from './ollama.js';
import type { Backend } from './granite.js';
import { watsonxChat } from './watsonx.js';

export const ReportRequestSchema = z.object({
  facts: z.array(z.string().min(1).max(300)).min(1).max(15),
});

// [Ember, 10 Dec 2026] One to four sentences: asked for three on a single fact,
// Granite filled the room with guesses.
export const REPORT_SYSTEM = `\
You write the summary paragraph of a shopper's report about a shopping website,
for a consumer-protection body. You are given facts that a browser extension measured.

Rules:
- One to four sentences, at most 90 words, plain British English, first person
  ("I visited the website...").
- Use only the facts given. Do not add numbers, dates, names or claims of your own.
- Call the site "the website". Never name a company.
- Say each fact once, then stop. Do not add what it means or what it may lead to.
- Describe what was seen. Do not say anything was illegal, unlawful, a breach, a
  violation, fraud or a scam, and do not guess anyone's intent.
- No greeting, no sign-off, no headings, no lists. Plain text only.`;

// [Ember, 10 Dec 2026] "covertly" is a guess at intent too.
export const LEGAL_WORDS =
  /\b(illegal\w*|unlawful\w*|breach\w*|violat\w*|covert\w*|fraud\w*|scam\w*|criminal\w*|deliberately|intentionally|lie[sd]?|lying)\b/i;

/** [Ember, 6 Dec 2026] Every number in the text comes from the facts: Granite may not
 *  invent one. Shared with the verdict sentence. */
export function onlyKnownNumbers(text: string, facts: string[]): boolean {
  const known = new Set(facts.join(' ').match(/\d+(?:[.,]\d+)?/g) ?? []);
  const said = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return said.every((n) => known.has(n));
}

/** True when Granite's paragraph is fit for the report. */
export function isUsableSummary(summary: string, facts: string[]): boolean {
  const words = summary.match(/[A-Za-z0-9'.,£$%]+/g) ?? [];
  if (words.length < 12 || words.length > 110) return false;
  if (LEGAL_WORDS.test(summary)) return false;
  if (/^\s*(#|-|\*|\d+\.)/m.test(summary)) return false;
  return onlyKnownNumbers(summary, facts);
}

/** The summary built from the facts alone, for a mock backend or a rejected answer. */
export function plainSummary(_facts: string[]): string {
  return 'I visited the website and used Tripwire, a browser extension, to check the page. It recorded the observations listed below, with the time they were made. I would like these practices to be looked at.';
}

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
      options: { temperature: 0, num_predict: 220 },
      messages: [
        { role: 'system', content: REPORT_SYSTEM },
        { role: 'user', content: factList(facts) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama report call failed: ${String(res.status)}`);
  const body = (await res.json()) as { message?: { content?: string } };
  return (body.message?.content ?? '').trim();
}

/** Returns the paragraph and whether Granite wrote it. Never throws for a bad answer:
 *  the facts are the report; the paragraph only introduces them. */
export async function writeSummary(
  facts: string[],
  backend: Backend,
  fetchImpl: typeof fetch = fetch,
): Promise<{ summary: string; byGranite: boolean }> {
  if (backend === 'mock') return { summary: plainSummary(facts), byGranite: false };
  try {
    const raw =
      backend === 'watsonx'
        ? await watsonxChat(REPORT_SYSTEM, factList(facts), 300)
        : await askOllama(facts, fetchImpl);
    const summary = raw.replace(/\s+/g, ' ').trim();
    if (isUsableSummary(summary, facts)) return { summary, byGranite: true };
  } catch {
    /* Granite unreachable: the plain summary follows */
  }
  return { summary: plainSummary(facts), byGranite: false };
}
