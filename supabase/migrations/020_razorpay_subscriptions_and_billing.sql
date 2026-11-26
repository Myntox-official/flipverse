BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS razorpay_customer_id text,
  ADD COLUMN IF NOT EXISTS billing_status text NOT NULL DEFAULT 'free';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_razorpay_customer_id_key'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_razorpay_customer_id_key UNIQUE (razorpay_customer_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_billing_status_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_billing_status_check CHECK (
        billing_status IN ('free', 'created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed', 'expired', 'paused')
      );
  END IF;
END
$$;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS billing_status text NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organizations_billing_status_check'
  ) THEN
    ALTER TABLE public.organizations
      ADD CONSTRAINT organizations_billing_status_check CHECK (billing_status IN ('active', 'frozen'));
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  razorpay_subscription_id text UNIQUE NOT NULL,
  razorpay_customer_id text,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  razorpay_plan_id text NOT NULL,
  plan text NOT NULL CHECK (plan IN ('free', 'standard', 'enterprise')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('month', 'year')),
  status text NOT NULL CHECK (
    status IN ('created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed', 'expired', 'paused')
  ),
  short_url text,
  cancel_at_cycle_end boolean NOT NULL DEFAULT false,
  current_start timestamptz,
  current_end timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_razorpay_sub_id ON public.subscriptions(razorpay_subscription_id);

CREATE TABLE IF NOT EXISTS public.razorpay_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  razorpay_payment_id text UNIQUE NOT NULL,
  razorpay_invoice_id text,
  razorpay_subscription_id text,
  user_id text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount_paise integer NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  method text,
  status text NOT NULL,
  invoice_url text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_billing_payments_user_created ON public.billing_payments(user_id, created_at DESC);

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
    IF v_next_plan = 'enterprise' THEN
      v_next_role := 'admin';
      UPDATE public.organizations
      SET billing_status = 'active', updated_at = now()
      WHERE admin_user_id = p_user_id;
    ELSIF v_next_plan = 'standard' THEN
      v_next_role := 'editor';
      UPDATE public.organizations
      SET billing_status = 'frozen', updated_at = now()
      WHERE admin_user_id = p_user_id;
    ELSE
      v_next_role := 'viewer';
      UPDATE public.organizations
      SET billing_status = 'frozen', updated_at = now()
      WHERE admin_user_id = p_user_id;
    END IF;
  ELSE
    v_next_plan := 'free';
    v_next_role := 'viewer';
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

  IF v_user.plan_tier = 'free' THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'SHARING_DISABLED_ON_FREE_PLAN',
      'reason', 'Link and QR sharing are unavailable on the Free plan.'
    );
  END IF;

  IF v_user.plan_tier = 'standard' THEN
    SELECT count(*)::integer INTO v_daily_used
    FROM public.ebook_share_events
    WHERE user_id = p_user_id
      AND org_id IS NULL
      AND share_date_utc = v_today;

    IF v_daily_used >= 200 THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'code', 'DAILY_SHARE_LIMIT_REACHED',
        'limit', 200,
        'used', v_daily_used,
        'remaining', 0
      );
    END IF;

    INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, share_date_utc)
    VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

    RETURN jsonb_build_object(
      'allowed', true,
      'limit', 200,
      'used', v_daily_used + 1,
      'remaining', GREATEST(0, 200 - (v_daily_used + 1))
    );
  END IF;

  IF v_user.role = 'viewer' THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'code', 'FORBIDDEN_ROLE',
      'reason', 'Enterprise viewers cannot create or share publications.'
    );
  END IF;

  INSERT INTO public.ebook_share_events (user_id, ebook_id, org_id, share_token, share_date_utc)
  VALUES (p_user_id, p_ebook_id, NULL, p_share_token, v_today);

  RETURN jsonb_build_object('allowed', true, 'limit', NULL, 'used', NULL, 'remaining', NULL);
END;
$$;

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.razorpay_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscriptions_select_own ON public.subscriptions;
CREATE POLICY subscriptions_select_own
  ON public.subscriptions
  FOR SELECT
  TO authenticated
  USING ((SELECT public.current_app_user_id()) = user_id);

DROP POLICY IF EXISTS billing_payments_select_own ON public.billing_payments;
CREATE POLICY billing_payments_select_own
  ON public.billing_payments
  FOR SELECT
  TO authenticated
  USING ((SELECT public.current_app_user_id()) = user_id);

REVOKE ALL ON FUNCTION public.sync_razorpay_subscription_entitlement(
  text, text, text, text, text, text, text, text, text, text, boolean, timestamptz, timestamptz, timestamptz
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.sync_razorpay_subscription_entitlement(
  text, text, text, text, text, text, text, text, text, text, boolean, timestamptz, timestamptz, timestamptz
) TO service_role;

REVOKE ALL ON FUNCTION public.enforce_and_record_ebook_generation(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_ebook_generation(text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_and_record_share(text, uuid, text, uuid) TO service_role;

COMMIT;
