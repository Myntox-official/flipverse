-- Flipverse Supabase Fresh Bootstrap (server-go/migrations/001..018)
-- Paste this entire file into Supabase Dashboard -> SQL Editor and click Run.


-- ============================================================================
-- 001_neon_schema.sql
-- ============================================================================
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

-- ============================================================================
-- 002_multi_tenant_workspaces_and_invitations.sql
-- ============================================================================
-- ============================================================================
-- Phase 1 & 2: Multi-Tenant Workspaces, Invitations, Backfill & RLS Hardening
-- Forward-only, idempotent migration for Neon Serverless Postgres
-- ============================================================================

BEGIN;

-- 1. Normalize legacy plan_tier / role strings on profiles before tightening constraints
UPDATE public.profiles
SET plan_tier = 'free'
WHERE plan_tier NOT IN ('free', 'standard', 'enterprise');

UPDATE public.profiles
SET role = 'viewer'
WHERE role NOT IN ('viewer', 'editor', 'admin');

-- 2. Unified Workspaces Table (Personal + Enterprise Tenants)
CREATE TABLE IF NOT EXISTS public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  type text NOT NULL CHECK (type IN ('personal', 'enterprise')),
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'standard', 'enterprise')),
  owner_user_id text NOT NULL,
  seat_limit integer NOT NULL DEFAULT 1 CHECK (seat_limit >= 1),
  subscription_status text NOT NULL DEFAULT 'free'
    CHECK (subscription_status IN ('free', 'active', 'trialing', 'past_due', 'canceled', 'unpaid')),
  billing_customer_id text,
  billing_subscription_id text UNIQUE,
  current_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_one_personal_per_owner
  ON public.workspaces (owner_user_id)
  WHERE type = 'personal' AND deleted_at IS NULL;

-- 3. Workspace Members (Strict 3-role + Single-Admin Invariant)
CREATE TABLE IF NOT EXISTS public.workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  email text,
  role text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  invited_by text,
  UNIQUE (workspace_id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_members_single_active_admin
  ON public.workspace_members (workspace_id)
  WHERE role = 'admin' AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_workspace_members_user_ws
  ON public.workspace_members (user_id, workspace_id);

CREATE INDEX IF NOT EXISTS idx_workspace_members_ws_role
  ON public.workspace_members (workspace_id, role);

-- 4. Organization Invitations (Token Hash Only, Partial Pending Uniqueness)
CREATE TABLE IF NOT EXISTS public.organization_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'viewer')),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by_user_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_org_invitations_unique_pending_email
  ON public.organization_invitations (workspace_id, lower(email))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_org_invitations_ws_status
  ON public.organization_invitations (workspace_id, status);

-- 5. Add workspace_id, created_by, deleted_at to Domain Resources (flipbooks)
ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS created_by text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_flipbooks_workspace_created
  ON public.flipbooks (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_flipbooks_workspace_deleted
  ON public.flipbooks (workspace_id, deleted_at);

-- 6. Enhance audit_logs with workspace_id, actor_user_id, ip_address, request_id
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS actor_user_id text,
  ADD COLUMN IF NOT EXISTS ip_address text,
  ADD COLUMN IF NOT EXISTS request_id text;

CREATE INDEX IF NOT EXISTS idx_audit_logs_workspace_created
  ON public.audit_logs (workspace_id, created_at DESC);

-- ============================================================================
-- Deterministic Backfill (Zero Data Loss)
-- ============================================================================

-- 7a. Ensure every existing profile has a personal workspace + active admin membership
INSERT INTO public.workspaces (id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status)
SELECT
  gen_random_uuid(),
  COALESCE(NULLIF(p.full_name, ''), NULLIF(p.email, ''), 'Personal Workspace'),
  'personal-' || regexp_replace(lower(p.id), '[^a-z0-9]+', '-', 'g'),
  'personal',
  CASE WHEN p.plan_tier IN ('free', 'standard') THEN p.plan_tier ELSE 'free' END,
  p.id,
  1,
  CASE WHEN p.plan_tier = 'standard' THEN 'active' ELSE 'free' END
FROM public.profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM public.workspaces w
  WHERE w.owner_user_id = p.id AND w.type = 'personal' AND w.deleted_at IS NULL
)
ON CONFLICT DO NOTHING;

