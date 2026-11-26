BEGIN;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'profiles',
        'flipbooks',
        'hotspots',
        'share_links',
        'access_grants',
        'analytics',
        'audit_logs',
        'organizations',
        'org_memberships',
        'workspaces',
        'organization_members',
        'ebook_share_events'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END
$$;
DROP POLICY IF EXISTS "storage_flipbooks_admin_all" ON storage.objects;

DROP FUNCTION IF EXISTS public.current_user_role() CASCADE;
DROP FUNCTION IF EXISTS public.admin_get_overview(integer) CASCADE;
DROP FUNCTION IF EXISTS public.admin_update_user_role(text, text) CASCADE;
DROP FUNCTION IF EXISTS public.admin_set_user_banned(text, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.admin_revoke_share_link(uuid) CASCADE;
DROP FUNCTION IF EXISTS public.admin_moderate_flipbook(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.admin_delete_flipbook(uuid) CASCADE;
DROP FUNCTION IF EXISTS public.set_flipbook_passcode(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.verify_share_token_passcode(text, text) CASCADE;
DROP FUNCTION IF EXISTS public.resolve_share_link_access(text, text) CASCADE;
DROP FUNCTION IF EXISTS public.sync_clerk_profile(text, text, text, text) CASCADE;
DROP TYPE IF EXISTS public.user_role CASCADE;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_plan_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_plan_tier_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS users_plan_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS users_free_role_only_viewer;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS users_standard_no_admin;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role text,
  ADD COLUMN IF NOT EXISTS is_suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ebooks_generated_count integer NOT NULL DEFAULT 0;

UPDATE public.profiles
SET plan_tier = CASE
  WHEN plan_tier IN ('free', 'standard', 'enterprise') THEN plan_tier
  ELSE 'free'
END;

UPDATE public.profiles
SET role = CASE
  WHEN plan_tier = 'free' THEN 'viewer'
  WHEN plan_tier = 'standard' AND role = 'admin' THEN 'editor'
  WHEN role IN ('viewer', 'editor', 'admin') THEN role
  ELSE 'viewer'
END;

UPDATE public.profiles p
SET ebooks_generated_count = GREATEST(
  p.ebooks_generated_count,
  COALESCE((SELECT count(*)::integer FROM public.flipbooks f WHERE f.user_id = p.id), 0)
);

ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'viewer',
  ALTER COLUMN role SET NOT NULL,
  ALTER COLUMN plan_tier SET DEFAULT 'free',
  ALTER COLUMN plan_tier SET NOT NULL;

ALTER TABLE public.profiles
  ADD CONSTRAINT users_role_check CHECK (role IN ('viewer', 'editor', 'admin')),
  ADD CONSTRAINT users_plan_check CHECK (plan_tier IN ('free', 'standard', 'enterprise')),
  ADD CONSTRAINT users_free_role_only_viewer CHECK (plan_tier <> 'free' OR role = 'viewer'),
  ADD CONSTRAINT users_standard_no_admin CHECK (plan_tier <> 'standard' OR role IN ('viewer', 'editor'));

CREATE OR REPLACE FUNCTION public.protect_profile_billing_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  jwt_role text := COALESCE(current_setting('request.jwt.claim.role', true), '');
  is_privileged boolean := (
    jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  );
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT is_privileged THEN
      NEW.role := 'viewer';
      NEW.plan_tier := 'free';
      NEW.is_suspended := false;
      NEW.ebooks_generated_count := 0;
      NEW.storage_used_bytes := 0;
      NEW.billing_cycle := 'annual';
    END IF;
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF NOT is_privileged THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Forbidden: role changes require verified server authorization.';
    END IF;
    IF NEW.plan_tier IS DISTINCT FROM OLD.plan_tier THEN
      RAISE EXCEPTION 'Forbidden: plan_tier can only be modified by server-side billing webhooks.';
    END IF;
    IF NEW.is_suspended IS DISTINCT FROM OLD.is_suspended THEN
      RAISE EXCEPTION 'Forbidden: is_suspended cannot be modified directly by clients.';
    END IF;
    IF NEW.ebooks_generated_count IS DISTINCT FROM OLD.ebooks_generated_count THEN
      RAISE EXCEPTION 'Forbidden: ebooks_generated_count is managed strictly by server quota RPCs.';
    END IF;
    IF NEW.storage_used_bytes IS DISTINCT FROM OLD.storage_used_bytes THEN
      RAISE EXCEPTION 'Forbidden: storage_used_bytes is managed strictly by server storage hooks.';
    END IF;
    IF NEW.billing_cycle IS DISTINCT FROM OLD.billing_cycle THEN
      RAISE EXCEPTION 'Forbidden: billing_cycle can only be updated via verified checkout.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_billing_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_billing_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_billing_columns();

CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  plan_tier text NOT NULL DEFAULT 'enterprise' CHECK (plan_tier IN ('free', 'standard', 'enterprise')),
  seat_limit integer NOT NULL DEFAULT 100,
  storage_limit_bytes bigint NOT NULL DEFAULT 107374182400,
  branding_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS admin_user_id text REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS access_mode text NOT NULL DEFAULT 'public_link'
    CHECK (access_mode IN ('public_link', 'passcode', 'lead_gate', 'org_sso', 'grant_only')),
  ADD COLUMN IF NOT EXISTS allowed_embed_origins text[] NOT NULL DEFAULT ARRAY[]::text[];

CREATE TABLE IF NOT EXISTS public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_org_single_admin
  ON public.organization_members (org_id)
  WHERE role = 'admin';

CREATE INDEX IF NOT EXISTS idx_org_members_org_user
  ON public.organization_members (org_id, user_id);

CREATE TABLE IF NOT EXISTS public.ebook_share_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  share_token text UNIQUE NOT NULL,
  shared_date date NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')::DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ebook_share_events_user_date
  ON public.ebook_share_events (user_id, shared_date);

CREATE INDEX IF NOT EXISTS idx_ebook_share_events_token
  ON public.ebook_share_events (share_token);

CREATE TABLE IF NOT EXISTS public.share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  created_by text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token text UNIQUE NOT NULL,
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

CREATE TABLE IF NOT EXISTS public.access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  granted_by text NOT NULL,
  grantee_user_id text,
  grantee_email text,
  grantee_group_id text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.enforce_and_record_ebook_generation(
  p_user_id text,
  p_org_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user public.profiles%ROWTYPE;
  v_member public.organization_members%ROWTYPE;
  v_next_count integer;
BEGIN
  SELECT * INTO v_user
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'USER_NOT_FOUND', 'reason', 'User record does not exist.');
  END IF;

  IF v_user.is_suspended THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'ACCOUNT_SUSPENDED', 'reason', 'Account is suspended.');
  END IF;

  IF p_org_id IS NOT NULL THEN
    SELECT * INTO v_member
    FROM public.organization_members
    WHERE org_id = p_org_id AND user_id = p_user_id;

    IF NOT FOUND OR v_member.status <> 'active' THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'ORG_MEMBERSHIP_REQUIRED', 'reason', 'Active organization membership required.');
    END IF;

    IF v_member.role NOT IN ('admin', 'editor') THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'FORBIDDEN_ROLE', 'reason', 'Organization editor or admin role required to generate ebooks.');
    END IF;

    v_next_count := v_user.ebooks_generated_count + 1;
    UPDATE public.profiles
    SET ebooks_generated_count = v_next_count, updated_at = now()
    WHERE id = p_user_id;

    RETURN jsonb_build_object('allowed', true, 'limit', NULL, 'used', v_next_count, 'remaining', NULL);
  END IF;

  IF v_user.plan_tier = 'enterprise' AND v_user.role = 'viewer' THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'FORBIDDEN_ROLE', 'reason', 'Enterprise viewers have read-only access.');
  END IF;

  IF v_user.plan_tier = 'free' THEN
    IF v_user.ebooks_generated_count >= 3 THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'code', 'FREE_GENERATION_LIMIT_REACHED',
        'limit', 3,
        'used', v_user.ebooks_generated_count,
        'remaining', 0
      );
    END IF;

    v_next_count := v_user.ebooks_generated_count + 1;
    UPDATE public.profiles
    SET ebooks_generated_count = v_next_count, updated_at = now()
    WHERE id = p_user_id;

    RETURN jsonb_build_object(
      'allowed', true,
      'limit', 3,
      'used', v_next_count,
      'remaining', GREATEST(0, 3 - v_next_count)
    );
  END IF;

  v_next_count := v_user.ebooks_generated_count + 1;
  UPDATE public.profiles
  SET ebooks_generated_count = v_next_count, updated_at = now()
  WHERE id = p_user_id;

  RETURN jsonb_build_object('allowed', true, 'limit', NULL, 'used', v_next_count, 'remaining', NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_and_record_share(
  p_user_id text,
  p_ebook_id uuid,
  p_share_token text,
  p_org_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user public.profiles%ROWTYPE;
  v_member public.organization_members%ROWTYPE;
  v_today date := (NOW() AT TIME ZONE 'UTC')::DATE;
  v_daily_used integer;
BEGIN
  SELECT * INTO v_user
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'USER_NOT_FOUND', 'reason', 'User record does not exist.');
  END IF;

  IF v_user.is_suspended THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'ACCOUNT_SUSPENDED', 'reason', 'Account is suspended.');
  END IF;

  IF p_org_id IS NOT NULL THEN
    SELECT * INTO v_member
    FROM public.organization_members
    WHERE org_id = p_org_id AND user_id = p_user_id;

    IF NOT FOUND OR v_member.status <> 'active' THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'ORG_MEMBERSHIP_REQUIRED', 'reason', 'Active organization membership required.');
    END IF;

    IF v_member.role NOT IN ('admin', 'editor') THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'FORBIDDEN_ROLE', 'reason', 'Organization editor or admin role required to share ebooks.');
    END IF;

    INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, shared_date)
    VALUES (p_user_id, p_ebook_id, p_org_id, p_share_token, v_today);

    RETURN jsonb_build_object('allowed', true, 'limit', NULL, 'used', NULL, 'remaining', NULL);
  END IF;

  IF v_user.plan_tier = 'free' THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'SHARING_DISABLED_ON_FREE_PLAN',
      'limit', 0,
      'used', 0,
      'remaining', 0
    );
  END IF;

  IF v_user.plan_tier = 'enterprise' THEN
    IF v_user.role = 'viewer' THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'FORBIDDEN_ROLE', 'reason', 'Enterprise viewers cannot share ebooks.');
    END IF;

    INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, shared_date)
    VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

    RETURN jsonb_build_object('allowed', true, 'limit', NULL, 'used', NULL, 'remaining', NULL);
  END IF;

  SELECT count(*)::integer INTO v_daily_used
  FROM public.ebook_share_events
  WHERE user_id = p_user_id
    AND shared_date = v_today
    AND org_id IS NULL;

  IF v_daily_used >= 200 THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'DAILY_SHARE_LIMIT_REACHED',
      'limit', 200,
      'used', v_daily_used,
      'remaining', 0
    );
  END IF;

  INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, shared_date)
  VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

  RETURN jsonb_build_object(
    'allowed', true,
    'limit', 200,
    'used', v_daily_used + 1,
    'remaining', GREATEST(0, 200 - (v_daily_used + 1))
  );
