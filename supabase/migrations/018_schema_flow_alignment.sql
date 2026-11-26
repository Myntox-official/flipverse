BEGIN;

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(NULLIF(auth.jwt() ->> 'sub', ''), '');
$$;

REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated, service_role;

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

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created ON public.audit_logs(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created ON public.audit_logs(actor_id, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_select_actor_or_org_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_actor_or_org_admin"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (
    actor_id = public.current_app_user_id()
    OR (
      org_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.org_id = audit_logs.org_id
          AND m.user_id = public.current_app_user_id()
          AND m.role = 'admin'
          AND m.status = 'active'
      )
    )
  );

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS is_superadmin,
  DROP COLUMN IF EXISTS legacy_role;

ALTER TABLE public.flipbooks
  DROP COLUMN IF EXISTS is_public,
  DROP COLUMN IF EXISTS share_url;

ALTER TABLE public.flipbooks DROP CONSTRAINT IF EXISTS flipbooks_visibility_check;
UPDATE public.flipbooks
SET visibility = CASE
  WHEN visibility IN ('private', 'unlisted', 'public', 'restricted') THEN visibility
  ELSE 'private'
END;
ALTER TABLE public.flipbooks
  ADD CONSTRAINT flipbooks_visibility_check CHECK (visibility IN ('private', 'unlisted', 'public', 'restricted'));

ALTER TABLE public.ebook_share_events
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

UPDATE public.profiles
SET plan_tier = CASE
  WHEN plan_tier IN ('free', 'standard', 'enterprise') THEN plan_tier
  ELSE 'free'
END,
role = CASE
  WHEN plan_tier = 'free' THEN 'viewer'
  WHEN plan_tier = 'standard' AND role = 'admin' THEN 'editor'
  WHEN role IN ('viewer', 'editor', 'admin') THEN role
  ELSE 'viewer'
END,
is_suspended = COALESCE(is_suspended, false),
ebooks_generated_count = GREATEST(0, COALESCE(ebooks_generated_count, 0));

UPDATE public.organizations o
SET admin_user_id = m.user_id
FROM public.organization_members m
WHERE m.org_id = o.id
  AND m.role = 'admin'
  AND o.admin_user_id IS NULL;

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

DROP TRIGGER IF EXISTS trg_flipbooks_updated_at ON public.flipbooks;
CREATE TRIGGER trg_flipbooks_updated_at
  BEFORE UPDATE ON public.flipbooks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_org_members_updated_at ON public.organization_members;
