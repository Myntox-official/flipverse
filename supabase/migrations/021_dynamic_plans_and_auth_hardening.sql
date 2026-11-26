BEGIN;

CREATE TABLE IF NOT EXISTS public.plans (
  slug text PRIMARY KEY CHECK (slug IN ('free', 'standard', 'enterprise')),
  name text NOT NULL,
  tagline text NOT NULL,
  badge_text text,
  is_popular boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'INR',
  monthly_price_paise integer NOT NULL DEFAULT 0,
  annual_price_paise integer NOT NULL DEFAULT 0,
  annual_discount_pct integer NOT NULL DEFAULT 0,
  razorpay_monthly_plan_id text,
  razorpay_annual_plan_id text,
  default_paid_role text NOT NULL CHECK (default_paid_role IN ('viewer', 'editor', 'admin')),
  allowed_roles text[] NOT NULL,
  max_ebooks_lifetime integer,
  can_share_links boolean NOT NULL DEFAULT false,
  daily_share_limit integer,
  storage_limit_mb integer NOT NULL,
  can_create_orgs boolean NOT NULL DEFAULT false,
  remove_watermark boolean NOT NULL DEFAULT false,
  custom_branding boolean NOT NULL DEFAULT false,
  password_protect boolean NOT NULL DEFAULT false,
  reader_telemetry boolean NOT NULL DEFAULT false,
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.plans (
  slug,
  name,
  tagline,
  badge_text,
  is_popular,
  is_active,
  sort_order,
  currency,
  monthly_price_paise,
  annual_price_paise,
  annual_discount_pct,
  default_paid_role,
  allowed_roles,
  max_ebooks_lifetime,
  can_share_links,
  daily_share_limit,
  storage_limit_mb,
  can_create_orgs,
  remove_watermark,
  custom_branding,
  password_protect,
  reader_telemetry,
  features
)
VALUES
(
  'free',
  'Free',
  'Try 3D interactive ebook generation with up to 3 lifetime ebooks.',
  NULL,
  false,
  true,
  1,
  'INR',
  0,
  0,
  0,
  'viewer',
  ARRAY['viewer'],
  3,
  false,
  0,
  1024,
  false,
  false,
  false,
  false,
  false,
  '[
    {"key":"ebooks","label":"3 Lifetime Ebooks","included":true},
    {"key":"sharing","label":"No Link or QR Sharing","included":false},
    {"key":"role","label":"Viewer Role (Generate & View Only)","included":true},
    {"key":"storage","label":"1 GB Cloud Storage","included":true},
    {"key":"watermark","label":"Includes Flipverse Badge","included":true}
  ]'::jsonb
),
(
  'standard',
  'Standard',
  'Unlimited ebooks, Viewer or Editor workflows, and 200 share actions per day.',
  'MOST POPULAR',
  true,
  true,
  2,
  'INR',
  99900,
  959000,
  20,
  'editor',
  ARRAY['viewer', 'editor'],
  NULL,
  true,
  200,
  10240,
  false,
  true,
  true,
  true,
  true,
  '[
    {"key":"ebooks","label":"Unlimited Ebooks","included":true},
    {"key":"sharing","label":"200 Share Actions / UTC Day","included":true},
    {"key":"role","label":"Viewer & Editor Roles (Full Editor Studio)","included":true},
    {"key":"storage","label":"10 GB Cloud Storage","included":true},
    {"key":"watermark","label":"Remove Flipverse Watermark","included":true},
    {"key":"branding","label":"Custom Brand Logo & URL","included":true},
    {"key":"passcode","label":"Passcode Privacy Protection","included":true},
    {"key":"telemetry","label":"Full Reader Telemetry & Analytics","included":true}
  ]'::jsonb
),
(
  'enterprise',
  'Enterprise',
  'Unlimited ebooks and shares with single-admin organization governance.',
  NULL,
  false,
  true,
  3,
  'INR',
  399900,
  3839000,
  20,
  'admin',
  ARRAY['viewer', 'editor', 'admin'],
  NULL,
  true,
  NULL,
  102400,
  true,
  true,
  true,
  true,
  true,
  '[
    {"key":"ebooks","label":"Unlimited Ebooks","included":true},
    {"key":"sharing","label":"Unlimited Share Actions","included":true},
    {"key":"storage","label":"100 GB Cloud Storage","included":true},
    {"key":"watermark","label":"Remove Flipverse Watermark","included":true},
    {"key":"branding","label":"Custom Brand Logo & URL","included":true},
    {"key":"passcode","label":"Passcode Privacy Protection","included":true},
    {"key":"telemetry","label":"Full Reader Telemetry & Analytics","included":true},
    {"key":"orgs","label":"Single-Admin Organization Management (Editor & Viewer Control)","included":true}
  ]'::jsonb
)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  badge_text = EXCLUDED.badge_text,
  is_popular = EXCLUDED.is_popular,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order,
  currency = EXCLUDED.currency,
  monthly_price_paise = EXCLUDED.monthly_price_paise,
  annual_price_paise = EXCLUDED.annual_price_paise,
  annual_discount_pct = EXCLUDED.annual_discount_pct,
  default_paid_role = EXCLUDED.default_paid_role,
  allowed_roles = EXCLUDED.allowed_roles,
  max_ebooks_lifetime = EXCLUDED.max_ebooks_lifetime,
  can_share_links = EXCLUDED.can_share_links,
  daily_share_limit = EXCLUDED.daily_share_limit,
  storage_limit_mb = EXCLUDED.storage_limit_mb,
  can_create_orgs = EXCLUDED.can_create_orgs,
  remove_watermark = EXCLUDED.remove_watermark,
  custom_branding = EXCLUDED.custom_branding,
  password_protect = EXCLUDED.password_protect,
  reader_telemetry = EXCLUDED.reader_telemetry,
  features = EXCLUDED.features,
  updated_at = now();

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_plan_tier_fkey'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_plan_tier_fkey FOREIGN KEY (plan_tier) REFERENCES public.plans(slug);
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.auth_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  ip_address text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_user_created ON public.auth_audit_logs(user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.upsert_clerk_user(
  p_clerk_id text,
  p_email text,
  p_full_name text DEFAULT '',
  p_avatar_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF p_clerk_id IS NULL OR length(trim(p_clerk_id)) = 0 THEN
    RAISE EXCEPTION 'Clerk user ID is required.';
  END IF;

  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    avatar_url,
    role,
    plan_tier,
    is_suspended,
    ebooks_generated_count,
    storage_used_bytes,
    billing_cycle,
    billing_status,
    last_login_at,
    created_at,
    updated_at
  )
  VALUES (
    p_clerk_id,
    COALESCE(NULLIF(trim(p_email), ''), p_clerk_id || '@users.flipverse.local'),
    COALESCE(NULLIF(trim(p_full_name), ''), 'Flipverse Member'),
    NULLIF(trim(COALESCE(p_avatar_url, '')), ''),
    'viewer',
    'free',
    false,
    0,
    0,
    'annual',
    'free',
    now(),
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(NULLIF(trim(EXCLUDED.email), ''), public.profiles.email),
    full_name = COALESCE(NULLIF(trim(EXCLUDED.full_name), ''), public.profiles.full_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
    last_login_at = now(),
    updated_at = now()
  RETURNING * INTO v_profile;

  RETURN jsonb_build_object(
    'id', v_profile.id,
    'email', v_profile.email,
    'fullName', v_profile.full_name,
    'role', v_profile.role,
    'plan', v_profile.plan_tier,
    'isSuspended', v_profile.is_suspended,
    'ebooksGeneratedCount', v_profile.ebooks_generated_count,
    'billingStatus', v_profile.billing_status
  );
END;
$$;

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
  v_plan public.plans%ROWTYPE;
  v_org public.organizations%ROWTYPE;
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
      RETURN jsonb_build_object('allowed', false, 'code', 'ORG_BILLING_FROZEN', 'reason', 'Organization subscription is frozen. Upgrade to Enterprise to restore write access.');
    END IF;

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

  IF v_plan.max_ebooks_lifetime IS NOT NULL THEN
    IF v_user.ebooks_generated_count >= v_plan.max_ebooks_lifetime THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'code', 'FREE_GENERATION_LIMIT_REACHED',
        'limit', v_plan.max_ebooks_lifetime,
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
      'limit', v_plan.max_ebooks_lifetime,
      'used', v_next_count,
      'remaining', GREATEST(0, v_plan.max_ebooks_lifetime - v_next_count)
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

    INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, share_date_utc)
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
      AND share_date_utc = v_today;

    IF v_daily_used >= v_plan.daily_share_limit THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'code', 'DAILY_SHARE_LIMIT_REACHED',
        'limit', v_plan.daily_share_limit,
        'used', v_daily_used,
        'remaining', 0
      );
    END IF;

    INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, share_date_utc)
    VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

    RETURN jsonb_build_object(
      'allowed', true,
      'limit', v_plan.daily_share_limit,
      'used', v_daily_used + 1,
      'remaining', GREATEST(0, v_plan.daily_share_limit - (v_daily_used + 1))
    );
  END IF;

  INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, share_date_utc)
  VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

  RETURN jsonb_build_object('allowed', true, 'limit', NULL, 'used', NULL, 'remaining', NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_razorpay_subscription_entitlement(
  p_event_id text,
  p_event_type text,
  p_user_id text,
  p_razorpay_customer_id text,
  p_razorpay_subscription_id text,
  p_razorpay_plan_id text,
  p_plan text,
  p_billing_interval text,
  p_status text,
  p_short_url text DEFAULT NULL,
  p_cancel_at_cycle_end boolean DEFAULT false,
  p_current_start timestamptz DEFAULT NULL,
  p_current_end timestamptz DEFAULT NULL,
  p_ended_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inserted_event_id text;
  v_user public.profiles%ROWTYPE;
  v_best_sub public.subscriptions%ROWTYPE;
  v_plan_cfg public.plans%ROWTYPE;
  v_next_plan text := 'free';
  v_next_role text := 'viewer';
  v_next_cycle text;
  v_next_billing_status text;
BEGIN
  IF p_event_id IS NOT NULL AND length(trim(p_event_id)) > 0 THEN
    INSERT INTO public.razorpay_webhook_events (event_id, event_type)
    VALUES (p_event_id, COALESCE(p_event_type, 'unknown'))
    ON CONFLICT (event_id) DO NOTHING
    RETURNING event_id INTO v_inserted_event_id;

    IF v_inserted_event_id IS NULL THEN
      RETURN jsonb_build_object('duplicate', true, 'eventId', p_event_id);
    END IF;
  END IF;

  SELECT * INTO v_user
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found for user_id: %', p_user_id;
  END IF;

  INSERT INTO public.subscriptions (
    razorpay_subscription_id,
    razorpay_customer_id,
    user_id,
    razorpay_plan_id,
    plan,
    billing_interval,
    status,
    short_url,
    cancel_at_cycle_end,
    current_start,
    current_end,
    ended_at,
    updated_at
  )
  VALUES (
    p_razorpay_subscription_id,
    NULLIF(p_razorpay_customer_id, ''),
    p_user_id,
    p_razorpay_plan_id,
    p_plan,
    p_billing_interval,
    p_status,
    NULLIF(p_short_url, ''),
    COALESCE(p_cancel_at_cycle_end, false),
    p_current_start,
    p_current_end,
    p_ended_at,
    now()
  )
  ON CONFLICT (razorpay_subscription_id) DO UPDATE SET
    razorpay_customer_id = COALESCE(NULLIF(EXCLUDED.razorpay_customer_id, ''), public.subscriptions.razorpay_customer_id),
    razorpay_plan_id = EXCLUDED.razorpay_plan_id,
    plan = EXCLUDED.plan,
    billing_interval = EXCLUDED.billing_interval,
    status = EXCLUDED.status,
    short_url = COALESCE(EXCLUDED.short_url, public.subscriptions.short_url),
    cancel_at_cycle_end = EXCLUDED.cancel_at_cycle_end,
    current_start = COALESCE(EXCLUDED.current_start, public.subscriptions.current_start),
    current_end = COALESCE(EXCLUDED.current_end, public.subscriptions.current_end),
    ended_at = COALESCE(EXCLUDED.ended_at, public.subscriptions.ended_at),
    updated_at = now();

  SELECT * INTO v_best_sub
  FROM public.subscriptions
  WHERE user_id = p_user_id
    AND status IN ('authenticated', 'active', 'pending')
  ORDER BY
    CASE plan WHEN 'enterprise' THEN 3 WHEN 'standard' THEN 2 ELSE 1 END DESC,
    updated_at DESC
  LIMIT 1;

  IF FOUND THEN
    v_next_plan := v_best_sub.plan;
    v_next_billing_status := v_best_sub.status;
    v_next_cycle := CASE WHEN v_best_sub.billing_interval = 'month' THEN 'monthly' ELSE 'annual' END;
    SELECT * INTO v_plan_cfg FROM public.plans WHERE slug = v_next_plan;
    v_next_role := COALESCE(v_plan_cfg.default_paid_role, 'viewer');

    IF COALESCE(v_plan_cfg.can_create_orgs, false) THEN
      UPDATE public.organizations
      SET billing_status = 'active', updated_at = now()
      WHERE admin_user_id = p_user_id;
    ELSE
      UPDATE public.organizations
      SET billing_status = 'frozen', updated_at = now()
      WHERE admin_user_id = p_user_id;
    END IF;
  ELSE
    SELECT * INTO v_plan_cfg FROM public.plans WHERE slug = 'free';
    v_next_plan := 'free';
    v_next_role := COALESCE(v_plan_cfg.default_paid_role, 'viewer');
    v_next_cycle := v_user.billing_cycle;
    v_next_billing_status := CASE
      WHEN p_status IN ('halted', 'cancelled', 'completed', 'expired', 'paused') THEN p_status
      ELSE 'free'
    END;
    UPDATE public.organizations
    SET billing_status = 'frozen', updated_at = now()
    WHERE admin_user_id = p_user_id;
  END IF;

  UPDATE public.profiles
  SET
    plan_tier = v_next_plan,
    role = v_next_role,
    billing_cycle = COALESCE(v_next_cycle, v_user.billing_cycle),
    razorpay_customer_id = COALESCE(NULLIF(p_razorpay_customer_id, ''), v_user.razorpay_customer_id),
    billing_status = v_next_billing_status,
    updated_at = now()
  WHERE id = p_user_id;

  RETURN jsonb_build_object(
    'duplicate', false,
    'userId', p_user_id,
    'plan', v_next_plan,
    'role', v_next_role,
    'billingStatus', v_next_billing_status
  );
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
    AND share_date_utc = v_today;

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

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plans_select_active ON public.plans;
CREATE POLICY plans_select_active
  ON public.plans
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

REVOKE ALL ON FUNCTION public.upsert_clerk_user(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_clerk_user(text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.get_user_access_summary(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_access_summary(text) TO service_role;

REVOKE ALL ON FUNCTION public.enforce_and_record_ebook_generation(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_ebook_generation(text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.sync_razorpay_subscription_entitlement(
  text, text, text, text, text, text, text, text, text, text, boolean, timestamptz, timestamptz, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_razorpay_subscription_entitlement(
  text, text, text, text, text, text, text, text, text, text, boolean, timestamptz, timestamptz, timestamptz
) TO service_role;

COMMIT;