END;
$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ebook_share_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbooks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "profiles_select_own"
  ON public.profiles
  FOR SELECT
  USING ((auth.jwt()->>'sub') = id);

CREATE POLICY "profiles_insert_own"
  ON public.profiles
  FOR INSERT
  WITH CHECK ((auth.jwt()->>'sub') = id);

CREATE POLICY "profiles_update_own"
  ON public.profiles
  FOR UPDATE
  USING ((auth.jwt()->>'sub') = id)
  WITH CHECK ((auth.jwt()->>'sub') = id);

CREATE POLICY "orgs_member_select"
  ON public.organizations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.org_id = organizations.id
        AND m.user_id = (auth.jwt()->>'sub')
        AND m.status = 'active'
    )
  );

CREATE POLICY "orgs_admin_insert"
  ON public.organizations
  FOR INSERT
  WITH CHECK (
    admin_user_id = (auth.jwt()->>'sub')
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (auth.jwt()->>'sub')
        AND p.plan_tier = 'enterprise'
        AND p.role = 'admin'
        AND p.is_suspended = false
    )
  );

CREATE POLICY "orgs_admin_update"
  ON public.organizations
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.org_id = organizations.id
        AND m.user_id = (auth.jwt()->>'sub')
        AND m.role = 'admin'
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    admin_user_id = (auth.jwt()->>'sub')
    AND plan_tier = 'enterprise'
  );

