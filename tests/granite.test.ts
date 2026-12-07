// [Ember, 30 Nov 2026] Tests for the Granite backend choice, the answer cache,
// the local Ollama call and the background proxy client.
import { describe, it, expect, vi } from 'vitest';
import { selectBackend, callGranite, isUsableExplanation } from '../proxy/src/granite.js';
import { callOllama } from '../proxy/src/ollama.js';
import { callProxy } from '../extension/src/proxyClient.js';
import type { CandidatePayload } from '../extension/src/types.js';

const cands = (ids: string[]): CandidatePayload[] =>
  ids.map((id, i) => ({
    id,
    pattern: 'sneaking',
    text: `Protection plan ${String(i)}`,
    context: 'Cart',
    evidence: ['PROOF: defaultChecked=true'],
  }));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('selectBackend', () => {
  it('uses local Granite when there is no watsonx key', () => {
    expect(selectBackend({})).toBe('ollama');
  });
  it('uses watsonx.ai when a key is set', () => {
    expect(selectBackend({ WATSONX_API_KEY: 'x' })).toBe('watsonx');
  });
  it('honours an explicit choice and the legacy mock flag', () => {
    expect(selectBackend({ GRANITE_BACKEND: 'ollama', WATSONX_API_KEY: 'x' })).toBe('ollama');
    expect(selectBackend({ WATSONX_MOCK: '1' })).toBe('mock');
  });
});

describe('callOllama', () => {
  it('asks Granite for structured JSON at temperature 0 and parses the reply', async () => {
    const answer = { results: [] };
    const fetchMock = vi.fn(() =>
      Promise.resolve(jsonResponse({ message: { content: JSON.stringify(answer) } })),
    );
    const out = await callOllama(cands(['c1']), fetchMock);
    expect(out).toEqual(answer);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    const sent = JSON.parse(init.body as string) as {
      format: unknown;
      options: { temperature: number };
      stream: boolean;
    };
    expect(sent.options.temperature).toBe(0);
    expect(sent.stream).toBe(false);
    expect(sent.format).toBeTypeOf('object');
  });
});

