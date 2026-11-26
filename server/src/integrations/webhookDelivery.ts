import type { WebhookEndpointRecord } from '../types/index.js';
import { signWebhookPayload } from '../utils/crypto.js';

export async function deliverWebhookBatch(
  endpoints: WebhookEndpointRecord[],
  eventType: string,
  data: Record<string, unknown>
): Promise<number> {
  const activeMatches = endpoints.filter((e) => e.active && e.events.includes(eventType));
  if (activeMatches.length === 0) return 0;

  const timestamp = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ event: eventType, timestamp, data });

  let delivered = 0;
  for (const ep of activeMatches) {
    try {
      const signature = signWebhookPayload(body, ep.secret, timestamp);
      const res = await fetch(ep.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Flipverse-Signature': `t=${timestamp},v1=${signature}`,
          'X-Flipverse-Event': eventType
        },
        body,
        signal: AbortSignal.timeout(6000)
      });
      if (res.ok) delivered++;
    } catch {
      void 0;
    }
  }
  return delivered;
}