CREATE POLICY "orgs_admin_delete"
  ON public.organizations
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.org_id = organizations.id
        AND m.user_id = (auth.jwt()->>'sub')
        AND m.role = 'admin'
        AND m.status = 'active'
    )
  );

CREATE POLICY "org_members_select"
  ON public.organization_members
  FOR SELECT
  USING (
    user_id = (auth.jwt()->>'sub')
    OR EXISTS (
      SELECT 1 FROM public.organization_members a
      WHERE a.org_id = organization_members.org_id
        AND a.user_id = (auth.jwt()->>'sub')
        AND a.role = 'admin'
        AND a.status = 'active'
    )
  );

CREATE POLICY "org_members_admin_insert"
  ON public.organization_members
  FOR INSERT
  WITH CHECK (
    role IN ('editor', 'viewer')
    AND EXISTS (
      SELECT 1 FROM public.organization_members a
      WHERE a.org_id = organization_members.org_id
        AND a.user_id = (auth.jwt()->>'sub')
        AND a.role = 'admin'
        AND a.status = 'active'
    )
  );

CREATE POLICY "org_members_admin_update"
  ON public.organization_members
  FOR UPDATE
  USING (
    role IN ('editor', 'viewer')
    AND EXISTS (
      SELECT 1 FROM public.organization_members a
      WHERE a.org_id = organization_members.org_id
        AND a.user_id = (auth.jwt()->>'sub')
        AND a.role = 'admin'
        AND a.status = 'active'
    )
  )
  WITH CHECK (
    role IN ('editor', 'viewer')
    AND EXISTS (
      SELECT 1 FROM public.organization_members a
      WHERE a.org_id = organization_members.org_id
        AND a.user_id = (auth.jwt()->>'sub')
        AND a.role = 'admin'
        AND a.status = 'active'
    )
  );

