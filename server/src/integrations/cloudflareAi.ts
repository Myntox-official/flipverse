import { getServerEnv } from '../config/env.js';
import { pgRpc } from '../db/client.js';

const CF_MODEL = '@cf/meta/llama-3-8b-instruct';

export function isCloudflareAIConfigured(): boolean {
  const { cloudflareApiToken, cloudflareAccountId } = getServerEnv();
  return Boolean(cloudflareApiToken && cloudflareAccountId);
}

export async function callCloudflareAI(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens = 1024,
  temperature = 0.2
): Promise<string> {
  const { cloudflareAccountId: accountId, cloudflareApiToken: apiToken } = getServerEnv();
  if (!accountId || !apiToken) {
    throw new Error('Cloudflare Workers AI credentials missing.');
  }

  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CF_MODEL}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ messages, max_tokens: maxTokens, temperature }),
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Cloudflare AI API request failed with status ${response.status}: ${errText}`);
  }

  const json = (await response.json()) as { result?: { response?: unknown }; response?: unknown };
  const rawResponse = json?.result?.response || json?.response;
  if (typeof rawResponse !== 'string') {
    throw new Error('Invalid or unexpected response structure from Cloudflare Workers AI.');
  }
  return rawResponse.trim();
}

export async function retrieveVectorContext(flipbookId: string, question: string): Promise<string | null> {
  const { cloudflareAccountId: accountId, cloudflareApiToken: apiToken } = getServerEnv();
  if (!accountId || !apiToken) return null;

  try {
    const embRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-base-en-v1.5`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: [question.slice(0, 1500)] }),
        signal: AbortSignal.timeout(10000)
      }
    );
    if (!embRes.ok) return null;
    const embJson = (await embRes.json()) as { result?: { data?: number[][] } };
    const vec: number[] | undefined = embJson?.result?.data?.[0];
    if (!Array.isArray(vec) || vec.length === 0) return null;

    const matches = await pgRpc<Array<{ page_number: number; content: string; similarity: number }>>(
      'match_book_chunks',
      {
        target_flipbook_id: flipbookId,
        query_embedding: `[${vec.join(',')}]`,
        match_count: 6
      }
    );
    if (!matches || matches.length === 0) return null;

    return matches.map((m) => `[Page ${m.page_number}]\n${m.content}`).join('\n\n');
  } catch {
    return null;
  }
}
