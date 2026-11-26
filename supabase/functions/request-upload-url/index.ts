import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimit, extractClientIp, hashIp, writeAuditLog } from '../_shared/rateLimiter.ts';
import { verifyClerkBearerToken } from '../_shared/clerkAuth.ts';

const PLAN_QUOTAS: Record<string, { maxFlipbooks: number; maxStorageBytes: number }> = {
  free: { maxFlipbooks: 3, maxStorageBytes: 1000 * 1024 * 1024 },
  standard: { maxFlipbooks: -1, maxStorageBytes: 10000 * 1024 * 1024 },
  enterprise: { maxFlipbooks: -1, maxStorageBytes: 100000 * 1024 * 1024 }
};

const MAX_SINGLE_FILE_BYTES = 100 * 1024 * 1024;

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (!isOriginAllowed(req)) {
    return jsonResponse(req, { error: 'CORS origin denied.' }, 403);
  }

  let userId: string | null = null;
  try {
    userId = await verifyClerkBearerToken(req);
  } catch {
    return jsonResponse(req, { error: 'Authentication verification failed.' }, 401);
  }

  if (!userId) {
    return jsonResponse(req, { error: 'Unauthorized: Invalid Clerk session token.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  const ip = extractClientIp(req);
  const ipHash = await hashIp(ip);

  const rl = await checkRateLimit(supabaseAdmin, {
    bucketKey: `upload:${userId}:${ipHash}`,
    maxAttempts: 10,
    windowSeconds: 3600
  });

  if (!rl.allowed) {
    await writeAuditLog(supabaseAdmin, {
      userId,
      ipHash,
      eventType: 'rate_limit_exceeded',
      metadata: { endpoint: 'request-upload-url', retryAfter: rl.retryAfterSeconds }
    });
    return jsonResponse(
      req,
      { error: `Upload limit exceeded. Try again in ${rl.retryAfterSeconds}s.` },
      429
    );
  }

  let body: { fileSizeBytes?: number; mimeType?: string; magicHeaderHex?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON request payload.' }, 400);
  }

  const fileSizeBytes = Number(body.fileSizeBytes || 0);
  const mimeType = String(body.mimeType || '');
  const magicHeaderHex = String(body.magicHeaderHex || '').toLowerCase();

  if (mimeType !== 'application/pdf' || (magicHeaderHex && magicHeaderHex !== '255044462d')) {
    await writeAuditLog(supabaseAdmin, {
      userId,
      ipHash,
      eventType: 'pdf_upload_rejected_magic_bytes',
      metadata: { mimeType, magicHeaderHex }
    });
    return jsonResponse(req, { error: 'Rejected: File must be a valid PDF (%PDF- header).' }, 400);
  }

  if (fileSizeBytes <= 0 || fileSizeBytes > MAX_SINGLE_FILE_BYTES) {
    return jsonResponse(req, { error: 'PDF size must be between 1 byte and 100 MB.' }, 400);
  }

  const { data: profile, error: profileErr } = await supabaseAdmin
    .from('profiles')
    .select('role, plan_tier, is_suspended, ebooks_generated_count, storage_used_bytes')
    .eq('id', userId)
    .single();

  if (profileErr || !profile) {
    return jsonResponse(req, { error: 'User profile not synced yet.' }, 404);
  }

  if (profile.is_suspended) {
    return jsonResponse(req, { error: 'Account suspended.' }, 403);
  }

  if (profile.plan_tier === 'enterprise' && profile.role === 'viewer') {
    return jsonResponse(
      req,
      { error: 'Forbidden: Enterprise viewer accounts cannot generate ebooks.' },
      403
    );
  }

  const quota = PLAN_QUOTAS[profile.plan_tier] || PLAN_QUOTAS.free;

  if (profile.storage_used_bytes + fileSizeBytes > quota.maxStorageBytes) {
    return jsonResponse(
      req,
      { error: `Storage quota exceeded for ${profile.plan_tier} tier. Please upgrade your plan.` },
      403
    );
  }

  if (quota.maxFlipbooks !== -1 && (profile.ebooks_generated_count || 0) >= quota.maxFlipbooks) {
    return jsonResponse(
      req,
      { error: `Lifetime generation limit (${quota.maxFlipbooks}) reached on ${profile.plan_tier} plan.` },
      403
    );
  }

  const objectPath = `${userId}/${crypto.randomUUID()}.pdf`;

  const { data: signedUpload, error: signErr } = await supabaseAdmin.storage
    .from('flipbooks')
    .createSignedUploadUrl(objectPath);

  if (signErr || !signedUpload) {
    return jsonResponse(req, { error: 'Failed to allocate signed upload URL.' }, 500);
  }

  await writeAuditLog(supabaseAdmin, {
    userId,
    ipHash,
    eventType: 'pdf_upload_requested',
    resourceId: objectPath,
    metadata: { fileSizeBytes, planTier: profile.plan_tier }
  });

  return jsonResponse(req, {
    storagePath: objectPath,
    signedUrl: signedUpload.signedUrl,
    token: signedUpload.token,
    maxSizeBytes: MAX_SINGLE_FILE_BYTES
  });
});