CREATE POLICY "org_members_admin_delete"
  ON public.organization_members
  FOR DELETE
  USING (
    role IN ('editor', 'viewer')
    AND EXISTS (
      SELECT 1 FROM public.organization_members a
      WHERE a.org_id = organization_members.org_id
        AND a.user_id = (auth.jwt()->>'sub')
        AND a.role = 'admin'
        AND a.status = 'active'
    )
  );

CREATE POLICY "share_events_select_own_or_org"
  ON public.ebook_share_events
  FOR SELECT
  USING (
    user_id = (auth.jwt()->>'sub')
    OR (
      org_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.org_id = ebook_share_events.org_id
          AND m.user_id = (auth.jwt()->>'sub')
          AND m.status = 'active'
      )
    )
  );

DROP POLICY IF EXISTS "share_events_insert_own" ON public.ebook_share_events;
REVOKE INSERT, UPDATE, DELETE ON public.ebook_share_events FROM anon, authenticated;

CREATE POLICY "flipbooks_select_access"
  ON public.flipbooks
  FOR SELECT
  USING (
    (org_id IS NULL AND user_id = (auth.jwt()->>'sub'))
    OR (
      org_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.org_id = flipbooks.org_id
          AND m.user_id = (auth.jwt()->>'sub')
          AND m.status = 'active'
      )
    )
  );

CREATE POLICY "flipbooks_insert_access"
  ON public.flipbooks
  FOR INSERT
  WITH CHECK (
    user_id = (auth.jwt()->>'sub')
    AND (
      (
        org_id IS NULL
        AND EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (auth.jwt()->>'sub')
            AND p.is_suspended = false
            AND (p.plan_tier <> 'enterprise' OR p.role IN ('admin', 'editor'))
        )
      )
      OR (
        org_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.organization_members m
          WHERE m.org_id = flipbooks.org_id
            AND m.user_id = (auth.jwt()->>'sub')
            AND m.role IN ('admin', 'editor')
            AND m.status = 'active'
        )
      )
    )
  );

