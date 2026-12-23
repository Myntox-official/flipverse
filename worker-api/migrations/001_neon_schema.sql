-- ============================================================================
-- Neon Serverless Postgres + pgvector Schema for Flipbook SaaS Platform
-- Replaces Supabase-specific auth.jwt() / RLS roles for server-go (pgx) & worker-pdf (pg)
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Profiles (Clerk user IDs as text primary key)
CREATE TABLE IF NOT EXISTS public.profiles (
  id text PRIMARY KEY,
  email text,
  full_name text,
  role text NOT NULL DEFAULT 'viewer',
  plan_tier text NOT NULL DEFAULT 'free',
  is_suspended boolean NOT NULL DEFAULT false,
  ebooks_generated_count integer NOT NULL DEFAULT 0,
  billing_status text NOT NULL DEFAULT 'free',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Plans
CREATE TABLE IF NOT EXISTS public.plans (
  slug text PRIMARY KEY,
  name text NOT NULL,
  price_monthly integer NOT NULL DEFAULT 0,
  price_annual integer NOT NULL DEFAULT 0,
  max_ebooks_total integer,
  can_share_links boolean NOT NULL DEFAULT false,
  daily_share_limit integer,
  storage_gb integer NOT NULL DEFAULT 1,
  razorpay_plan_monthly text,
  razorpay_plan_annual text,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.plans (slug, name, price_monthly, price_annual, max_ebooks_total, can_share_links, daily_share_limit, storage_gb)
VALUES
  ('free', 'Free', 0, 0, 3, false, 0, 1),
  ('standard', 'Standard', 19, 15, NULL, true, 200, 25),
  ('enterprise', 'Enterprise', 49, 39, NULL, true, NULL, 250)
ON CONFLICT (slug) DO NOTHING;

-- 3. Subscriptions & Billing Payments
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_tier text NOT NULL,
  interval text NOT NULL DEFAULT 'month',
  status text NOT NULL DEFAULT 'active',
  razorpay_subscription_id text UNIQUE,
  current_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  razorpay_payment_id text UNIQUE,
  razorpay_subscription_id text,
  amount integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'captured',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Organizations & Members
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  admin_user_id text NOT NULL,
  billing_status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  email text,
  role text NOT NULL DEFAULT 'editor',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

-- 5. Flipbooks & Editor Entities
CREATE TABLE IF NOT EXISTS public.flipbooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text,
  org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  slug text UNIQUE,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  storage_path text,
  thumbnail_url text,
  manifest_url text,
  r2_prefix text,
  processing_status text NOT NULL DEFAULT 'ready',
  pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  page_manifest jsonb NOT NULL DEFAULT '[]'::jsonb,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  style_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  lead_form_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  reader_input_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'private',
  publish_status text NOT NULL DEFAULT 'draft',
  access_mode text NOT NULL DEFAULT 'public_link',
  allowed_embed_origins text[] NOT NULL DEFAULT '{}'::text[],
  passcode_hash text,
  password_protected boolean NOT NULL DEFAULT false,
  disable_download boolean NOT NULL DEFAULT false,
  disable_print boolean NOT NULL DEFAULT false,
  size_bytes bigint NOT NULL DEFAULT 0,
  views integer NOT NULL DEFAULT 0,
  views_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbooks_user_id ON public.flipbooks(user_id);
CREATE INDEX IF NOT EXISTS idx_flipbooks_slug ON public.flipbooks(slug);

CREATE TABLE IF NOT EXISTS public.flipbook_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  page_number integer NOT NULL DEFAULT 1,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.flipbook_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  name text,
  email text,
  company text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.flipbook_reader_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  page_number integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Sharing & Access Grants
CREATE TABLE IF NOT EXISTS public.share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  created_by text NOT NULL,
  token text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT 'Shared Link',
  require_login boolean NOT NULL DEFAULT false,
  passcode_hash text,
  expires_at timestamptz,
  max_views integer,
  view_count integer NOT NULL DEFAULT 0,
  revoked_at timestamptz,
  allow_download boolean NOT NULL DEFAULT true,
  allow_print boolean NOT NULL DEFAULT true,
  allow_ai_assistant boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ebook_share_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  share_token text NOT NULL,
  shared_date date NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')::DATE,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ebook_share_events_user_date
  ON public.ebook_share_events(user_id, shared_date);

CREATE TABLE IF NOT EXISTS public.access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  granted_by text NOT NULL,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'viewer',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Conversion Jobs, pgvector Chunks & Analytics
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

CREATE TABLE IF NOT EXISTS public.book_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  page_number integer NOT NULL,
  content text NOT NULL,
  embedding vector(768),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_book_chunks_flipbook ON public.book_chunks(flipbook_id);

CREATE TABLE IF NOT EXISTS public.analytics_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL,
  event_type text NOT NULL DEFAULT 'view',
  page_number integer NOT NULL DEFAULT 1,
  device_type text NOT NULL DEFAULT 'desktop',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Developer API Keys, Webhooks, Custom Domains & Audit Logs
CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  url text NOT NULL,
  events text[] NOT NULL DEFAULT '{}'::text[],
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  actor_id text NOT NULL,
  actor_role text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Core Functions (pgvector match + atomic view increment)
CREATE OR REPLACE FUNCTION public.match_book_chunks(
  target_flipbook_id uuid,
  query_embedding vector(768),
  match_count integer DEFAULT 6
)
RETURNS TABLE (
  page_number integer,
  content text,
  similarity double precision
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    bc.page_number,
    bc.content,
    1 - (bc.embedding <=> query_embedding) AS similarity
  FROM public.book_chunks bc
  WHERE bc.flipbook_id = target_flipbook_id
    AND bc.embedding IS NOT NULL
  ORDER BY bc.embedding <=> query_embedding
  LIMIT match_count;
$$;

CREATE OR REPLACE FUNCTION public.increment_flipbook_views(p_ebook_id uuid)
RETURNS integer
LANGUAGE sql
AS $$
  UPDATE public.flipbooks
  SET views = views + 1,
      views_count = views_count + 1
  WHERE id = p_ebook_id
  RETURNING views_count;
$$;

COMMIT;
