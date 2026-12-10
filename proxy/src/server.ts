// Tripwire proxy – server.ts
// Plain node:http server. Deployable to IBM Cloud Code Engine as a container.
// Protections: origin check, body cap (32 KB), candidate cap (25), rate limit (120 req/min/IP).

import http from 'node:http';
import { z } from 'zod';
import { GraniteResponseSchema } from './watsonx.js';
import { callGranite, describeBackend, selectBackend } from './granite.js';
import { ReportRequestSchema, writeSummary } from './report.js';
import { VerdictRequestSchema, writeVerdict } from './verdict.js';
import { DomainRequestSchema, lookUpDomain } from './domainAge.js';
import { BuyersRequestSchema, readBuyers } from './buyers.js';

// ─── Config ──────────────────────────────────────────────────────────────────

const PORT = Number(process.env.PORT ?? 3001);
const BODY_LIMIT = 32 * 1024; // 32 KB
const CANDIDATE_LIMIT = 25;
// [Ember, 6 Dec 2026] Was 30, from when a scan was one request. A scan is now up to four
// (classify, verdict, buyers, public records), so 30 refused the eighth scan in a minute
// and the panel fell back to its offline check. 120 is thirty scans a minute.
const RATE_LIMIT = 120; // per minute per IP
const EXTENSION_ID = process.env.TRIPWIRE_EXTENSION_ID ?? '';

const BACKEND = selectBackend();
console.log(`[Tripwire proxy] ${describeBackend(BACKEND)}`);

// ─── Rate limiter (in-memory) ─────────────────────────────────────────────────

interface RateEntry {
  count: number;
  resetAt: number;
}

const rateMap = new Map<string, RateEntry>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  let entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + 60_000 };
  }
  entry.count++;
  rateMap.set(ip, entry);
  return entry.count <= RATE_LIMIT;
}

// ─── Request schema ───────────────────────────────────────────────────────────

const CandidatePayloadSchema = z.object({
  id: z.string(),
  pattern: z.string(),
  text: z.string().max(280),
  context: z.string().max(400),
  evidence: z.array(z.string()),
});

const RequestBodySchema = z.object({
  candidates: z.array(CandidatePayloadSchema),
});

// ─── CORS / origin helpers ────────────────────────────────────────────────────

function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  if (!EXTENSION_ID) return true; // dev mode — allow all
  return origin === `chrome-extension://${EXTENSION_ID}`;
}

function corsHeaders(origin: string | undefined): Record<string, string> {
  if (allowedOrigin(origin)) {
    return {
      'Access-Control-Allow-Origin': origin ?? '',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
  }
  return {};
}

// ─── Helper: read body ────────────────────────────────────────────────────────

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

// ─── Helper: JSON response ────────────────────────────────────────────────────

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': String(Buffer.byteLength(json)),
    ...extraHeaders,
  });
  res.end(json);
}