CREATE POLICY "flipbooks_update_access"
  ON public.flipbooks
  FOR UPDATE
  USING (
    (
      org_id IS NULL
      AND user_id = (auth.jwt()->>'sub')
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (auth.jwt()->>'sub')
          AND p.is_suspended = false
          AND p.plan_tier IN ('standard', 'enterprise')
          AND p.role IN ('editor', 'admin')
      )
    )
    OR (
      org_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.org_id = flipbooks.org_id
          AND m.user_id = (auth.jwt()->>'sub')
          AND m.role IN ('admin', 'editor')
          AND m.status = 'active'
      )
    )
  )
  WITH CHECK (
    (
      org_id IS NULL
      AND user_id = (auth.jwt()->>'sub')
    )
    OR (
      org_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.org_id = flipbooks.org_id
          AND m.user_id = (auth.jwt()->>'sub')
          AND m.role IN ('admin', 'editor')
          AND m.status = 'active'
      )
    )
  );

CREATE POLICY "flipbooks_delete_access"
  ON public.flipbooks
  FOR DELETE
  USING (
    (
      org_id IS NULL
      AND user_id = (auth.jwt()->>'sub')
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (auth.jwt()->>'sub')
          AND p.is_suspended = false
          AND p.plan_tier IN ('standard', 'enterprise')
          AND p.role IN ('editor', 'admin')
      )
    )
    OR (
      org_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.org_id = flipbooks.org_id
          AND m.user_id = (auth.jwt()->>'sub')
          AND m.role IN ('admin', 'editor')
          AND m.status = 'active'
      )
    )
  );

DO $$
DECLARE
  opt_tbl text;
  pol record;
  fn_sig text;
BEGIN
  FOR opt_tbl IN SELECT unnest(ARRAY[
    'conversion_jobs',
    'custom_domains',
    'book_chunks',
    'analytics_daily_rollups',
    'api_keys',
    'webhook_endpoints',
    'webhook_deliveries',
    'webhook_events',
    'reader_analytics',
    'rate_limits',
    'security_audit_logs'
  ]) LOOP
    IF to_regclass('public.' || opt_tbl) IS NOT NULL THEN
      FOR pol IN
        SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = opt_tbl
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, opt_tbl);
      END LOOP;
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', opt_tbl);
      EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', opt_tbl);
    END IF;
  END LOOP;

  IF to_regclass('public.rate_limits') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.rate_limits FROM anon, authenticated';
  END IF;
  IF to_regclass('public.webhook_events') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON public.webhook_events FROM anon, authenticated';
  END IF;

  FOR fn_sig IN
    SELECT oid::regprocedure::text
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname = 'match_book_chunks'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn_sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
  END LOOP;
END
$$;

DROP FUNCTION IF EXISTS public.is_org_member(uuid, text[]) CASCADE;
DROP TABLE IF EXISTS public.org_invitations CASCADE;
DROP TABLE IF EXISTS public.org_memberships CASCADE;
DROP TABLE IF EXISTS public.workspaces CASCADE;
DROP INDEX IF EXISTS public.idx_flipbooks_workspace;
ALTER TABLE public.flipbooks DROP COLUMN IF EXISTS workspace_id;

ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ebook_share_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.flipbooks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.share_links FORCE ROW LEVEL SECURITY;
ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_grants FORCE ROW LEVEL SECURITY;
ALTER TABLE public.hotspots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotspots FORCE ROW LEVEL SECURITY;

REVOKE SELECT (passcode_hash) ON public.flipbooks FROM anon, authenticated;
REVOKE SELECT (passcode_hash) ON public.share_links FROM anon, authenticated;
REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.organizations FROM anon;
REVOKE ALL ON public.organization_members FROM anon;
REVOKE ALL ON public.ebook_share_events FROM anon;
REVOKE ALL ON public.share_links FROM anon;
REVOKE ALL ON public.access_grants FROM anon;

