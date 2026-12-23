BEGIN;

CREATE TABLE IF NOT EXISTS public.flipbook_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  name text,
  email text,
  company text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbook_leads_ebook_created
  ON public.flipbook_leads(ebook_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.flipbook_reader_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  page_number integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbook_reader_inputs_ebook_created
  ON public.flipbook_reader_inputs(ebook_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.flipbook_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  page_number integer NOT NULL DEFAULT 1,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbook_interactions_ebook_page
  ON public.flipbook_interactions(ebook_id, page_number);

CREATE TABLE IF NOT EXISTS public.reader_states (
  user_id text NOT NULL,
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  bookmarks integer[] NOT NULL DEFAULT '{}'::integer[],
  last_page integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, flipbook_id)
);

CREATE TABLE IF NOT EXISTS public.conversion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL,
  user_id text NOT NULL,
  org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  r2_source_key text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  progress integer NOT NULL DEFAULT 0,
  manifest_url text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_user_created
  ON public.conversion_jobs(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_flipbook
  ON public.conversion_jobs(flipbook_id);

CREATE TABLE IF NOT EXISTS public.analytics_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL,
  event_type text NOT NULL DEFAULT 'view',
  page_number integer NOT NULL DEFAULT 1,
  device_type text NOT NULL DEFAULT 'desktop',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_flipbook_created
  ON public.analytics_events(flipbook_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  granted_by text NOT NULL,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'viewer',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_access_grants_flipbook_email
  ON public.access_grants(flipbook_id, lower(email));

CREATE TABLE IF NOT EXISTS public.developer_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}'::text[],
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_developer_api_keys_owner
  ON public.developer_api_keys(owner_id)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.developer_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  url text NOT NULL,
  events text[] NOT NULL DEFAULT '{}'::text[],
  secret_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_developer_webhooks_owner
  ON public.developer_webhooks(owner_id)
  WHERE active = true;

CREATE TABLE IF NOT EXISTS public.custom_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain text NOT NULL UNIQUE,
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  cname_target text NOT NULL DEFAULT 'cname.flipbook.app',
  cloudflare_custom_hostname_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_custom_domains_flipbook_owner
  ON public.custom_domains(flipbook_id, owner_id);

COMMIT;