describe('callGranite cache', () => {
  it('replays a cached answer onto the new scan ids', async () => {
    const reply = (ids: string[]) => ({
      message: {
        content: JSON.stringify({
          results: ids.map((id) => ({
            id,
            pattern: 'sneaking',
            isDarkPattern: true,
            confidence: 0.9,
            explanation: '  Ticked for you.  ',
          })),
        }),
      },
    });
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      const sent = JSON.parse(init.body as string) as { messages: { content: string }[] };
      const ids = (JSON.parse(sent.messages[1]?.content ?? '[]') as { id: string }[]).map(
        (c) => c.id,
      );
      return Promise.resolve(jsonResponse(reply([...ids, 'ghost'])));
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const first = await callGranite(cands(['a1', 'a2']), 'ollama');
      expect(first.results.map((r) => r.id)).toEqual(['a1', 'a2']);
      expect(first.results[0]?.explanation).toBe('Ticked for you.');
      const second = await callGranite(cands(['z9', 'z8']), 'ollama');
      expect(second.results.map((r) => r.id)).toEqual(['z9', 'z8']);
      // One batched request the first time; none for the replay.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('throws on an invalid Granite answer so the server can return 502', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse({ message: { content: '{"results":"nope"}' } }))),
    );
    try {
      const fresh = cands(['q1']).map((c) => ({ ...c, text: 'Never seen before' }));
      await expect(callGranite(fresh, 'ollama')).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('callProxy (background worker)', () => {
  const ok = {
    results: [
      { id: 'c1', pattern: 'sneaking', isDarkPattern: true, confidence: 0.9, explanation: 'x' },
      { id: 'zz', pattern: 'sneaking', isDarkPattern: true, confidence: 0.9, explanation: 'y' },
    ],
  };

  it('returns validated results for the candidates it sent', async () => {
    const f = vi.fn(() => Promise.resolve(jsonResponse(ok)));
    const out = await callProxy(cands(['c1']), f, 'http://p/classify');
    expect(out.offline).toBe(false);
    expect(out.results.map((r) => r.id)).toEqual(['c1']);
  });

  it('goes offline after a 502 and one retry', async () => {
    const f = vi.fn(() => Promise.resolve(jsonResponse({ error: 'x' }, 502)));
    const out = await callProxy(cands(['c1']), f, 'http://p/classify');
    expect(out).toEqual({ results: [], offline: true });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('goes offline when the proxy is down', async () => {
    const f = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    const out = await callProxy(cands(['c1']), f, 'http://p/classify');
    expect(out.offline).toBe(true);
  });

  it('does not call the proxy with nothing to classify', async () => {
    const f = vi.fn();
    const out = await callProxy([], f, 'http://p/classify');
    expect(out).toEqual({ results: [], offline: false });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('isUsableExplanation: the right trick', () => {
  // [Ember] Real Granite (granite4:micro) answers from the live run of 30 Nov 2026.
  const about = (pattern: CandidatePayload['pattern']): CandidatePayload => ({
    id: 'c1',
    pattern,
    text: 'x',
    context: '',
    evidence: [],
  });
  it('rejects the countdown example copied onto a pre-ticked box', () => {
    expect(
      isUsableExplanation(
        "Timer restarts when you reload, so deadline isn't real.",
        about('sneaking'),
      ),
    ).toBe(false);
  });
  it.each([
    ['sneaking', 'Pre-checked, hard to see, adds emails.'],
    ['confirmshaming', 'Guilt makes paying full price feel easier.'],
    [
      'obstruction',
      "Cancel button is harder to click than 'keep' button, making it harder to leave.",
    ],
    [
      'hidden_costs',
      "The service fee isn't shown until checkout, making the total higher than advertised.",
    ],
    ['fake_urgency', "This timer restarts when you reload, so the deadline isn't real."],
    ['false_scarcity', 'The stock count changes on every visit, so the shortage is not real.'],
  ] as const)('keeps a fitting %s line', (pattern, line) => {
    expect(isUsableExplanation(line, about(pattern))).toBe(true);
  });
});

describe('isUsableExplanation', () => {
  const c: CandidatePayload = {
    id: 'c1',
    pattern: 'false_scarcity',
    text: 'Only 2 left in stock — order soon!',
    context: '',
    evidence: [],
  };
  it('rejects an echo of the site copy', () => {
    expect(isUsableExplanation('Only 2 left in stock — order soon!', c)).toBe(false);
  });
  // [Ember, 6 Dec 2026] Step 10: 28 words, and only numbers the browser sent.
  it('accepts 28 words and rejects 29', () => {
    expect(isUsableExplanation('apple '.repeat(28), c)).toBe(true);
    expect(isUsableExplanation('apple '.repeat(29), c)).toBe(false);
  });
  it('accepts a measurement stated with its own numbers, and refuses an invented one', () => {
    const timer: CandidatePayload = {
      id: 'c2',
      pattern: 'fake_urgency',
      text: 'Offer ends in 04:59',
      context: '',
      evidence: [
        'PROOF: timer-reset — was 299s, now 300s after 30s',
        'MEASURED: Timer went from 4:59 back up to 5:00 after a reload',
      ],
    };
    expect(
      isUsableExplanation(
        'The timer went from 4:59 back up to 5:00 after a reload, so the deadline is not real.',
        timer,
      ),
    ).toBe(true);
    expect(
      isUsableExplanation(
        'The timer restarts every 10 minutes, so the deadline is not real.',
        timer,
      ),
    ).toBe(false);
    expect(isUsableExplanation('Only 2 remain in stock, a claim made to push you.', c)).toBe(true);
    expect(isUsableExplanation('9 in 10 shops invent low stock to push you.', c)).toBe(false);
  });
  it('accepts a real explanation', () => {
    expect(
      isUsableExplanation(
        'The stock count changes on every visit, so the shortage is not real.',
        c,
      ),
    ).toBe(true);
  });
});
