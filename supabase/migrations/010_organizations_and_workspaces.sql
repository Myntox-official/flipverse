CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  plan_tier text NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'standard', 'enterprise')),
  seat_limit integer NOT NULL DEFAULT 5,
  storage_limit_bytes bigint NOT NULL DEFAULT 1048576000,
  branding_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, slug)
);

CREATE TABLE IF NOT EXISTS public.org_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin', 'editor', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_memberships_user ON public.org_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_org_memberships_org ON public.org_memberships(org_id);

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS access_mode text NOT NULL DEFAULT 'public_link'
    CHECK (access_mode IN ('public_link', 'passcode', 'lead_gate', 'org_sso', 'grant_only')),
  ADD COLUMN IF NOT EXISTS allowed_embed_origins text[] NOT NULL DEFAULT ARRAY[]::text[];

ALTER TABLE public.custom_domains
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL;

ALTER TABLE public.conversion_jobs
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;

CREATE OR REPLACE FUNCTION public.is_org_member(target_org_id uuid, allowed_roles text[] DEFAULT ARRAY['admin', 'editor', 'viewer'])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.org_id = target_org_id
      AND m.user_id = (auth.jwt()->>'sub')
      AND m.role = ANY(allowed_roles)
  );
$$;

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "orgs_member_select" ON public.organizations;
CREATE POLICY "orgs_member_select" ON public.organizations
  FOR SELECT USING (public.is_org_member(id));

DROP POLICY IF EXISTS "workspaces_member_select" ON public.workspaces;
CREATE POLICY "workspaces_member_select" ON public.workspaces
  FOR SELECT USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS "org_memberships_member_select" ON public.org_memberships;
CREATE POLICY "org_memberships_member_select" ON public.org_memberships
  FOR SELECT USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS "flipbooks_org_member_select" ON public.flipbooks;
CREATE POLICY "flipbooks_org_member_select" ON public.flipbooks
  FOR SELECT USING (org_id IS NOT NULL AND public.is_org_member(org_id));

DROP POLICY IF EXISTS "conversion_jobs_org_member_select" ON public.conversion_jobs;
CREATE POLICY "conversion_jobs_org_member_select" ON public.conversion_jobs
  FOR SELECT USING (org_id IS NOT NULL AND public.is_org_member(org_id));

DROP POLICY IF EXISTS "workspaces_editor_write" ON public.workspaces;
CREATE POLICY "workspaces_editor_write" ON public.workspaces
  FOR ALL USING (public.is_org_member(org_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.is_org_member(org_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS "org_memberships_admin_manage" ON public.org_memberships;
CREATE POLICY "org_memberships_admin_manage" ON public.org_memberships
  FOR ALL USING (public.is_org_member(org_id, ARRAY['admin']))
  WITH CHECK (public.is_org_member(org_id, ARRAY['admin']));
