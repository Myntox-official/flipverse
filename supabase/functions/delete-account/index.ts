import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders, isOriginAllowed, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimit, extractClientIp, hashIp, writeAuditLog } from '../_shared/rateLimiter.ts';
import { verifyClerkBearerToken } from '../_shared/clerkAuth.ts';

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
    return jsonResponse(req, { error: 'Unauthorized: Invalid Clerk session.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  const ipHash = await hashIp(extractClientIp(req));

  const { data: objects } = await supabaseAdmin.storage.from('flipbooks').list(userId, {
    limit: 1000
  });

  if (objects && objects.length > 0) {
    const pathsToDelete = objects.map((obj) => `${userId}/${obj.name}`);
    await supabaseAdmin.storage.from('flipbooks').remove(pathsToDelete);
  }

  await writeAuditLog(supabaseAdmin, {
    userId,
    ipHash,
    eventType: 'account_deleted',
    metadata: { deletedFileCount: objects?.length || 0 }
  });

  const { error: deleteErr } = await supabaseAdmin.from('profiles').delete().eq('id', userId);
  if (deleteErr) {
    return jsonResponse(req, { error: 'Failed to remove Supabase user records.' }, 500);
  }

  return jsonResponse(req, {
    success: true,
    message: 'All Supabase data and stored PDFs for this Clerk user have been permanently erased.'
  });
});
