// Tripwire proxy – watsonx.ts
// IAM token exchange + watsonx.ai Granite chat call.
// Supports mock mode: set WATSONX_API_KEY="" or WATSONX_MOCK=1.
import { z } from 'zod';
import type { CandidatePayload } from './prompt.js';
import { SYSTEM_MESSAGE, buildUserMessage } from './prompt.js';

// ─── IAM token cache ─────────────────────────────────────────────────────────

interface IamToken {
  access_token: string;
  expiresAtMs: number;
}

let iamTokenCache: IamToken | null = null;

async function getIamToken(apiKey: string): Promise<string> {
  const now = Date.now();
  if (iamTokenCache && now < iamTokenCache.expiresAtMs) {
    return iamTokenCache.access_token;
  }

  const params = new URLSearchParams();
  params.set('grant_type', 'urn:ibm:params:oauth:grant-type:apikey');
  params.set('apikey', apiKey);

  const res = await fetch('https://iam.cloud.ibm.com/identity/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!res.ok) {
    throw new Error(`IAM token exchange failed: ${String(res.status)}`);
  }

  const IamResponseSchema = z.object({
    access_token: z.string(),
    expires_in: z.number(),
  });

  const json: unknown = await res.json();
  const parsed = IamResponseSchema.parse(json);

  // Cache until 5 minutes before expiry
  iamTokenCache = {
    access_token: parsed.access_token,
    expiresAtMs: now + (parsed.expires_in - 300) * 1000,
  };

  return parsed.access_token;
}

// ─── Granite response schema ─────────────────────────────────────────────────

const GraniteResultSchema = z.object({
  id: z.string(),
  pattern: z.string(),
  isDarkPattern: z.boolean(),
  confidence: z.number().min(0).max(1),
  explanation: z.string(),
});

export const GraniteResponseSchema = z.object({
  results: z.array(GraniteResultSchema),
});

export type GraniteResponse = z.infer<typeof GraniteResponseSchema>;

// ─── Main call ───────────────────────────────────────────────────────────────

/** [Ember, 1 Dec 2026] One chat turn with Granite on watsonx.ai; returns its text. */
export async function watsonxChat(system: string, user: string, maxTokens = 2048): Promise<string> {
  const apiKey = process.env.WATSONX_API_KEY ?? '';
  const watsonxUrl = process.env.WATSONX_URL ?? 'https://us-south.ml.cloud.ibm.com';
  const projectId = process.env.WATSONX_PROJECT_ID ?? '';
  const modelId = process.env.WATSONX_MODEL_ID ?? 'ibm/granite-3-8b-instruct';
  const apiVersion = '2024-05-31';

  const iamToken = await getIamToken(apiKey);
  const res = await fetch(`${watsonxUrl}/ml/v1/text/chat?version=${apiVersion}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${iamToken}` },
    body: JSON.stringify({
      model_id: modelId,
      project_id: projectId,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0,
      max_tokens: maxTokens,
    }),
  });
  if (!res.ok) throw new Error(`Granite chat call failed: ${String(res.status)}`);

  const WatsonxChatResponseSchema = z.object({
    choices: z.array(z.object({ message: z.object({ content: z.string() }) })),
  });
  const parsed = WatsonxChatResponseSchema.parse(await res.json());
  return parsed.choices[0]?.message.content ?? '';
}

/** watsonx.ai backend. [Ember] Mock mode and backend choice moved to granite.ts. */
export async function callWatsonx(candidates: CandidatePayload[]): Promise<GraniteResponse> {
  const content = (await watsonxChat(SYSTEM_MESSAGE, buildUserMessage(candidates))) || '{}';
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new Error('Granite returned non-JSON content');
  }
  return GraniteResponseSchema.parse(json);
}