CREATE TRIGGER trg_org_members_updated_at
  BEFORE UPDATE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.create_enterprise_organization(
  p_admin_user_id text,
  p_name text,
  p_slug text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user public.profiles%ROWTYPE;
  v_clean_name text := trim(COALESCE(p_name, ''));
  v_base_slug text;
  v_final_slug text;
  v_org public.organizations%ROWTYPE;
  v_member public.organization_members%ROWTYPE;
BEGIN
  IF char_length(v_clean_name) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'reason', 'Organization name must be at least 2 characters.');
  END IF;

  SELECT * INTO v_user
  FROM public.profiles
  WHERE id = p_admin_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND', 'reason', 'User record does not exist.');
  END IF;

  IF v_user.is_suspended THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_SUSPENDED', 'reason', 'Account is suspended.');
  END IF;

  IF v_user.plan_tier <> 'enterprise' OR v_user.role <> 'admin' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ENTERPRISE_ADMIN_REQUIRED', 'reason', 'Enterprise admin plan and role required to create organizations.');
  END IF;

  v_base_slug := trim(BOTH '-' FROM regexp_replace(lower(COALESCE(NULLIF(trim(p_slug), ''), v_clean_name)), '[^a-z0-9]+', '-', 'g'));
  IF v_base_slug = '' THEN
    v_base_slug := 'org-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  END IF;

  IF EXISTS (SELECT 1 FROM public.organizations WHERE slug = v_base_slug) THEN
    v_final_slug := v_base_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
  ELSE
    v_final_slug := v_base_slug;
  END IF;

  INSERT INTO public.organizations (name, slug, admin_user_id, plan_tier, seat_limit, storage_limit_bytes)
  VALUES (v_clean_name, v_final_slug, p_admin_user_id, 'enterprise', 100, 107374182400)
  RETURNING * INTO v_org;

  INSERT INTO public.organization_members (org_id, user_id, role, status)
  VALUES (v_org.id, p_admin_user_id, 'admin', 'active')
  RETURNING * INTO v_member;

  RETURN jsonb_build_object(
    'ok', true,
    'organization', jsonb_build_object(
      'id', v_org.id,
      'name', v_org.name,
      'slug', v_org.slug,
      'adminUserId', v_org.admin_user_id,
      'planTier', v_org.plan_tier,
      'seatLimit', v_org.seat_limit,
      'storageLimitBytes', v_org.storage_limit_bytes,
      'createdAt', v_org.created_at,
      'updatedAt', v_org.updated_at
    ),
    'membership', jsonb_build_object(
      'id', v_member.id,
      'orgId', v_member.org_id,
      'userId', v_member.user_id,
      'role', v_member.role,
      'status', v_member.status,
      'createdAt', v_member.created_at,
      'updatedAt', v_member.updated_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rollback_ebook_generation_quota(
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
  v_next_count integer;
BEGIN
  SELECT * INTO v_user
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND');
  END IF;

  v_next_count := GREATEST(0, COALESCE(v_user.ebooks_generated_count, 0) - 1);
  UPDATE public.profiles
  SET ebooks_generated_count = v_next_count, updated_at = now()
  WHERE id = p_user_id;

  RETURN jsonb_build_object('ok', true, 'used', v_next_count, 'orgId', p_org_id);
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
  v_book public.flipbooks%ROWTYPE;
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

  SELECT * INTO v_book
  FROM public.flipbooks
  WHERE id = p_ebook_id;

  IF FOUND THEN
    IF p_org_id IS NOT NULL AND v_book.org_id IS DISTINCT FROM p_org_id THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'FORBIDDEN', 'reason', 'Ebook does not belong to target organization.');
    END IF;
    IF p_org_id IS NULL AND v_book.user_id IS DISTINCT FROM p_user_id THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'FORBIDDEN', 'reason', 'Ebook ownership mismatch.');
    END IF;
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
      'reason', 'Link and QR sharing are unavailable on the Free plan.',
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
      'reason', 'Daily share limit of 200 reached.',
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

CREATE OR REPLACE FUNCTION public.get_user_access_summary(p_user_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user public.profiles%ROWTYPE;
  v_daily_shares integer := 0;
  v_orgs jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_user
  FROM public.profiles
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_daily_shares
  FROM public.ebook_share_events
  WHERE user_id = p_user_id
    AND shared_date = (NOW() AT TIME ZONE 'UTC')::DATE
    AND org_id IS NULL;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'slug', o.slug,
        'adminUserId', o.admin_user_id,
        'planTier', o.plan_tier,
        'seatLimit', o.seat_limit,
        'storageLimitBytes', o.storage_limit_bytes,
        'role', m.role,
        'status', m.status,
        'createdAt', o.created_at,
        'updatedAt', o.updated_at
      )
      ORDER BY o.created_at ASC
    ),
    '[]'::jsonb
  ) INTO v_orgs
  FROM public.organization_members m
  JOIN public.organizations o ON o.id = m.org_id
  WHERE m.user_id = p_user_id;

  RETURN jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_user.id,
      'email', v_user.email,
      'name', v_user.full_name,
      'role', v_user.role,
      'plan', v_user.plan_tier,
      'isSuspended', v_user.is_suspended,
      'ebooksGeneratedCount', v_user.ebooks_generated_count,
      'storageUsedBytes', v_user.storage_used_bytes,
      'billingCycle', v_user.billing_cycle
    ),
    'dailySharesUsedUtc', v_daily_shares,
    'organizations', v_orgs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_enterprise_organization(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_enterprise_organization(text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.rollback_ebook_generation_quota(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rollback_ebook_generation_quota(text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.get_user_access_summary(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_access_summary(text) TO service_role;

REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM anon;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = public.current_app_user_id());

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = public.current_app_user_id())
  WITH CHECK (id = public.current_app_user_id());

DROP POLICY IF EXISTS "storage_flipbooks_owner_read" ON storage.objects;
CREATE POLICY "storage_flipbooks_owner_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'flipbooks'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = public.current_app_user_id()
        AND p.is_suspended = false
    )
    AND (
      (storage.foldername(name))[1] = public.current_app_user_id()
      OR (
        (storage.foldername(name))[1] = 'org'
        AND EXISTS (
          SELECT 1 FROM public.organization_members m
          WHERE m.org_id::text = (storage.foldername(name))[2]
            AND m.user_id = public.current_app_user_id()
            AND m.status = 'active'
        )
      )
    )
  );

DROP POLICY IF EXISTS "storage_flipbooks_owner_delete" ON storage.objects;
CREATE POLICY "storage_flipbooks_owner_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'flipbooks'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = public.current_app_user_id()
        AND p.is_suspended = false
    )
    AND (
      (
        (storage.foldername(name))[1] = public.current_app_user_id()
        AND EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = public.current_app_user_id()
            AND p.plan_tier IN ('standard', 'enterprise')
            AND p.role IN ('editor', 'admin')
        )
      )
      OR (
        (storage.foldername(name))[1] = 'org'
        AND EXISTS (
          SELECT 1 FROM public.organization_members m
          WHERE m.org_id::text = (storage.foldername(name))[2]
            AND m.user_id = public.current_app_user_id()
            AND m.role IN ('admin', 'editor')
            AND m.status = 'active'
        )
      )
    )
  );

CREATE INDEX IF NOT EXISTS idx_organization_members_user_id ON public.organization_members(user_id);
CREATE INDEX IF NOT EXISTS idx_ebook_share_events_revoked ON public.ebook_share_events(share_token) WHERE revoked_at IS NULL;

COMMIT;