REVOKE ALL ON FUNCTION public.enforce_and_record_ebook_generation(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_ebook_generation(text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.protect_profile_billing_columns() FROM PUBLIC, anon, authenticated;

DROP VIEW IF EXISTS public.public_flipbooks CASCADE;
CREATE OR REPLACE VIEW public.public_flipbooks
WITH (security_invoker = true) AS
SELECT
  f.id,
  f.user_id,
  f.org_id,
  f.slug,
  f.title,
  f.description,
  f.thumbnail_url,
  f.pages,
  f.settings,
  f.visibility,
  (f.passcode_hash IS NOT NULL) AS is_password_protected,
  f.disable_download,
  f.disable_print,
  f.size_bytes,
  f.views,
  f.created_at,
  f.updated_at
FROM public.flipbooks f
JOIN public.profiles p ON p.id = f.user_id
WHERE f.visibility = 'public'
  AND f.passcode_hash IS NULL
  AND p.is_suspended = false
  AND (f.org_id IS NOT NULL OR p.plan_tier <> 'free');

GRANT SELECT ON public.public_flipbooks TO authenticated;

CREATE POLICY "hotspots_select_visible"
  ON public.hotspots FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = hotspots.flipbook_id
        AND (
          (f.org_id IS NULL AND f.user_id = (auth.jwt()->>'sub'))
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.status = 'active'
            )
          )
        )
    )
  );

CREATE POLICY "hotspots_write_access"
  ON public.hotspots FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = hotspots.flipbook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier IN ('standard', 'enterprise')
                AND p.role IN ('editor', 'admin')
            )
          )
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = hotspots.flipbook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier IN ('standard', 'enterprise')
                AND p.role IN ('editor', 'admin')
            )
          )
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  );

CREATE POLICY "share_links_manage_access"
  ON public.share_links FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = share_links.flipbook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier IN ('standard', 'enterprise')
                AND p.role IN ('editor', 'admin')
            )
          )
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = share_links.flipbook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier IN ('standard', 'enterprise')
                AND p.role IN ('editor', 'admin')
            )
          )
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  );

