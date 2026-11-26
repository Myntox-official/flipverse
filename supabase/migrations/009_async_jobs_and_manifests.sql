CREATE TABLE IF NOT EXISTS public.conversion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  r2_source_key text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  page_count integer,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_flipbook ON public.conversion_jobs(flipbook_id);
CREATE INDEX IF NOT EXISTS idx_conversion_jobs_user ON public.conversion_jobs(user_id);

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS manifest_url text,
  ADD COLUMN IF NOT EXISTS r2_prefix text,
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'ready'
    CHECK (processing_status IN ('queued', 'processing', 'ready', 'failed'));

CREATE TABLE IF NOT EXISTS public.custom_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain text UNIQUE NOT NULL,
  flipbook_id uuid REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  ssl_status text NOT NULL DEFAULT 'initializing',
  verification_dns jsonb NOT NULL DEFAULT '{}'::jsonb,
  cname_target text,
  cloudflare_custom_hostname_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.conversion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_domains ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversion_jobs_owner_select" ON public.conversion_jobs;
CREATE POLICY "conversion_jobs_owner_select" ON public.conversion_jobs
  FOR SELECT USING (user_id = (auth.jwt()->>'sub'));

DROP POLICY IF EXISTS "custom_domains_owner_all" ON public.custom_domains;
CREATE POLICY "custom_domains_owner_all" ON public.custom_domains
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = custom_domains.flipbook_id AND f.user_id = (auth.jwt()->>'sub')
    )
  );