INSERT INTO public.workspace_members (workspace_id, user_id, email, role, status)
SELECT w.id, w.owner_user_id, p.email, 'admin', 'active'
FROM public.workspaces w
LEFT JOIN public.profiles p ON p.id = w.owner_user_id
WHERE w.type = 'personal'
  AND NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
    WHERE wm.workspace_id = w.id AND wm.user_id = w.owner_user_id
  );

-- 7b. Migrate existing organizations & organization_members into workspaces/workspace_members
INSERT INTO public.workspaces (id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, created_at, updated_at)
SELECT
  o.id,
  o.name,
  o.slug,
  'enterprise',
  'enterprise',
  o.admin_user_id,
  5,
  CASE WHEN o.billing_status = 'frozen' THEN 'canceled' ELSE 'active' END,
  o.created_at,
  o.updated_at
FROM public.organizations o
WHERE NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.slug = o.slug)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.workspace_members (workspace_id, user_id, email, role, status, joined_at)
SELECT
  om.org_id,
  om.user_id,
  om.email,
  CASE WHEN om.role IN ('admin', 'editor', 'viewer') THEN om.role ELSE 'viewer' END,
  CASE WHEN om.status IN ('active', 'suspended') THEN om.status ELSE 'active' END,
  om.created_at
FROM public.organization_members om
WHERE EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = om.org_id)
ON CONFLICT (workspace_id, user_id) DO NOTHING;

-- 7c. Backfill flipbooks.workspace_id and created_by
UPDATE public.flipbooks f
SET
  workspace_id = COALESCE(
    f.workspace_id,
    (SELECT w.id FROM public.workspaces w WHERE w.id = f.org_id LIMIT 1),
    (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = f.user_id AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
  ),
  created_by = COALESCE(f.created_by, f.user_id)
WHERE f.workspace_id IS NULL OR f.created_by IS NULL;

-- ============================================================================
-- PostgreSQL Row Level Security (RLS) Hardening
-- ============================================================================

CREATE OR REPLACE FUNCTION public.app_current_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(NULLIF(current_setting('app.current_user_id', true), ''), '');
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_member(p_workspace_id uuid, p_roles text[] DEFAULT ARRAY['admin','editor','viewer'])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = public.app_current_user_id()
      AND wm.status = 'active'
      AND wm.role = ANY(p_roles)
  );
$$;

ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbook_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbook_reader_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbook_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_domains ENABLE ROW LEVEL SECURITY;

-- Workspaces Policies
DROP POLICY IF EXISTS workspaces_select_member ON public.workspaces;
CREATE POLICY workspaces_select_member ON public.workspaces
  FOR SELECT
  USING (deleted_at IS NULL AND public.is_workspace_member(id));

DROP POLICY IF EXISTS workspaces_update_admin ON public.workspaces;
CREATE POLICY workspaces_update_admin ON public.workspaces
  FOR UPDATE
  USING (public.is_workspace_member(id, ARRAY['admin']))
  WITH CHECK (public.is_workspace_member(id, ARRAY['admin']));

-- Workspace Members Policies (Prevent self-escalation)
DROP POLICY IF EXISTS workspace_members_select_member ON public.workspace_members;
CREATE POLICY workspace_members_select_member ON public.workspace_members
  FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS workspace_members_admin_write ON public.workspace_members;
CREATE POLICY workspace_members_admin_write ON public.workspace_members
  FOR ALL
  USING (public.is_workspace_member(workspace_id, ARRAY['admin']))
  WITH CHECK (public.is_workspace_member(workspace_id, ARRAY['admin']));

-- Organization Invitations Policies (Admin-only)
DROP POLICY IF EXISTS org_invitations_admin_all ON public.organization_invitations;
CREATE POLICY org_invitations_admin_all ON public.organization_invitations
  FOR ALL
  USING (public.is_workspace_member(workspace_id, ARRAY['admin']))
  WITH CHECK (public.is_workspace_member(workspace_id, ARRAY['admin']));

