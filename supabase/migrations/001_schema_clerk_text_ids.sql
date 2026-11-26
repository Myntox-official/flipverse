CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$
DECLARE
  has_legacy_uuid_profile boolean;
  has_legacy_uuid_flipbook_user boolean;
  has_legacy_uuid_audit_user boolean;
  has_mismatched_analytics_fk boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id' AND udt_name = 'uuid'
  ) INTO has_legacy_uuid_profile;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'flipbooks' AND column_name = 'user_id' AND udt_name = 'uuid'
  ) INTO has_legacy_uuid_flipbook_user;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'security_audit_logs' AND column_name = 'user_id' AND udt_name = 'uuid'
  ) INTO has_legacy_uuid_audit_user;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns a
    JOIN information_schema.columns f
      ON f.table_schema = 'public' AND f.table_name = 'flipbooks' AND f.column_name = 'id'
    WHERE a.table_schema = 'public' AND a.table_name = 'reader_analytics' AND a.column_name = 'flipbook_id'
      AND a.udt_name <> f.udt_name
  ) INTO has_mismatched_analytics_fk;

  IF has_legacy_uuid_profile OR has_legacy_uuid_flipbook_user OR has_legacy_uuid_audit_user OR has_mismatched_analytics_fk THEN
    DROP VIEW IF EXISTS public.public_flipbooks CASCADE;
    DROP TABLE IF EXISTS public.security_audit_logs CASCADE;
    DROP TABLE IF EXISTS public.rate_limits CASCADE;
    DROP TABLE IF EXISTS public.reader_analytics CASCADE;
    DROP TABLE IF EXISTS public.hotspots CASCADE;
    DROP TABLE IF EXISTS public.flipbooks CASCADE;
    DROP TABLE IF EXISTS public.profiles CASCADE;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id text PRIMARY KEY DEFAULT (auth.jwt()->>'sub'),
  email text NOT NULL DEFAULT '',
  full_name text NOT NULL DEFAULT '',
  avatar_url text,
  plan_tier text NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'standard', 'enterprise')),
  billing_cycle text NOT NULL DEFAULT 'annual' CHECK (billing_cycle IN ('monthly', 'annual')),
  storage_used_bytes bigint NOT NULL DEFAULT 0 CHECK (storage_used_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.protect_profile_billing_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  jwt_role text := COALESCE(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF jwt_role <> 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    IF NEW.plan_tier IS DISTINCT FROM OLD.plan_tier THEN
      RAISE EXCEPTION 'Forbidden: plan_tier can only be modified by server-side billing webhooks.';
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
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_billing_columns();

CREATE TABLE IF NOT EXISTS public.flipbooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL DEFAULT (auth.jwt()->>'sub') REFERENCES public.profiles(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  storage_path text,
  thumbnail_url text,
  pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'unlisted', 'private')),
  passcode_hash text,
  disable_download boolean NOT NULL DEFAULT false,
  disable_print boolean NOT NULL DEFAULT false,
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0 AND size_bytes <= 104857600),
  views bigint NOT NULL DEFAULT 0 CHECK (views >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbooks_user_id ON public.flipbooks(user_id);
CREATE INDEX IF NOT EXISTS idx_flipbooks_slug ON public.flipbooks(slug);

CREATE OR REPLACE FUNCTION public.set_flipbook_passcode(p_flipbook_id uuid, p_passcode text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.flipbooks WHERE id = p_flipbook_id AND user_id = (auth.jwt()->>'sub')
  ) THEN
    RAISE EXCEPTION 'Unauthorized: You do not own this flipbook.';
  END IF;

  IF p_passcode IS NULL OR trim(p_passcode) = '' THEN
    UPDATE public.flipbooks SET passcode_hash = NULL, updated_at = now() WHERE id = p_flipbook_id;
  ELSE
    UPDATE public.flipbooks
    SET passcode_hash = crypt(p_passcode, gen_salt('bf', 12)),
        updated_at = now()
    WHERE id = p_flipbook_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_flipbook_passcode_hash(p_flipbook_id uuid, p_candidate text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  stored_hash text;
BEGIN
  SELECT passcode_hash INTO stored_hash FROM public.flipbooks WHERE id = p_flipbook_id;
  IF stored_hash IS NULL THEN
    RETURN false;
  END IF;
  RETURN crypt(p_candidate, stored_hash) = stored_hash;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_flipbook_passcode_hash(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_flipbook_passcode_hash(uuid, text) TO service_role;

CREATE TABLE IF NOT EXISTS public.hotspots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  user_id text NOT NULL DEFAULT (auth.jwt()->>'sub'),
  page_number integer NOT NULL CHECK (page_number >= 1),
  type text NOT NULL CHECK (type IN ('link', 'page', 'video', 'audio', 'image', 'lead')),
  x numeric NOT NULL CHECK (x >= 0 AND x <= 100),
  y numeric NOT NULL CHECK (y >= 0 AND y <= 100),
  width numeric NOT NULL CHECK (width > 0 AND width <= 100),
  height numeric NOT NULL CHECK (height > 0 AND height <= 100),
  target_url text CHECK (target_url IS NULL OR target_url ~* '^https?://'),
  target_page integer CHECK (target_page IS NULL OR target_page >= 1),
  title text CHECK (title IS NULL OR char_length(title) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hotspots_flipbook_id ON public.hotspots(flipbook_id);

CREATE TABLE IF NOT EXISTS public.reader_analytics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('view', 'page_turn', 'hotspot_click', 'download')),
  page_number integer CHECK (page_number IS NULL OR page_number >= 1),
  device text CHECK (device IN ('desktop', 'mobile', 'tablet')),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  ip_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reader_analytics_flipbook ON public.reader_analytics(flipbook_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.rate_limits (
  bucket_key text PRIMARY KEY,
  attempts integer NOT NULL DEFAULT 1,
  window_start timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);