CREATE POLICY "access_grants_select_access"
  ON public.access_grants FOR SELECT
  TO authenticated
  USING (
    grantee_user_id = (auth.jwt()->>'sub')
    OR EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = access_grants.flipbook_id
        AND (
          (f.org_id IS NULL AND f.user_id = (auth.jwt()->>'sub'))
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  );

CREATE POLICY "access_grants_manage_access"
  ON public.access_grants FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = access_grants.flipbook_id
        AND (
          (f.org_id IS NULL AND f.user_id = (auth.jwt()->>'sub'))
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = access_grants.flipbook_id
        AND (
          (f.org_id IS NULL AND f.user_id = (auth.jwt()->>'sub'))
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  );

DO $$
BEGIN
  IF to_regclass('public.conversion_jobs') IS NOT NULL THEN
    EXECUTE $pol$
      CREATE POLICY "conversion_jobs_select_access"
        ON public.conversion_jobs FOR SELECT
        TO authenticated
        USING (
          user_id = (auth.jwt()->>'sub')
          OR (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = conversion_jobs.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.status = 'active'
            )
          )
        )
    $pol$;
  END IF;

  IF to_regclass('public.custom_domains') IS NOT NULL THEN
    EXECUTE $pol$
      CREATE POLICY "custom_domains_owner_or_org_admin"
        ON public.custom_domains FOR ALL
        TO authenticated
        USING (
          (
            org_id IS NULL
            AND EXISTS (
              SELECT 1 FROM public.flipbooks f
              WHERE f.id = custom_domains.flipbook_id
                AND f.user_id = (auth.jwt()->>'sub')
            )
          )
          OR (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = custom_domains.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role = 'admin'
                AND m.status = 'active'
            )
          )
        )
        WITH CHECK (
          (
            org_id IS NULL
            AND EXISTS (
              SELECT 1 FROM public.flipbooks f
              WHERE f.id = custom_domains.flipbook_id
                AND f.user_id = (auth.jwt()->>'sub')
            )
          )
          OR (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = custom_domains.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role = 'admin'
                AND m.status = 'active'
            )
          )
        )
    $pol$;
  END IF;

  IF to_regclass('public.book_chunks') IS NOT NULL THEN
    EXECUTE $pol$
      CREATE POLICY "book_chunks_select_access"
        ON public.book_chunks FOR SELECT
        TO authenticated
        USING (
          (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = book_chunks.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.status = 'active'
            )
          )
          OR EXISTS (
            SELECT 1 FROM public.flipbooks f
            WHERE f.id = book_chunks.flipbook_id
              AND f.user_id = (auth.jwt()->>'sub')
          )
        )
    $pol$;
  END IF;

  IF to_regclass('public.analytics_daily_rollups') IS NOT NULL THEN
    EXECUTE $pol$
      CREATE POLICY "analytics_rollups_select_access"
        ON public.analytics_daily_rollups FOR SELECT
        TO authenticated
        USING (
          (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = analytics_daily_rollups.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
          OR EXISTS (
            SELECT 1 FROM public.flipbooks f
            WHERE f.id = analytics_daily_rollups.flipbook_id
              AND f.user_id = (auth.jwt()->>'sub')
          )
        )
    $pol$;
  END IF;

  IF to_regclass('public.api_keys') IS NOT NULL THEN
    EXECUTE $pol$
      CREATE POLICY "api_keys_admin_access"
        ON public.api_keys FOR ALL
        TO authenticated
        USING (
          (
            org_id IS NULL
            AND user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier = 'enterprise'
                AND p.role = 'admin'
            )
          )
          OR (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = api_keys.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role = 'admin'
                AND m.status = 'active'
            )
          )
        )
        WITH CHECK (
          (
            org_id IS NULL
            AND user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier = 'enterprise'
                AND p.role = 'admin'
            )
          )
          OR (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = api_keys.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role = 'admin'
                AND m.status = 'active'
            )
          )
        )
    $pol$;
  END IF;

  IF to_regclass('public.webhook_endpoints') IS NOT NULL THEN
    EXECUTE $pol$
      CREATE POLICY "webhook_endpoints_admin_access"
        ON public.webhook_endpoints FOR ALL
        TO authenticated
        USING (
          (
            org_id IS NULL
            AND user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier = 'enterprise'
                AND p.role = 'admin'
            )
          )
          OR (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = webhook_endpoints.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role = 'admin'
                AND m.status = 'active'
            )
          )
        )
        WITH CHECK (
          (
            org_id IS NULL
            AND user_id = (auth.jwt()->>'sub')
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = (auth.jwt()->>'sub')
                AND p.is_suspended = false
                AND p.plan_tier = 'enterprise'
                AND p.role = 'admin'
            )
          )
          OR (
            org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = webhook_endpoints.org_id
                AND m.user_id = (auth.jwt()->>'sub')
                AND m.role = 'admin'
                AND m.status = 'active'
            )
          )
        )
    $pol$;
  END IF;

  IF to_regclass('public.webhook_deliveries') IS NOT NULL THEN
    EXECUTE $pol$
      CREATE POLICY "webhook_deliveries_admin_select"
        ON public.webhook_deliveries FOR SELECT
        TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.webhook_endpoints w
            WHERE w.id = webhook_deliveries.endpoint_id
              AND (
                (w.org_id IS NULL AND w.user_id = (auth.jwt()->>'sub'))
                OR (
                  w.org_id IS NOT NULL
                  AND EXISTS (
                    SELECT 1 FROM public.organization_members m
                    WHERE m.org_id = w.org_id
                      AND m.user_id = (auth.jwt()->>'sub')
                      AND m.role = 'admin'
                      AND m.status = 'active'
                  )
                )
              )
          )
        )
    $pol$;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_organizations_admin_user ON public.organizations(admin_user_id);
CREATE INDEX IF NOT EXISTS idx_flipbooks_org_id ON public.flipbooks(org_id);
CREATE INDEX IF NOT EXISTS idx_share_links_flipbook_id ON public.share_links(flipbook_id);
CREATE INDEX IF NOT EXISTS idx_access_grants_flipbook_id ON public.access_grants(flipbook_id);

COMMIT;
