CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text UNIQUE NOT NULL,
  scopes text[] NOT NULL DEFAULT ARRAY['flipbooks:read', 'flipbooks:write'],
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  url text NOT NULL,
  secret_hash text NOT NULL,
  events text[] NOT NULL DEFAULT ARRAY['flipbook.ready', 'lead.captured'],
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id uuid NOT NULL REFERENCES public.webhook_endpoints(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  response_status integer,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "api_keys_owner_or_org" ON public.api_keys;
CREATE POLICY "api_keys_owner_or_org" ON public.api_keys
  FOR ALL USING (
    user_id = (auth.jwt()->>'sub')
    OR (org_id IS NOT NULL AND public.is_org_member(org_id, ARRAY['admin']))
  );

DROP POLICY IF EXISTS "webhook_endpoints_owner_or_org" ON public.webhook_endpoints;
CREATE POLICY "webhook_endpoints_owner_or_org" ON public.webhook_endpoints
  FOR ALL USING (
    user_id = (auth.jwt()->>'sub')
    OR (org_id IS NOT NULL AND public.is_org_member(org_id, ARRAY['admin']))
  );

DROP POLICY IF EXISTS "webhook_deliveries_admin_select" ON public.webhook_deliveries;
CREATE POLICY "webhook_deliveries_admin_select" ON public.webhook_deliveries
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.webhook_endpoints w
      WHERE w.id = webhook_deliveries.endpoint_id
        AND (
          w.user_id = (auth.jwt()->>'sub')
          OR (w.org_id IS NOT NULL AND public.is_org_member(w.org_id, ARRAY['admin']))
        )
    )
  );
