import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimit, extractClientIp, hashIp, writeAuditLog } from '../_shared/rateLimiter.ts';

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (!isOriginAllowed(req)) {
    return jsonResponse(req, { error: 'CORS origin denied.' }, 403);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  const ip = extractClientIp(req);
  const ipHash = await hashIp(ip);

  const rl = await checkRateLimit(supabaseAdmin, {
    bucketKey: `analytics:${ipHash}`,
    maxAttempts: 60,
    windowSeconds: 60
  });

  if (!rl.allowed) {
    await writeAuditLog(supabaseAdmin, {
      ipHash,
      eventType: 'rate_limit_exceeded',
      metadata: { endpoint: 'record-analytics', retryAfter: rl.retryAfterSeconds }
    });
    return jsonResponse(req, { error: 'Analytics rate limit exceeded.' }, 429);
  }

  let body: { flipbookId?: string; eventType?: string; pageNumber?: number; device?: string; durationSeconds?: number };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid payload.' }, 400);
  }

  if (!body.flipbookId) {
    return jsonResponse(req, { error: 'flipbookId is required.' }, 400);
  }

  await supabaseAdmin.from('reader_analytics').insert({
    flipbook_id: body.flipbookId,
    event_type: body.eventType || 'view',
    page_number: body.pageNumber ?? null,
    device: body.device || 'desktop',
    duration_seconds: body.durationSeconds ?? null,
    ip_hash: ipHash
  });

  return jsonResponse(req, { success: true });
});
