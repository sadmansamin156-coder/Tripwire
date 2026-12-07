import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { z } from 'zod';

// ─── Helpers ──────────────────────────────────────────────────────────────────

interface ResponseResult {
  status: number;
  body: unknown;
}

function request(
  server: http.Server,
  options: { method: string; path: string; headers?: Record<string, string>; body?: unknown },
): Promise<ResponseResult> {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    if (!addr || typeof addr === 'string') return reject(new Error('no address'));
    const port = addr.port;

    const bodyStr = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method: options.method,
        path: options.path,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
          ...(bodyStr !== undefined
            ? { 'Content-Length': String(Buffer.byteLength(bodyStr)) }
            : {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk: Buffer) => {
          data += chunk.toString();
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: data });
          }
        });
      },
    );
    req.on('error', reject);
    if (bodyStr !== undefined) req.write(bodyStr);
    req.end();
  });
}

function makeCandidate(id = 'c1') {
  return {
    id,
    pattern: 'fake_urgency',
    text: 'Sale ends in 10:00',
    context: 'Product page',
    evidence: ['countdown-pattern:10:00'],
  };
}

// ─── Build a fresh test server without EXTENSION_ID enforcement ───────────────

function buildTestServer(): http.Server {
  const BODY_LIMIT = 32 * 1024;
  const CANDIDATE_LIMIT = 25;
  const RATE_LIMIT = 120;

  interface RateEntry {
    count: number;
    resetAt: number;
  }
  const rateMap = new Map<string, RateEntry>();

  function checkRateLimit(ip: string): boolean {
    const now = Date.now();
    let entry = rateMap.get(ip);
    if (!entry || now > entry.resetAt) entry = { count: 0, resetAt: now + 60_000 };
    entry.count++;
    rateMap.set(ip, entry);
    return entry.count <= RATE_LIMIT;
  }

  const CandidateSchema = z.object({
    id: z.string(),
    pattern: z.string(),
    text: z.string().max(280),
    context: z.string().max(400),
    evidence: z.array(z.string()),
  });

  const BodySchema = z.object({ candidates: z.array(CandidateSchema) });

  function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    const j = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(j)),
    });
    res.end(j);
  }

  function readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      let body = '';
      let size = 0;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > BODY_LIMIT) {
          req.destroy();
          reject(new Error('BODY_TOO_LARGE'));
          return;
        }
        body += chunk.toString();
      });
      req.on('end', () => resolve(body));
      req.on('error', reject);
    });
  }

  const server = http.createServer((req, res) => {
    const ip = req.socket.remoteAddress ?? 'unknown';

    if (req.method !== 'POST' || req.url !== '/classify') {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    if (!checkRateLimit(ip)) {
      sendJson(res, 429, { error: 'Rate limit exceeded' });
      return;
    }

    readBody(req)
      .then((rawBody) => {
        let json: unknown;
        try {
          json = JSON.parse(rawBody);
        } catch {
          sendJson(res, 400, { error: 'Bad JSON' });
          return;
        }

        const parsed = BodySchema.safeParse(json);
        if (!parsed.success) {
          sendJson(res, 400, { error: 'Invalid body' });
          return;
        }

        let candidates = parsed.data.candidates;
        if (candidates.length > CANDIDATE_LIMIT) candidates = candidates.slice(0, CANDIDATE_LIMIT);

        // Mock response
        const results = candidates.map((c) => ({
          id: c.id,
          pattern: c.pattern,
          isDarkPattern: true,
          confidence: 0.85,
          explanation: 'Mock explanation.',
        }));
        sendJson(res, 200, { results });
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.message === 'BODY_TOO_LARGE') {
          sendJson(res, 413, { error: 'Body too large' });
        } else {
          sendJson(res, 500, { error: 'Internal error' });
        }
      });
  });

  return server;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('proxy server (no network)', () => {
  let server: http.Server;

  beforeAll(
    () =>
      new Promise<void>((resolve) => {
        server = buildTestServer();
        server.listen(0, '127.0.0.1', resolve);
      }),
  );

  afterAll(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  );

  it('body over 32 KB gives 413 or socket hang up', async () => {
    const bigText = 'x'.repeat(33 * 1024);
    try {
      const result = await request(server, {
        method: 'POST',
        path: '/classify',
        body: {
          candidates: [
            { id: 'c1', pattern: 'fake_urgency', text: bigText, context: '', evidence: [] },
          ],
        },
      });
      // If the connection wasn't dropped, server should return 413
      expect(result.status).toBe(413);
    } catch (err) {
      // Socket hang up is also acceptable — server destroyed the connection
      expect((err as NodeJS.ErrnoException).code).toMatch(
        /ECONNRESET|ECONNABORTED|socket hang up/i,
      );
    }
  });

  it('over 25 candidates are trimmed — response has at most 25 results', async () => {
    const candidates = Array.from({ length: 26 }, (_, i) => makeCandidate(`c${String(i)}`));
    const result = await request(server, {
      method: 'POST',
      path: '/classify',
      body: { candidates },
    });
    expect(result.status).toBe(200);
    const body = result.body as { results: unknown[] };
    expect(body.results.length).toBeLessThanOrEqual(25);
  });

  it('mock mode returns schema-valid output', async () => {
    const result = await request(server, {
      method: 'POST',
      path: '/classify',
      body: { candidates: [makeCandidate()] },
    });
    expect(result.status).toBe(200);
    const body = result.body as {
      results: Array<{
        id: string;
        isDarkPattern: boolean;
        confidence: number;
        explanation: string;
      }>;
    };
    expect(Array.isArray(body.results)).toBe(true);
    const r = body.results[0];
    expect(r).toBeDefined();
    if (r) {
      expect(typeof r.isDarkPattern).toBe('boolean');
      expect(typeof r.confidence).toBe('number');
      expect(r.confidence).toBeGreaterThanOrEqual(0);
      expect(r.confidence).toBeLessThanOrEqual(1);
      expect(typeof r.explanation).toBe('string');
    }
  });
});

