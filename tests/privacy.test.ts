// [Ember, 6 Dec 2026] Step 9: what is removed before anything leaves the page, what is
// never sent, and where Granite ran.
import { describe, expect, it, vi } from 'vitest';
import { buildPayload, redact } from '../extension/src/classify.js';
import { callProxy } from '../extension/src/proxyClient.js';
import { PRIVACY, PRIVACY_PARTS } from '../extension/src/privacyText.js';
import type { Candidate } from '../extension/src/types.js';

describe('redact', () => {
  it.each([
    ['Call 555 123 4567 today', 'Call [number] today'],
    ['Ring +1 (555) 123-4567 now', 'Ring [number] now'],
    ['Phone 020 7946 0958.', 'Phone [number].'],
    ['Order 1234567 has shipped', 'Order [number] has shipped'],
    ['Card 4111 1111 1111 1111', 'Card [number]'],
    ['Ref 12-34-56-78', 'Ref [number]'],
    ['Write to sam@example.com', 'Write to [email]'],
  ])('%s', (text, out) => {
    expect(redact(text)).toBe(out);
  });

  it.each([
    'Only 3 left at $1,299.00',
    'Was $24.99, now $19.99',
    'Ends in 02:14:59',
    'Arrives 12 to 15 Dec',
    '4.8 stars from 2,310 reviews',
    'Save 20% on orders over $50.00 - 3 days only',
    '123456 sold',
  ])('leaves a price, a clock and a count alone: %s', (text) => {
    expect(redact(text)).toBe(text);
  });
});

describe('buildPayload', () => {
  const cand = (id: string, text: string): Candidate => ({
    id,
    pattern: 'fake_urgency',
    text,
    context: 'Account 12345678',
    evidence: ['phone=555-123-4567'],
    proof: false,
    heuristicScore: 0.5,
    el: document.createElement('p'),
  });

  it.each([
    'Hi Sarah, your basket is about to expire',
    'Welcome back, Tom! Only 2 left',
    'Dear Priya, last chance',
    'hello Sam your offer ends soon',
  ])('does not send a line that greets the buyer by name: %s', (text) => {
    expect(buildPayload([cand('c1', text), cand('c2', 'Only 2 left')]).map((c) => c.id)).toEqual([
      'c2',
    ]);
  });

  // [Ember, 6 Dec 2026] Step 10: the measurement goes with the candidate, and only then.
  it('adds a MEASURED line when the browser measured something, and none otherwise', () => {
    const proven = {
      ...cand('c1', 'Offer ends in 04:59'),
      evidence: ['PROOF: timer-reset — was 299s, now 300s after 30s'],
    };
    const [timer, plain] = buildPayload([proven, { ...cand('c2', 'Only 2 left'), evidence: [] }]);
    expect(timer?.evidence).toEqual([
      'PROOF: timer-reset — was 299s, now 300s after 30s',
      'MEASURED: Timer went from 4:59 back up to 5:00 after a reload',
    ]);
    expect(plain?.evidence).toEqual([]);
  });

  it('sends a greeting that names nobody, with its numbers removed', () => {
    const [sent] = buildPayload([cand('c1', 'Hi there, hurry: call 555 123 4567')]);
    expect(sent).toMatchObject({
      text: 'Hi there, hurry: call [number]',
      context: 'Account [number]',
      evidence: ['phone=[number]'],
    });
  });
});

describe('where Granite ran', () => {
  const body = (backend?: string): Response =>
    new Response(JSON.stringify({ results: [], ...(backend ? { backend } : {}) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  const one = [{ id: 'c1', pattern: 'sneaking' as const, text: 'x', context: '', evidence: [] }];

  it('keeps the backend the proxy names, and does without one from an older proxy', async () => {
    const local = await callProxy(
      one,
      vi.fn(() => Promise.resolve(body('ollama'))),
      'http://p',
    );
    expect(local.backend).toBe('ollama');
    const old = await callProxy(
      one,
      vi.fn(() => Promise.resolve(body())),
      'http://p',
    );
    expect(old).toEqual({ results: [], offline: false, backend: undefined });
  });

  it('refuses a reply naming a backend it does not know', async () => {
    const out = await callProxy(
      one,
      vi.fn(() => Promise.resolve(body('elsewhere'))),
      'http://p',
    );
    expect(out.offline).toBe(true);
  });
});

describe('the privacy wording', () => {
  it('has five parts, each a full sentence, each with a heading', () => {
    expect(PRIVACY_PARTS.map((p) => p.key)).toEqual(['sent', 'kept', 'never', 'optional', 'uses']);
    for (const part of PRIVACY_PARTS) expect(PRIVACY[part.key]).toMatch(/^[A-Z].+\.$/);
  });
});