-- Flipbooks Policies (Tenant-scoped + public visibility read)
DROP POLICY IF EXISTS flipbooks_select_tenant_or_public ON public.flipbooks;
CREATE POLICY flipbooks_select_tenant_or_public ON public.flipbooks
  FOR SELECT
  USING (
    deleted_at IS NULL AND (
      visibility = 'public'
      OR public.is_workspace_member(workspace_id)
    )
  );

DROP POLICY IF EXISTS flipbooks_insert_editor ON public.flipbooks;
CREATE POLICY flipbooks_insert_editor ON public.flipbooks
  FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbooks_update_editor ON public.flipbooks;
CREATE POLICY flipbooks_update_editor ON public.flipbooks
  FOR UPDATE
  USING (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbooks_delete_editor ON public.flipbooks;
CREATE POLICY flipbooks_delete_editor ON public.flipbooks
  FOR DELETE
  USING (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']));

-- Audit Logs Policies (Admin read-only, append via backend)
DROP POLICY IF EXISTS audit_logs_select_admin ON public.audit_logs;
CREATE POLICY audit_logs_select_admin ON public.audit_logs
  FOR SELECT
  USING (public.is_workspace_member(workspace_id, ARRAY['admin']));

COMMIT;

-- ============================================================================
-- 003_webhook_and_media_hardening.sql
-- ============================================================================
-- ============================================================================
-- Phase 2 Hardening: Idempotent Svix Webhook Ledger & R2 Media Metadata
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.processed_webhook_events (
  svix_id text PRIMARY KEY,
  event_type text NOT NULL,
  event_timestamp bigint NOT NULL DEFAULT 0,
  processed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.media_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  uploaded_by text NOT NULL,
  object_key text NOT NULL UNIQUE,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_objects_ws_status
  ON public.media_objects (workspace_id, status, created_at);

ALTER TABLE public.media_objects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_objects_select_member ON public.media_objects;
CREATE POLICY media_objects_select_member ON public.media_objects
  FOR SELECT
  USING (status <> 'deleted' AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS media_objects_write_editor ON public.media_objects;
CREATE POLICY media_objects_write_editor ON public.media_objects
  FOR ALL
  USING (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']));

COMMIT;

-- ============================================================================
-- 004_lifecycle_exports_and_dlq.sql
-- ============================================================================
-- Migration 004: Production Lifecycle, Optimistic Locking, Dead-Letter Webhooks, and Async Privacy Exports
-- Forward-only, idempotent Neon PostgreSQL schema hardening.

BEGIN;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_flipbooks_deleted_at ON public.flipbooks (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workspaces_deleted_at ON public.workspaces (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_deleted_at ON public.profiles (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.webhook_dead_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('clerk', 'razorpay', 'custom')),
  event_id text NOT NULL,
  event_type text NOT NULL DEFAULT '',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text NOT NULL DEFAULT '',
  attempts integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retrying', 'replayed', 'exhausted')),
  next_retry_at timestamptz,
  last_error_at timestamptz NOT NULL DEFAULT now(),
  replayed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_dlq_status_retry
  ON public.webhook_dead_letters (status, next_retry_at, created_at DESC);

CREATE TABLE IF NOT EXISTS public.privacy_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'expired')),
  object_key text,
  file_bytes bigint NOT NULL DEFAULT 0,
  checksum_sha256 text,
  payload_json jsonb,
  error_message text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_privacy_exports_user_created
  ON public.privacy_exports (user_id, created_at DESC);

COMMIT;

-- ============================================================================
-- 005_schema_integrity_and_indexes.sql
-- ============================================================================
-- ============================================================================
-- Migration 005: Schema Integrity Constraints, Foreign Keys, Complete RLS, & Indexes
-- Forward-only, idempotent hardening for Neon PostgreSQL + pgvector
-- ============================================================================

BEGIN;

-- 1. Clean up any orphaned child rows before adding cascading foreign keys
DELETE FROM public.conversion_jobs cj
WHERE NOT EXISTS (SELECT 1 FROM public.flipbooks f WHERE f.id = cj.flipbook_id);

DELETE FROM public.analytics_events ae
WHERE NOT EXISTS (SELECT 1 FROM public.flipbooks f WHERE f.id = ae.flipbook_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversion_jobs_flipbook') THEN
    ALTER TABLE public.conversion_jobs
      ADD CONSTRAINT fk_conversion_jobs_flipbook
      FOREIGN KEY (flipbook_id) REFERENCES public.flipbooks(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_analytics_events_flipbook') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT fk_analytics_events_flipbook
      FOREIGN KEY (flipbook_id) REFERENCES public.flipbooks(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 2. Normalize values and enforce domain CHECK constraints
UPDATE public.profiles
SET billing_status = 'free'
WHERE billing_status NOT IN ('free', 'active', 'trialing', 'past_due', 'canceled', 'frozen', 'unpaid');

UPDATE public.flipbooks
SET visibility = 'private'
WHERE visibility NOT IN ('private', 'unlisted', 'public', 'restricted');

UPDATE public.flipbooks
SET publish_status = 'draft'
WHERE publish_status NOT IN ('draft', 'published', 'unlisted', 'archived');

UPDATE public.flipbooks
SET processing_status = 'ready'
WHERE processing_status NOT IN ('queued', 'processing', 'ready', 'failed');

UPDATE public.flipbooks
SET access_mode = 'public_link'
WHERE access_mode NOT IN ('public_link', 'passcode', 'lead_gate', 'org_sso', 'grant_only', 'invite_only', 'private');

UPDATE public.subscriptions
SET plan_tier = 'free'
WHERE plan_tier NOT IN ('free', 'standard', 'enterprise');

UPDATE public.subscriptions
SET interval = 'month'
WHERE interval NOT IN ('month', 'year');

UPDATE public.subscriptions
SET status = 'active'
WHERE status NOT IN ('active', 'trialing', 'past_due', 'canceled', 'halted', 'paused', 'created', 'authenticated');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_role') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_role CHECK (role IN ('viewer', 'editor', 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_plan_tier') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_plan_tier CHECK (plan_tier IN ('free', 'standard', 'enterprise'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_billing_status') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_billing_status CHECK (billing_status IN ('free', 'active', 'trialing', 'past_due', 'canceled', 'frozen', 'unpaid'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_visibility') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_visibility CHECK (visibility IN ('private', 'unlisted', 'public', 'restricted'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_publish_status') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_publish_status CHECK (publish_status IN ('draft', 'published', 'unlisted', 'archived'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_processing_status') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_processing_status CHECK (processing_status IN ('queued', 'processing', 'ready', 'failed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_access_mode') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_access_mode CHECK (access_mode IN ('public_link', 'passcode', 'lead_gate', 'org_sso', 'grant_only', 'invite_only', 'private'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscriptions_plan_tier') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT chk_subscriptions_plan_tier CHECK (plan_tier IN ('free', 'standard', 'enterprise'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscriptions_interval') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT chk_subscriptions_interval CHECK (interval IN ('month', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscriptions_status') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT chk_subscriptions_status CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'halted', 'paused', 'created', 'authenticated'));
  END IF;
END $$;

-- 3. Complete RLS policies on flipbook/tenant child tables enabled in 002
CREATE OR REPLACE FUNCTION public.can_access_flipbook(p_flipbook_id uuid, p_roles text[] DEFAULT ARRAY['admin','editor','viewer'])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.flipbooks f
    WHERE f.id = p_flipbook_id
      AND f.deleted_at IS NULL
      AND (
        f.user_id = public.app_current_user_id()
        OR (f.workspace_id IS NOT NULL AND public.is_workspace_member(f.workspace_id, p_roles))
      )
  );
$$;

DROP POLICY IF EXISTS share_links_member_select ON public.share_links;
CREATE POLICY share_links_member_select ON public.share_links
  FOR SELECT
  USING (public.can_access_flipbook(flipbook_id));

DROP POLICY IF EXISTS share_links_editor_write ON public.share_links;
CREATE POLICY share_links_editor_write ON public.share_links
  FOR ALL
  USING (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbook_leads_editor_all ON public.flipbook_leads;
CREATE POLICY flipbook_leads_editor_all ON public.flipbook_leads
  FOR ALL
  USING (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbook_reader_inputs_editor_all ON public.flipbook_reader_inputs;
CREATE POLICY flipbook_reader_inputs_editor_all ON public.flipbook_reader_inputs
  FOR ALL
  USING (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbook_interactions_member_select ON public.flipbook_interactions;
CREATE POLICY flipbook_interactions_member_select ON public.flipbook_interactions
  FOR SELECT
  USING (public.can_access_flipbook(ebook_id));

DROP POLICY IF EXISTS flipbook_interactions_editor_write ON public.flipbook_interactions;
CREATE POLICY flipbook_interactions_editor_write ON public.flipbook_interactions
  FOR ALL
  USING (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS api_keys_owner_or_admin ON public.api_keys;
CREATE POLICY api_keys_owner_or_admin ON public.api_keys
  FOR ALL
  USING (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  )
  WITH CHECK (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  );

DROP POLICY IF EXISTS webhook_endpoints_owner_or_admin ON public.webhook_endpoints;
CREATE POLICY webhook_endpoints_owner_or_admin ON public.webhook_endpoints
  FOR ALL
  USING (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  )
  WITH CHECK (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  );

DROP POLICY IF EXISTS custom_domains_editor_all ON public.custom_domains;
CREATE POLICY custom_domains_editor_all ON public.custom_domains
  FOR ALL
  USING (owner_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']))
  WITH CHECK (owner_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

-- 4. Enable RLS on remaining sensitive tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ebook_share_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_dead_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_self_all ON public.profiles;
CREATE POLICY profiles_self_all ON public.profiles
  FOR ALL
  USING (deleted_at IS NULL AND id = public.app_current_user_id())
  WITH CHECK (id = public.app_current_user_id());

DROP POLICY IF EXISTS subscriptions_self_select ON public.subscriptions;
CREATE POLICY subscriptions_self_select ON public.subscriptions
  FOR SELECT
  USING (user_id = public.app_current_user_id());

DROP POLICY IF EXISTS billing_payments_self_select ON public.billing_payments;
CREATE POLICY billing_payments_self_select ON public.billing_payments
  FOR SELECT
  USING (user_id = public.app_current_user_id());

DROP POLICY IF EXISTS organizations_member_select ON public.organizations;
CREATE POLICY organizations_member_select ON public.organizations
  FOR SELECT
  USING (admin_user_id = public.app_current_user_id() OR public.is_workspace_member(id));

DROP POLICY IF EXISTS organization_members_member_select ON public.organization_members;
CREATE POLICY organization_members_member_select ON public.organization_members
  FOR SELECT
  USING (user_id = public.app_current_user_id() OR public.is_workspace_member(org_id));

DROP POLICY IF EXISTS conversion_jobs_member_all ON public.conversion_jobs;
CREATE POLICY conversion_jobs_member_all ON public.conversion_jobs
  FOR ALL
  USING (user_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id))
  WITH CHECK (user_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS book_chunks_member_select ON public.book_chunks;
CREATE POLICY book_chunks_member_select ON public.book_chunks
  FOR SELECT
  USING (public.can_access_flipbook(flipbook_id));

DROP POLICY IF EXISTS analytics_events_member_select ON public.analytics_events;
CREATE POLICY analytics_events_member_select ON public.analytics_events
  FOR SELECT
  USING (public.can_access_flipbook(flipbook_id));

DROP POLICY IF EXISTS access_grants_member_all ON public.access_grants;
CREATE POLICY access_grants_member_all ON public.access_grants
  FOR ALL
  USING (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS ebook_share_events_owner_all ON public.ebook_share_events;
CREATE POLICY ebook_share_events_owner_all ON public.ebook_share_events
  FOR ALL
  USING (user_id = public.app_current_user_id() OR public.can_access_flipbook(ebook_id))
  WITH CHECK (user_id = public.app_current_user_id() OR public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS privacy_exports_self_all ON public.privacy_exports;
CREATE POLICY privacy_exports_self_all ON public.privacy_exports
  FOR ALL
  USING (user_id = public.app_current_user_id())
  WITH CHECK (user_id = public.app_current_user_id());

-- Note: processed_webhook_events and webhook_dead_letters have RLS enabled with zero user policies,
-- restricting direct access strictly to table owner / backend service connections.

-- 5. Performance & lookup indexes
CREATE INDEX IF NOT EXISTS idx_analytics_events_flipbook_created
  ON public.analytics_events (flipbook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_flipbook_created
  ON public.conversion_jobs (flipbook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_flipbooks_public_created
  ON public.flipbooks (created_at DESC)
  WHERE visibility = 'public' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_privacy_exports_expires_at
  ON public.privacy_exports (expires_at)
  WHERE expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_access_grants_flipbook_email
  ON public.access_grants (flipbook_id, lower(email));

CREATE INDEX IF NOT EXISTS idx_share_links_flipbook
  ON public.share_links (flipbook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_book_chunks_embedding_hnsw
  ON public.book_chunks USING hnsw (embedding vector_cosine_ops);

COMMIT;

-- ============================================================================
-- 006_perf_covering_indexes.sql
-- ============================================================================
-- Migration 006: Covering & partial indexes for Neon PostgreSQL hot-path queries
-- Non-destructive CREATE INDEX IF NOT EXISTS statements.

CREATE INDEX IF NOT EXISTS idx_flipbooks_user_active_usage
  ON public.flipbooks (user_id, updated_at DESC)
  INCLUDE (size_bytes)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_flipbooks_workspace_active_updated
  ON public.flipbooks (workspace_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_workspace_created
  ON public.audit_logs (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_objects_cleanup_pending
  ON public.media_objects (created_at)
  WHERE status = 'pending';

-- ============================================================================
-- 007_clerk_sync_and_audit.sql
-- ============================================================================
-- ============================================================================
-- Clerk <-> Neon Zero-Drift Auth Sync, Idempotency Ledger & Audit Hardening
-- ============================================================================

BEGIN;

-- 1. Profiles: Clerk identity ownership metadata & soft-delete safe email index
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS clerk_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;

DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_active_lower_email
    ON public.profiles (lower(email))
    WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> '';
EXCEPTION WHEN unique_violation THEN
  CREATE INDEX IF NOT EXISTS idx_profiles_active_lower_email
    ON public.profiles (lower(email))
    WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> '';
END $$;

-- 2. Workspaces: Clerk Organization ID mapping (for organization.* webhooks & reconcile)
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS clerk_org_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_clerk_org_id
  ON public.workspaces (clerk_org_id)
  WHERE clerk_org_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Webhook Idempotency Ledger: payload hash, status, entity tracking, and timestamps
ALTER TABLE public.processed_webhook_events
  ADD COLUMN IF NOT EXISTS clerk_entity_id text,
  ADD COLUMN IF NOT EXISTS payload_hash text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'processed',
  ADD COLUMN IF NOT EXISTS error_message text,
  ADD COLUMN IF NOT EXISTS received_at timestamptz NOT NULL DEFAULT now();

-- 4. Immutable Audit Trail: Svix correlation, sync source, and target user
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS svix_id text,
  ADD COLUMN IF NOT EXISTS sync_source text,
  ADD COLUMN IF NOT EXISTS target_user_id text;

CREATE INDEX IF NOT EXISTS idx_audit_logs_svix_id
  ON public.audit_logs (svix_id)
  WHERE svix_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_sync_source
  ON public.audit_logs (sync_source, created_at DESC)
  WHERE sync_source IS NOT NULL;

COMMIT;

-- ============================================================================
-- 008_standard_share_limit_200.sql
-- ============================================================================
-- Update Standard plan daily share quota to 200 shares / UTC day
BEGIN;

UPDATE public.plans
SET daily_share_limit = 200
WHERE slug = 'standard';

COMMIT;

-- ============================================================================
-- 009_collections.sql
-- ============================================================================
-- ============================================================================
-- Folders / Collections Management System (Max Depth 3, Safe Delete)
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  organization_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.collections(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  color text NOT NULL DEFAULT 'blue' CHECK (color IN ('slate', 'blue', 'emerald', 'amber')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_personal_unique_name
  ON public.collections (user_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_org_unique_name
  ON public.collections (organization_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE organization_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_collections_user_scope
  ON public.collections (user_id)
  WHERE organization_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_collections_org_scope
  ON public.collections (organization_id)
  WHERE organization_id IS NOT NULL;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS collection_id uuid REFERENCES public.collections(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_flipbooks_collection_id
  ON public.flipbooks (collection_id)
  WHERE deleted_at IS NULL;

COMMIT;

-- ============================================================================
-- 010_unified_polymorphic_sharing.sql
-- ============================================================================
-- ============================================================================
-- Unified Polymorphic Sharing (ebook | chapter | collection) & Atomic Quotas
-- ============================================================================

BEGIN;

ALTER TABLE public.share_links
  ALTER COLUMN flipbook_id DROP NOT NULL;

ALTER TABLE public.share_links
  ADD COLUMN IF NOT EXISTS resource_type text NOT NULL DEFAULT 'ebook'
    CHECK (resource_type IN ('ebook', 'chapter', 'collection')),
  ADD COLUMN IF NOT EXISTS resource_id text,
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS access_mode text NOT NULL DEFAULT 'public'
    CHECK (access_mode IN ('public', 'passcode', 'org_only', 'invite_only')),
  ADD COLUMN IF NOT EXISTS include_subfolders boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS chapter_start_page integer,
  ADD COLUMN IF NOT EXISTS chapter_end_page integer,
  ADD COLUMN IF NOT EXISTS allowed_emails text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.share_links
SET resource_id = flipbook_id::text
WHERE resource_id IS NULL AND flipbook_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_share_links_resource
  ON public.share_links (resource_type, resource_id)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.share_daily_quotas (
  user_id text NOT NULL,
  utc_date date NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')::DATE,
  share_count integer NOT NULL DEFAULT 0 CHECK (share_count >= 0),
  PRIMARY KEY (user_id, utc_date)
);

COMMIT;

-- ============================================================================
-- 011_collections_customization.sql
-- ============================================================================
-- Expand collection colors (slate, blue, emerald, amber, rose, teal) + description & sort_order
BEGIN;

ALTER TABLE public.collections
  DROP CONSTRAINT IF EXISTS collections_color_check,
  ADD CONSTRAINT collections_color_check CHECK (color IN ('slate', 'blue', 'emerald', 'amber', 'rose', 'teal')),
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

COMMIT;

-- ============================================================================
-- 012_tactile_folder_colors.sql
-- ============================================================================
-- Expand collections.color check constraint for tactile layered folder palette (zero purple)
BEGIN;

ALTER TABLE public.collections
  DROP CONSTRAINT IF EXISTS collections_color_check,
  ADD CONSTRAINT collections_color_check CHECK (
    color IN ('blue', 'coral', 'tangerine', 'rose', 'amber', 'blush', 'sand', 'emerald', 'teal', 'slate')
  );

COMMIT;

-- ============================================================================
-- 013_categories.sql
-- ============================================================================
-- ============================================================================
-- Categories & Post-Upload Organization System
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  organization_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name varchar(48) NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 48),
  slug varchar(64) NOT NULL,
  color varchar(16) NOT NULL DEFAULT 'blue' CHECK (
    color IN ('blue', 'coral', 'tangerine', 'rose', 'amber', 'blush', 'sand', 'emerald', 'teal', 'slate')
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_personal_unique_name
  ON public.categories (user_id, lower(btrim(name)))
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_org_unique_name
  ON public.categories (organization_id, lower(btrim(name)))
  WHERE organization_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ebook_categories (
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  PRIMARY KEY (ebook_id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_ebook_categories_category_id
  ON public.ebook_categories (category_id);

COMMIT;

-- ============================================================================
-- 014_media_assets_and_editor_config.sql
-- ============================================================================
-- Dedicated workspace-scoped Media Vault for Editor logos, backgrounds, audio, and hotspots,
-- plus unified editor_config and toc_items columns on public.flipbooks.

BEGIN;

CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  organization_id uuid NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  asset_kind varchar(24) NOT NULL CHECK (asset_kind IN ('logo', 'background', 'audio', 'hotspot_image', 'hotspot_video')),
  r2_key text NOT NULL UNIQUE,
  original_filename varchar(255) NOT NULL DEFAULT '',
  mime_type varchar(100) NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  duration_ms integer NULL,
  width integer NULL,
  height integer NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_assets_personal
  ON public.media_assets (user_id, asset_kind, created_at DESC)
  WHERE organization_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_media_assets_org
  ON public.media_assets (organization_id, asset_kind, created_at DESC)
  WHERE organization_id IS NOT NULL;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS editor_config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS toc_items jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;

-- ============================================================================
-- 015_share_links_embed_and_invites.sql
-- ============================================================================
-- Add embed flags, origin allowlist, last_accessed_at, and normalized share_link_invites.

BEGIN;

ALTER TABLE public.share_links
  ADD COLUMN IF NOT EXISTS allow_embed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allowed_embed_origins text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS last_accessed_at timestamptz NULL;

CREATE TABLE IF NOT EXISTS public.share_link_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_link_id uuid NOT NULL REFERENCES public.share_links(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (share_link_id, email)
);

CREATE INDEX IF NOT EXISTS idx_share_link_invites_link_id
  ON public.share_link_invites (share_link_id);

COMMIT;

-- ============================================================================
-- 016_share_links_allowed_emails_default.sql
-- ============================================================================
ALTER TABLE public.share_links
  ALTER COLUMN allowed_emails SET DEFAULT '{}'::text[],
  ALTER COLUMN allowed_embed_origins SET DEFAULT '{}'::text[];

-- ============================================================================
-- 017_persist_runtime_tables.sql
-- ============================================================================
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

-- ============================================================================
-- 018_supabase_hardening.sql
-- ============================================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS vector;

DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rec.tablename);
  END LOOP;
END
$$;

DO $$
DECLARE
  tbl text;
  missing_policy_tables text[] := ARRAY[
    'plans',
    'processed_webhook_events',
    'webhook_dead_letters',
    'collections',
    'share_daily_quotas',
    'categories',
    'ebook_categories',
    'media_assets',
    'share_link_invites',
    'reader_states',
    'developer_api_keys',
    'developer_webhooks',
    'schema_migrations'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'flipverse_app') THEN
    FOREACH tbl IN ARRAY missing_policy_tables LOOP
      IF to_regclass('public.' || tbl) IS NOT NULL THEN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_policies
          WHERE schemaname = 'public'
            AND tablename = tbl
            AND policyname = tbl || '_flipverse_app_all'
        ) THEN
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO flipverse_app USING (true) WITH CHECK (true)',
            tbl || '_flipverse_app_all',
            tbl
          );
        END IF;
      END IF;
    END LOOP;
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON SCHEMA public FROM anon;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM authenticated;
  END IF;
END
$$;

COMMIT;

-- Record migrations in public.schema_migrations
CREATE TABLE IF NOT EXISTS public.schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.schema_migrations (filename) VALUES ('001_neon_schema.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('002_multi_tenant_workspaces_and_invitations.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('003_webhook_and_media_hardening.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('004_lifecycle_exports_and_dlq.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('005_schema_integrity_and_indexes.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('006_perf_covering_indexes.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('007_clerk_sync_and_audit.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('008_standard_share_limit_200.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('009_collections.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('010_unified_polymorphic_sharing.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('011_collections_customization.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('012_tactile_folder_colors.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('013_categories.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('014_media_assets_and_editor_config.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('015_share_links_embed_and_invites.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('016_share_links_allowed_emails_default.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('017_persist_runtime_tables.sql') ON CONFLICT (filename) DO NOTHING;
INSERT INTO public.schema_migrations (filename) VALUES ('018_supabase_hardening.sql') ON CONFLICT (filename) DO NOTHING;