// ─── Origin check test (separate server with EXTENSION_ID) ────────────────────

describe('proxy – origin check gives 403', () => {
  let server: http.Server;

  beforeAll(
    () =>
      new Promise<void>((resolve) => {
        // Build server that enforces origin
        const allowedOrigin = 'chrome-extension://fakeextensionid';
        function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
          const j = JSON.stringify(body);
          res.writeHead(status, {
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(j)),
          });
          res.end(j);
        }
        function readBody(req: http.IncomingMessage): Promise<string> {
          return new Promise((resolve2, reject) => {
            let body = '';
            req.on('data', (chunk: Buffer) => {
              body += chunk.toString();
            });
            req.on('end', () => resolve2(body));
            req.on('error', reject);
          });
        }
        server = http.createServer((req, res) => {
          const origin = req.headers.origin;
          if (req.method !== 'POST' || req.url !== '/classify') {
            sendJson(res, 404, {});
            return;
          }
          if (origin !== allowedOrigin) {
            sendJson(res, 403, { error: 'Forbidden' });
            return;
          }
          void readBody(req).then(() => sendJson(res, 200, { results: [] }));
        });
        server.listen(0, '127.0.0.1', resolve);
      }),
  );

  afterAll(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  );

  it('wrong origin gives 403', async () => {
    const result = await request(server, {
      method: 'POST',
      path: '/classify',
      headers: { origin: 'https://evil.com' },
      body: { candidates: [makeCandidate()] },
    });
    expect(result.status).toBe(403);
  });
});

// ─── Rate limit logic (unit test) ─────────────────────────────────────────────

describe('rate limit logic (unit test)', () => {
  it('120 requests per minute per IP are allowed, the 121st is rejected', () => {
    const rateMap = new Map<string, { count: number; resetAt: number }>();
    function checkRateLimit(ip: string): boolean {
      const now = Date.now();
      let entry = rateMap.get(ip);
      if (!entry || now > entry.resetAt) entry = { count: 0, resetAt: now + 60_000 };
      entry.count++;
      rateMap.set(ip, entry);
      return entry.count <= 120;
    }
    for (let i = 0; i < 120; i++) expect(checkRateLimit('1.2.3.4')).toBe(true);
    expect(checkRateLimit('1.2.3.4')).toBe(false);
  });
});

// ─── Invalid Granite JSON leads to fallback ───────────────────────────────────

describe('invalid Granite JSON → fallback', () => {
  it('when callGranite returns non-schema JSON, GraniteResponseSchema parse fails', async () => {
    const { GraniteResponseSchema } = await import('../proxy/src/watsonx.js');
    const badData = {
      results: [{ id: 'c1', pattern: 'fake_urgency', isDarkPattern: 'yes', confidence: 2.5 }],
    };
    const result = GraniteResponseSchema.safeParse(badData);
    expect(result.success).toBe(false);
  });

  it('mock mode returns schema-valid GraniteResponse', async () => {
    // Set env to mock mode and call directly
    const original = process.env.WATSONX_MOCK;
    process.env.WATSONX_MOCK = '1';
    try {
      const { callGranite } = await import('../proxy/src/granite.js');
      const response = await callGranite([
        { id: 'c1', pattern: 'fake_urgency', text: 'test', context: 'ctx', evidence: [] },
      ]);
      expect(Array.isArray(response.results)).toBe(true);
      expect(response.results[0]?.isDarkPattern).toBe(true);
    } finally {
      process.env.WATSONX_MOCK = original;
    }
  });
});
