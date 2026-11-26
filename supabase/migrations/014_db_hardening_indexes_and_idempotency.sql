CREATE TABLE IF NOT EXISTS public.webhook_events (
    svix_id text PRIMARY KEY,
    event_type text NOT NULL,
    processed_at timestamptz NOT NULL DEFAULT now()
  );

  ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;

  CREATE INDEX IF NOT EXISTS idx_flipbooks_org_updated ON public.flipbooks(org_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_flipbooks_workspace ON public.flipbooks(workspace_id);
  CREATE INDEX IF NOT EXISTS idx_custom_domains_flipbook ON public.custom_domains(flipbook_id);
  CREATE INDEX IF NOT EXISTS idx_custom_domains_org ON public.custom_domains(org_id);
  CREATE INDEX IF NOT EXISTS idx_api_keys_org ON public.api_keys(org_id);
  CREATE INDEX IF NOT EXISTS idx_api_keys_user ON public.api_keys(user_id);
  CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_org ON public.webhook_endpoints(org_id);
  CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_endpoint_created ON public.webhook_deliveries(endpoint_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_analytics_rollups_org_day ON public.analytics_daily_rollups(org_id, day DESC);

  CREATE OR REPLACE FUNCTION public.touch_updated_at()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    NEW.updated_at := now();
    RETURN NEW;
  END;
  $$;

  DROP TRIGGER IF EXISTS trg_conversion_jobs_updated_at ON public.conversion_jobs;
  CREATE TRIGGER trg_conversion_jobs_updated_at
    BEFORE UPDATE ON public.conversion_jobs
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

  DROP TRIGGER IF EXISTS trg_custom_domains_updated_at ON public.custom_domains;
  CREATE TRIGGER trg_custom_domains_updated_at
    BEFORE UPDATE ON public.custom_domains
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

  DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
  CREATE TRIGGER trg_organizations_updated_at
    BEFORE UPDATE ON public.organizations
    FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

  CREATE OR REPLACE FUNCTION public.is_org_member(
    target_org_id uuid,
    allowed_roles text[] DEFAULT ARRAY['admin', 'editor', 'viewer']
  )
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM public.org_memberships m
      WHERE m.org_id = target_org_id
        AND m.user_id = (auth.jwt()->>'sub')
        AND m.role = ANY(allowed_roles)
    );
  $$;

  CREATE OR REPLACE FUNCTION public.match_book_chunks(
    target_flipbook_id uuid,
    query_embedding vector(768),
    match_count integer DEFAULT 5
  )
  RETURNS TABLE (
    id uuid,
    page_number integer,
    content text,
    similarity float
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT
      c.id,
      c.page_number,
      c.content,
      1 - (c.embedding <=> query_embedding) AS similarity
    FROM public.book_chunks c
    WHERE c.flipbook_id = target_flipbook_id
      AND c.embedding IS NOT NULL
    ORDER BY c.embedding <=> query_embedding
    LIMIT GREATEST(1, LEAST(match_count, 20));
  $$;

  ALTER FUNCTION public.upsert_analytics_rollups(jsonb)
    SET search_path = public, pg_temp;

  REVOKE ALL ON FUNCTION public.upsert_analytics_rollups(jsonb) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.upsert_analytics_rollups(jsonb) TO service_role;
