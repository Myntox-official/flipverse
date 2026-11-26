import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { scryptSync, timingSafeEqual } from 'node:crypto';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimit, extractClientIp, hashIp, writeAuditLog } from '../_shared/rateLimiter.ts';
import { verifyTurnstileServerToken } from '../_shared/turnstile.ts';
import { createShareUnlockCookieHeader } from '../_shared/shareSession.ts';

function verifyScryptHash(candidate: string, stored: string): boolean {
  if (!stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expectedBuf = Buffer.from(hexHash, 'hex');
  const actualBuf = scryptSync(candidate, salt, expectedBuf.length);
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (!isOriginAllowed(req)) {
    return jsonResponse(req, { error: 'CORS origin denied.' }, 403);
  }

  let body: { flipbookId?: string; shareToken?: string; passcode?: string; turnstileToken?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON request payload.' }, 400);
  }

  const flipbookId = String(body.flipbookId || '').trim();
  const shareToken = String(body.shareToken || '').trim();
  const passcode = String(body.passcode || '');
  const turnstileToken = String(body.turnstileToken || '');

  if ((!flipbookId && !shareToken) || !passcode) {
    return jsonResponse(req, { error: 'shareToken (or flipbookId) and passcode are required.' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  const ip = extractClientIp(req);
  const ipHash = await hashIp(ip);

  const botCheck = await verifyTurnstileServerToken(turnstileToken, ip);
  if (!botCheck.success) {
    return jsonResponse(req, { error: botCheck.error || 'Bot verification failed.' }, 403);
  }

  const targetKey = shareToken || flipbookId;
  const rl = await checkRateLimit(supabaseAdmin, {
    bucketKey: `passcode:${targetKey}:${ipHash}`,
    maxAttempts: 5,
    windowSeconds: 900,
    exponentialBackoff: true
  });

  if (!rl.allowed) {
    await writeAuditLog(supabaseAdmin, {
      ipHash,
      eventType: 'rate_limit_exceeded',
      resourceId: targetKey,
      metadata: { endpoint: 'verify-passcode', retryAfter: rl.retryAfterSeconds }
    });
    return jsonResponse(
      req,
      { error: `Too many passcode attempts. Locked for ${rl.retryAfterSeconds} seconds.` },
      429
    );
  }

  let resolvedFlipbookId = flipbookId;
  let shareLinkHash: string | null = null;
  if (shareToken) {
    const { data: link } = await supabaseAdmin
      .from('share_links')
      .select('flipbook_id, passcode_hash, revoked_at, expires_at')
      .eq('token', shareToken)
      .maybeSingle();

    if (!link || link.revoked_at) {
      return jsonResponse(req, { error: 'Share link not found or revoked.' }, 404);
    }
    if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) {
      return jsonResponse(req, { error: 'This share link has expired.' }, 410);
    }
    resolvedFlipbookId = link.flipbook_id;
    shareLinkHash = link.passcode_hash || null;
  }

  const { data: flipbook } = await supabaseAdmin
    .from('flipbooks')
    .select('id, user_id, org_id, storage_path, pages, settings, title, description, disable_download, disable_print, visibility, passcode_hash')
    .eq('id', resolvedFlipbookId)
    .maybeSingle();

  if (!flipbook || flipbook.visibility === 'private') {
    return jsonResponse(req, { error: 'Flipbook unavailable.' }, 404);
  }

  if (flipbook.user_id) {
    const { data: ownerProfile } = await supabaseAdmin
      .from('profiles')
      .select('is_suspended, plan_tier')
      .eq('id', flipbook.user_id)
      .maybeSingle();
    if (ownerProfile?.is_suspended) {
      return jsonResponse(req, { error: 'Publication owner account is suspended.' }, 403);
    }
    if (!flipbook.org_id && ownerProfile?.plan_tier === 'free') {
      return jsonResponse(req, { error: 'Shared links are disabled on Free plan accounts.' }, 403);
    }
  }

  const storedHash = shareLinkHash || flipbook.passcode_hash || '';
  let isValid = false;
  if (storedHash.startsWith('scrypt$')) {
    isValid = verifyScryptHash(passcode, storedHash);
  } else {
    const { data: rpcValid, error: verifyErr } = await supabaseAdmin.rpc('verify_flipbook_passcode_hash', {
      p_flipbook_id: flipbook.id,
      p_candidate: passcode
    });
    isValid = !verifyErr && Boolean(rpcValid);
  }

  if (!isValid) {
    await writeAuditLog(supabaseAdmin, {
      ipHash,
      eventType: 'passcode_verify_failed',
      resourceId: targetKey
    });
    return jsonResponse(req, { error: 'Incorrect passcode.', remainingAttempts: rl.remaining }, 401);
  }

  const { data: hotspotsRows } = await supabaseAdmin
    .from('hotspots')
    .select('id, flipbook_id, page_number, type, x, y, width, height, target_url, target_page, title')
    .eq('flipbook_id', flipbook.id);

  let signedPdfUrl: string | null = null;
  if (flipbook.storage_path) {
    const { data: signed } = await supabaseAdmin.storage
      .from('flipbooks')
      .createSignedUrl(flipbook.storage_path, 300);
    signedPdfUrl = signed?.signedUrl || null;
  }

  await writeAuditLog(supabaseAdmin, {
    ipHash,
    eventType: 'passcode_verify_success',
    resourceId: flipbook.id
  });

  const headers: Record<string, string> = {
    ...buildCorsHeaders(req),
    'Content-Type': 'application/json'
  };

  if (shareToken) {
    headers['Set-Cookie'] = await createShareUnlockCookieHeader(flipbook.id, shareToken, 900);
  }

  return new Response(
    JSON.stringify({
      unlocked: true,
      signedUrl: signedPdfUrl,
      expiresInSeconds: 300,
      flipbook: {
        id: flipbook.id,
        title: flipbook.title,
        description: flipbook.description,
        pages: flipbook.pages,
        settings: flipbook.settings,
        hotspots: hotspotsRows || [],
        allowDownload: !flipbook.disable_download,
        allowPrint: !flipbook.disable_print
      }
    }),
    { status: 200, headers }
  );
});