// ─── Server ───────────────────────────────────────────────────────────────────

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  const cors = corsHeaders(origin);
  const ip = req.socket.remoteAddress ?? 'unknown';

  // Preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    res.end();
    return;
  }

  // POST /classify, and [Ember, 1 Dec 2026] POST /report for the evidence pack and
  // POST /domain for the domain-age lookup (only when the shopper turned it on).
  if (
    req.method !== 'POST' ||
    // [Ember, 6 Dec 2026] POST /verdict: the verdict sentence, from the brief's facts.
    (req.url !== '/classify' &&
      req.url !== '/report' &&
      req.url !== '/domain' &&
      req.url !== '/verdict' &&
      req.url !== '/buyers')
  ) {
    sendJson(res, 404, { error: 'Not found' }, cors);
    return;
  }

  // Origin check
  if (!allowedOrigin(origin)) {
    sendJson(res, 403, { error: 'Forbidden: invalid origin' });
    return;
  }

  // Rate limit
  if (!checkRateLimit(ip)) {
    sendJson(res, 429, { error: 'Rate limit exceeded' }, cors);
    return;
  }

  // Read body
  readBody(req)
    .then(async (rawBody) => {
      let json: unknown;
      try {
        json = JSON.parse(rawBody);
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON' }, cors);
        return;
      }

      if (req.url === '/domain') {
        const asked = DomainRequestSchema.safeParse(json);
        if (!asked.success) {
          sendJson(res, 400, { error: 'Invalid request body' }, cors);
          return;
        }
        try {
          // [Ember, 6 Dec 2026] The test suite must not call the registry or the archive.
          if (process.env.PUBLIC_RECORDS === 'off') throw new Error('Public records are off');
          sendJson(res, 200, await lookUpDomain(asked.data.domain), cors);
        } catch {
          sendJson(res, 502, { error: 'Registry unavailable' }, cors);
        }
        return;
      }

      // [Ember, 6 Dec 2026] Past buyers' reviews, labelled. The log holds a count and a time.
      if (req.url === '/buyers') {
        const asked = BuyersRequestSchema.safeParse(json);
        if (!asked.success) {
          sendJson(res, 400, { error: 'Invalid request body' }, cors);
          return;
        }
        const started = Date.now();
        const read = await readBuyers(asked.data.reviews, BACKEND);
        console.log(
          `[Tripwire proxy] buyers, ${String(asked.data.reviews.length)} reviews, ${String(Date.now() - started)} ms`,
        );
        sendJson(res, 200, read, cors);
        return;
      }

      if (req.url === '/verdict') {
        const asked = VerdictRequestSchema.safeParse(json);
        if (!asked.success) {
          sendJson(res, 400, { error: 'Invalid request body' }, cors);
          return;
        }
        const started = Date.now();
        const written = await writeVerdict(asked.data.facts, BACKEND);
        console.log(`[Tripwire proxy] verdict, ${String(Date.now() - started)} ms`);
        sendJson(res, 200, written, cors);
        return;
      }

      if (req.url === '/report') {
        const asked = ReportRequestSchema.safeParse(json);
        if (!asked.success) {
          sendJson(res, 400, { error: 'Invalid request body' }, cors);
          return;
        }
        const started = Date.now();
        const written = await writeSummary(asked.data.facts, BACKEND);
        console.log(
          `[Tripwire proxy] report, ${String(asked.data.facts.length)} facts, ${String(Date.now() - started)} ms`,
        );
        sendJson(res, 200, written, cors);
        return;
      }

      const parsed = RequestBodySchema.safeParse(json);
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid request body' }, cors);
        return;
      }

      // Trim to 25 candidates
      let candidates = parsed.data.candidates;
      if (candidates.length > CANDIDATE_LIMIT) {
        candidates = candidates.slice(0, CANDIDATE_LIMIT);
      }

      // [Ember] A Granite failure is a 502, not an empty 200: an empty 200 would hide
      // the offline note and silently drop every finding without a proof (§4.4).
      const started = Date.now();
      try {
        const validated = GraniteResponseSchema.parse(await callGranite(candidates, BACKEND));
        console.log(
          `[Tripwire proxy] ${String(candidates.length)} candidates, ${String(Date.now() - started)} ms`,
        );
        // [Ember, 6 Dec 2026] The panel says where Granite ran: here, or on watsonx.ai.
        sendJson(res, 200, { ...validated, backend: BACKEND }, cors);
      } catch {
        console.log(
          `[Tripwire proxy] Granite unavailable after ${String(Date.now() - started)} ms`,
        );
        sendJson(res, 502, { error: 'Granite unavailable' }, cors);
      }
    })
    .catch((err: unknown) => {
      if (err instanceof Error && err.message === 'BODY_TOO_LARGE') {
        sendJson(res, 413, { error: 'Request body too large' }, cors);
      } else {
        sendJson(res, 500, { error: 'Internal server error' }, cors);
      }
    });
});

// [Ember, 10 Dec 2026] This computer only: on all addresses, anyone on the same Wi-Fi could
// send it work (the Origin header is easy to forge outside a browser). Windows Chrome
// still reaches it under WSL's mirrored networking (checked with curl.exe, 10 Dec).
server.listen(PORT, '127.0.0.1', () => {
  console.log(`[Tripwire proxy] Listening on port ${String(PORT)}`);
});

export { server };
