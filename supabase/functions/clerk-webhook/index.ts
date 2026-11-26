import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { Webhook } from 'https://esm.sh/svix@1.15.0';
import { extractClientIp, hashIp, writeAuditLog } from '../_shared/rateLimiter.ts';

interface ClerkEmailAddress {
  id: string;
  email_address: string;
}

interface ClerkUserPayload {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  image_url?: string | null;
  primary_email_address_id?: string | null;
  email_addresses?: ClerkEmailAddress[];
}

interface ClerkWebhookEvent {
  type: 'user.created' | 'user.updated' | 'user.deleted' | string;
  data: ClerkUserPayload;
}

serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const webhookSecret = Deno.env.get('CLERK_WEBHOOK_SECRET');
  if (!webhookSecret) {
    return new Response(
      JSON.stringify({ error: 'CLERK_WEBHOOK_SECRET is not configured.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const svixId = req.headers.get('svix-id');
  const svixTimestamp = req.headers.get('svix-timestamp');
  const svixSignature = req.headers.get('svix-signature');

  if (!svixId || !svixTimestamp || !svixSignature) {
    return new Response(
      JSON.stringify({ error: 'Missing required Svix webhook signature headers.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const rawBody = await req.text();
  let evt: ClerkWebhookEvent;

  try {
    const wh = new Webhook(webhookSecret);
    evt = wh.verify(rawBody, {
      'svix-id': svixId,
      'svix-timestamp': svixTimestamp,
      'svix-signature': svixSignature
    }) as ClerkWebhookEvent;
  } catch (err) {
    console.error('[clerk-webhook] Svix signature verification failed:', err);
    return new Response(
      JSON.stringify({ error: 'Invalid webhook signature.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  const ipHash = await hashIp(extractClientIp(req));
  const clerkUser = evt.data;

  if (!clerkUser?.id) {
    return new Response(JSON.stringify({ error: 'Invalid user payload.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const { error: dedupErr } = await supabaseAdmin
    .from('webhook_events')
    .insert({ svix_id: svixId, event_type: evt.type });

  if (dedupErr) {
    if (dedupErr.code === '23505') {
      return new Response(JSON.stringify({ received: true, deduplicated: true, type: evt.type }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    console.error('[clerk-webhook] Idempotency ledger check failed:', dedupErr.code);
  }

  const primaryEmail =
    clerkUser.email_addresses?.find((e) => e.id === clerkUser.primary_email_address_id)
      ?.email_address ||
    clerkUser.email_addresses?.[0]?.email_address ||
    '';

  const fullName =
    [clerkUser.first_name, clerkUser.last_name].filter(Boolean).join(' ').trim() ||
    clerkUser.username ||
    primaryEmail.split('@')[0] ||
    'Reader';

  if (evt.type === 'user.created') {
    await supabaseAdmin.from('profiles').upsert(
      {
        id: clerkUser.id,
        email: primaryEmail,
        full_name: fullName,
        avatar_url: clerkUser.image_url || null,
        role: 'viewer',
        plan_tier: 'free',
        is_suspended: false,
        ebooks_generated_count: 0,
        storage_used_bytes: 0
      },
      { onConflict: 'id' }
    );

    const clerkSecretKey = Deno.env.get('CLERK_SECRET_KEY');
    if (clerkSecretKey) {
      await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkUser.id)}/metadata`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${clerkSecretKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          public_metadata: { role: 'viewer', plan: 'free' }
        })
      }).catch(() => {});
    }

    await writeAuditLog(supabaseAdmin, {
      userId: clerkUser.id,
      ipHash,
      eventType: 'clerk_webhook_user_created',
      resourceId: clerkUser.id,
      metadata: { role: 'viewer', plan: 'free' }
    });

    await supabaseAdmin.from('audit_logs').insert({
      actor_id: clerkUser.id,
      action: 'user_provisioned',
      target_type: 'profile',
      target_id: clerkUser.id,
      metadata: { role: 'viewer', plan: 'free' }
    });
  } else if (evt.type === 'user.updated') {
    await supabaseAdmin
      .from('profiles')
      .update({
        email: primaryEmail,
        full_name: fullName,
        avatar_url: clerkUser.image_url || null
      })
      .eq('id', clerkUser.id);

    await writeAuditLog(supabaseAdmin, {
      userId: clerkUser.id,
      ipHash,
      eventType: 'clerk_webhook_user_updated',
      resourceId: clerkUser.id
    });
  } else if (evt.type === 'user.deleted') {
    const { data: objects } = await supabaseAdmin.storage.from('flipbooks').list(clerkUser.id, {
      limit: 1000
    });

    if (objects && objects.length > 0) {
      const paths = objects.map((obj) => `${clerkUser.id}/${obj.name}`);
      await supabaseAdmin.storage.from('flipbooks').remove(paths);
    }

    await supabaseAdmin.from('profiles').delete().eq('id', clerkUser.id);

    await writeAuditLog(supabaseAdmin, {
      userId: clerkUser.id,
      ipHash,
      eventType: 'clerk_webhook_user_deleted',
      resourceId: clerkUser.id,
      metadata: { deletedStorageObjects: objects?.length || 0 }
    });
  }

  return new Response(JSON.stringify({ received: true, type: evt.type }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
});
