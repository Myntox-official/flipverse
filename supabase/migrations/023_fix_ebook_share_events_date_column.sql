BEGIN;

ALTER TABLE public.ebook_share_events
  ADD COLUMN IF NOT EXISTS shared_date date NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')::DATE;

CREATE INDEX IF NOT EXISTS idx_ebook_share_events_user_date
  ON public.ebook_share_events (user_id, shared_date);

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
  v_plan public.plans%ROWTYPE;
  v_org public.organizations%ROWTYPE;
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

  SELECT * INTO v_plan
  FROM public.plans
  WHERE slug = v_user.plan_tier;

  IF p_org_id IS NOT NULL THEN
    SELECT * INTO v_org
    FROM public.organizations
    WHERE id = p_org_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'ORG_NOT_FOUND', 'reason', 'Organization does not exist.');
    END IF;

    IF v_org.billing_status = 'frozen' THEN
      RETURN jsonb_build_object('allowed', false, 'code', 'ORG_BILLING_FROZEN', 'reason', 'Organization subscription is frozen. Upgrade to Enterprise to restore sharing.');
    END IF;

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

  IF NOT v_plan.can_share_links THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'SHARING_DISABLED_ON_PLAN',
      'reason', 'Link and QR sharing are unavailable on your current plan.'
    );
  END IF;

  IF v_user.plan_tier = 'enterprise' AND v_user.role = 'viewer' THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'FORBIDDEN_ROLE',
      'reason', 'Enterprise viewers cannot create or share publications.'
    );
  END IF;

  IF v_plan.daily_share_limit IS NOT NULL THEN
    SELECT count(*)::integer INTO v_daily_used
    FROM public.ebook_share_events
    WHERE user_id = p_user_id
      AND org_id IS NULL
      AND shared_date = v_today;

    IF v_daily_used >= v_plan.daily_share_limit THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'code', 'DAILY_SHARE_LIMIT_REACHED',
        'limit', v_plan.daily_share_limit,
        'used', v_daily_used,
        'remaining', 0
      );
    END IF;

    INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, shared_date)
    VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

    RETURN jsonb_build_object(
      'allowed', true,
      'limit', v_plan.daily_share_limit,
      'used', v_daily_used + 1,
      'remaining', GREATEST(0, v_plan.daily_share_limit - (v_daily_used + 1))
    );
  END IF;

  INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, shared_date)
  VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

  RETURN jsonb_build_object('allowed', true, 'limit', NULL, 'used', NULL, 'remaining', NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_access_summary(p_user_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user public.profiles%ROWTYPE;
  v_plan public.plans%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_today date := (NOW() AT TIME ZONE 'UTC')::DATE;
  v_shares_today integer := 0;
  v_orgs jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_user FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_plan FROM public.plans WHERE slug = v_user.plan_tier;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id
    AND status IN ('authenticated', 'active', 'pending')
  ORDER BY updated_at DESC
  LIMIT 1;

  SELECT count(*)::integer INTO v_shares_today
  FROM public.ebook_share_events
  WHERE user_id = p_user_id
    AND org_id IS NULL
    AND shared_date = v_today;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'slug', o.slug,
        'role', m.role,
        'status', m.status,
        'billingStatus', o.billing_status,
        'adminUserId', o.admin_user_id
      )
    ),
    '[]'::jsonb
  ) INTO v_orgs
  FROM public.organization_members m
  JOIN public.organizations o ON o.id = m.org_id
  WHERE m.user_id = p_user_id
    AND m.status = 'active';

  RETURN jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_user.id,
      'email', v_user.email,
      'name', v_user.full_name,
      'plan', v_user.plan_tier,
      'role', v_user.role,
      'isSuspended', v_user.is_suspended,
      'ebooksGeneratedCount', v_user.ebooks_generated_count,
      'storageUsedBytes', v_user.storage_used_bytes,
      'billingStatus', v_user.billing_status
    ),
    'plan', to_jsonb(v_plan),
    'subscription', CASE WHEN v_sub.id IS NOT NULL THEN to_jsonb(v_sub) ELSE NULL END,
    'dailySharesUsedUtc', v_shares_today,
    'organizations', v_orgs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.get_user_access_summary(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_access_summary(text) TO service_role;

COMMIT;
