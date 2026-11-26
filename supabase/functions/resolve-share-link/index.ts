import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import { verifyClerkSessionContext } from '../_shared/clerkAuth.ts';
import { checkRateLimit, extractClientIp, hashIp } from '../_shared/rateLimiter.ts';
import { verifyShareUnlockCookie } from '../_shared/shareSession.ts';

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (!isOriginAllowed(req)) {
    return jsonResponse(req, { error: 'CORS origin denied.' }, 403);
  }

  const url = new URL(req.url);
  const token = (url.searchParams.get('token') || '').trim();
  if (!token) {
    return jsonResponse(req, { error: 'Share token is required.' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  const ipHash = await hashIp(extractClientIp(req));
  const rl = await checkRateLimit(supabaseAdmin, {
    bucketKey: `share-lookup:${ipHash}`,
    maxAttempts: 60,
    windowSeconds: 60
  });
  if (!rl.allowed) {
    return jsonResponse(req, { error: 'Too many requests. Please slow down.' }, 429);
  }

  let sessionUserId: string | null = null;
  let sessionEmail: string | null = null;
  try {
    const ctx = await verifyClerkSessionContext(req, supabaseAdmin);
    sessionUserId = ctx?.userId || null;
    sessionEmail = ctx?.email || null;
  } catch {
    sessionUserId = null;
  }

  const { data: link, error: linkErr } = await supabaseAdmin
    .from('share_links')
    .select('id, flipbook_id, token, label, require_login, passcode_hash, expires_at, max_views, view_count, revoked_at, allow_download, allow_print, allow_ai_assistant')
    .eq('token', token)
    .maybeSingle();

  if (linkErr) {
    return jsonResponse(req, { error: 'Failed to resolve share link.' }, 500);
  }
  if (!link || link.revoked_at) {
    return jsonResponse(req, { status: 'revoked', error: 'Share link not found or revoked.' }, 404);
  }
  if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) {
    return jsonResponse(req, { status: 'expired', error: 'This share link has expired.' }, 410);
  }
  if (link.max_views && Number(link.view_count) >= Number(link.max_views)) {
    return jsonResponse(req, { status: 'view_limit_reached', error: 'Maximum view limit reached for this share link.' }, 429);
  }

  const { data: fb, error: fbErr } = await supabaseAdmin
    .from('flipbooks')
    .select('id, user_id, org_id, slug, title, description, storage_path, thumbnail_url, pages, settings, visibility, access_mode, passcode_hash, disable_download, disable_print, views')
    .eq('id', link.flipbook_id)
    .maybeSingle();

  if (fbErr || !fb) {
    return jsonResponse(req, { status: 'not_found', error: 'Flipbook no longer exists.' }, 404);
  }

  if (fb.user_id) {
    const { data: ownerProfile } = await supabaseAdmin
      .from('profiles')
      .select('is_suspended, plan_tier')
      .eq('id', fb.user_id)
      .maybeSingle();

    if (ownerProfile?.is_suspended) {
      return jsonResponse(req, { status: 'forbidden', error: 'Publication owner account is suspended.' }, 403);
    }
    if (!fb.org_id && ownerProfile?.plan_tier === 'free') {
      return jsonResponse(req, { status: 'forbidden', error: 'Shared links are disabled on Free plan accounts.' }, 403);
    }
  }

  let isActorSuspended = false;
  let orgRole: string | null = null;
  if (sessionUserId) {
    const { data: actorProfile } = await supabaseAdmin
      .from('profiles')
      .select('is_suspended')
      .eq('id', sessionUserId)
      .maybeSingle();
    isActorSuspended = Boolean(actorProfile?.is_suspended);
    if (isActorSuspended) {
      return jsonResponse(req, { status: 'forbidden', error: 'Account is suspended.' }, 403);
    }
    if (fb.org_id) {
      const { data: member } = await supabaseAdmin
        .from('organization_members')
        .select('role, status')
        .eq('org_id', fb.org_id)
        .eq('user_id', sessionUserId)
        .maybeSingle();
      if (member?.status === 'active') {
        orgRole = member.role;
      }
    }
  }

  const isOwner = Boolean(sessionUserId && fb.user_id === sessionUserId);
  const isOrgManager = orgRole === 'admin' || orgRole === 'editor';
  const isOrgMember = Boolean(orgRole);
  const visibility = fb.visibility || 'public';
  const accessMode = fb.access_mode || 'public_link';

  if (
    link.require_login ||
    visibility === 'private' ||
    visibility === 'restricted' ||
    accessMode === 'org_sso' ||
    accessMode === 'grant_only'
  ) {
    if (!sessionUserId) {
      return jsonResponse(req, {
        status: 'login_required',
        requireLogin: true,
        flipbook: { id: fb.id, title: fb.title, description: fb.description }
      }, 200);
    }
    if (!isOwner && !isOrgManager) {
      let granted = false;
      if (accessMode === 'grant_only' || visibility === 'restricted') {
        const filters = [`grantee_user_id.eq.${sessionUserId}`];
        if (sessionEmail) filters.push(`grantee_email.ilike.${sessionEmail.toLowerCase()}`);
        const { data: grantRows } = await supabaseAdmin
          .from('access_grants')
          .select('id, expires_at')
          .eq('flipbook_id', fb.id)
          .or(filters.join(','))
          .limit(5);
        granted = (grantRows || []).some((g) => !g.expires_at || new Date(g.expires_at).getTime() > Date.now());
      }
      if (accessMode === 'grant_only' && !granted) {
        return jsonResponse(req, { status: 'forbidden', error: 'Explicit access grant required.' }, 403);
      }
      if (accessMode === 'org_sso' && !isOrgMember) {
        return jsonResponse(req, { status: 'forbidden', error: 'Organization membership required.' }, 403);
      }
      if (visibility === 'private') {
        return jsonResponse(req, { status: 'forbidden', error: 'This publication is private.' }, 403);
      }
      if (visibility === 'restricted' && !isOrgMember && !granted) {
        return jsonResponse(req, { status: 'forbidden', error: 'You do not have permission to view this restricted publication.' }, 403);
      }
    }
  }

  const passcodeUnlockedViaCookie = await verifyShareUnlockCookie(req, token, fb.id);
  const needsPasscode = Boolean(link.passcode_hash || fb.passcode_hash);
  if (needsPasscode && !passcodeUnlockedViaCookie && !isOwner && !isOrgManager) {
    return jsonResponse(req, {
      status: 'passcode_required',
      requirePasscode: true,
      flipbook: { id: fb.id, title: fb.title, description: fb.description }
    }, 200);
  }

  const [{ data: hotspots }, signedPdfUrl] = await Promise.all([
    supabaseAdmin
      .from('hotspots')
      .select('id, page_number, type, x, y, width, height, target_url, target_page, title')
      .eq('flipbook_id', fb.id),
    fb.storage_path
      ? supabaseAdmin.storage.from('flipbooks').createSignedUrl(fb.storage_path, 300).then((r) => r.data?.signedUrl || null)
      : Promise.resolve(null)
  ]);

  await supabaseAdmin
    .from('share_links')
    .update({ view_count: Number(link.view_count || 0) + 1 })
    .eq('id', link.id);

  const allowDownload = Boolean(!fb.disable_download && link.allow_download);
  const allowPrint = Boolean(!fb.disable_print && link.allow_print);
  const allowAiAssistant = Boolean(link.allow_ai_assistant);

  return jsonResponse(req, {
    ok: true,
    status: 'ok',
    permissions: { allowDownload, allowPrint, allowAiAssistant },
    shareLink: {
      id: link.id,
      token: link.token,
      label: link.label,
      requireLogin: link.require_login,
      expiresAt: link.expires_at,
      maxViews: link.max_views,
      viewCount: Number(link.view_count || 0) + 1,
      allowDownload,
      allowPrint,
      allowAiAssistant
    },
    flipbook: {
      id: fb.id,
      slug: fb.slug,
      title: fb.title,
      description: fb.description,
      thumbnailUrl: fb.thumbnail_url,
      pages: fb.pages,
      settings: fb.settings,
      visibility: fb.visibility,
      accessMode: fb.access_mode,
      allowDownload,
      allowPrint,
      allowAiAssistant,
      signedUrl: signedPdfUrl,
      hotspots: hotspots || []
    }
  });
});
