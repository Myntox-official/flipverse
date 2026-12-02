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
