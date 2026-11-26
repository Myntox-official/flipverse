ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.flipbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbooks FORCE ROW LEVEL SECURITY;

ALTER TABLE public.hotspots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotspots FORCE ROW LEVEL SECURITY;

ALTER TABLE public.reader_analytics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reader_analytics FORCE ROW LEVEL SECURITY;

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits FORCE ROW LEVEL SECURITY;

REVOKE SELECT (passcode_hash) ON public.flipbooks FROM anon, authenticated;

CREATE OR REPLACE VIEW public.public_flipbooks
WITH (security_invoker = true) AS
SELECT
  id,
  user_id,
  slug,
  title,
  description,
  thumbnail_url,
  pages,
  settings,
  visibility,
  (passcode_hash IS NOT NULL) AS is_password_protected,
  disable_download,
  disable_print,
  size_bytes,
  views,
  created_at,
  updated_at
FROM public.flipbooks
WHERE visibility = 'public' AND passcode_hash IS NULL;

GRANT SELECT ON public.public_flipbooks TO anon, authenticated;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING ((select auth.jwt()->>'sub') = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING ((select auth.jwt()->>'sub') = id)
  WITH CHECK ((select auth.jwt()->>'sub') = id);

DROP POLICY IF EXISTS "flipbooks_owner_all" ON public.flipbooks;
CREATE POLICY "flipbooks_owner_all"
  ON public.flipbooks FOR ALL
  TO authenticated
  USING ((select auth.jwt()->>'sub') = user_id)
  WITH CHECK ((select auth.jwt()->>'sub') = user_id);

DROP POLICY IF EXISTS "flipbooks_public_select" ON public.flipbooks;
CREATE POLICY "flipbooks_public_select"
  ON public.flipbooks FOR SELECT
  TO anon, authenticated
  USING (visibility = 'public' AND passcode_hash IS NULL);

DROP POLICY IF EXISTS "hotspots_owner_all" ON public.hotspots;
CREATE POLICY "hotspots_owner_all"
  ON public.hotspots FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = hotspots.flipbook_id AND f.user_id = (select auth.jwt()->>'sub')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = hotspots.flipbook_id AND f.user_id = (select auth.jwt()->>'sub')
    )
  );

DROP POLICY IF EXISTS "hotspots_public_select" ON public.hotspots;
CREATE POLICY "hotspots_public_select"
  ON public.hotspots FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = hotspots.flipbook_id
        AND f.visibility = 'public'
        AND f.passcode_hash IS NULL
    )
  );

DROP POLICY IF EXISTS "analytics_owner_select" ON public.reader_analytics;
CREATE POLICY "analytics_owner_select"
  ON public.reader_analytics FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = reader_analytics.flipbook_id AND f.user_id = (select auth.jwt()->>'sub')
    )
  );
