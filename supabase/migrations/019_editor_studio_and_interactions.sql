BEGIN;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS subtitle text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS publish_status text NOT NULL DEFAULT 'published'
    CHECK (publish_status IN ('draft', 'published', 'unlisted')),
  ADD COLUMN IF NOT EXISTS style_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS page_manifest jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS password_protected boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS lead_form_config jsonb NOT NULL DEFAULT '{"enabled":false}'::jsonb,
  ADD COLUMN IF NOT EXISTS reader_input_config jsonb NOT NULL DEFAULT '{"enabled":false}'::jsonb,
  ADD COLUMN IF NOT EXISTS views_count integer NOT NULL DEFAULT 0;

UPDATE public.flipbooks
SET
  publish_status = CASE
    WHEN visibility = 'private' THEN 'draft'
    WHEN visibility = 'unlisted' THEN 'unlisted'
    ELSE 'published'
  END,
  password_protected = (passcode_hash IS NOT NULL),
  views_count = GREATEST(COALESCE(views_count, 0), COALESCE(views, 0)::integer);

CREATE TABLE IF NOT EXISTS public.flipbook_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  page_id text NOT NULL,
  type text NOT NULL CHECK (type IN ('link', 'image', 'text', 'video', 'audio', 'web')),
  x_pct numeric(6,3) NOT NULL CHECK (x_pct >= 0 AND x_pct <= 100),
  y_pct numeric(6,3) NOT NULL CHECK (y_pct >= 0 AND y_pct <= 100),
  w_pct numeric(6,3) NOT NULL CHECK (w_pct > 0 AND w_pct <= 100),
  h_pct numeric(6,3) NOT NULL CHECK (h_pct > 0 AND h_pct <= 100),
  z_index integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbook_interactions_ebook_page
  ON public.flipbook_interactions(ebook_id, page_id);

DROP TRIGGER IF EXISTS trg_flipbook_interactions_updated_at ON public.flipbook_interactions;
CREATE TRIGGER trg_flipbook_interactions_updated_at
  BEFORE UPDATE ON public.flipbook_interactions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.flipbook_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  share_token text,
  email text,
  full_name text,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  page_number integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbook_leads_ebook_created
  ON public.flipbook_leads(ebook_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.flipbook_reader_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  page_id text NOT NULL,
  reader_identifier text,
  input_type text NOT NULL CHECK (input_type IN ('note', 'feedback', 'form_response')),
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flipbook_reader_inputs_ebook_page
  ON public.flipbook_reader_inputs(ebook_id, page_id);

CREATE OR REPLACE FUNCTION public.increment_flipbook_views(p_ebook_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_next integer;
BEGIN
  UPDATE public.flipbooks
  SET
    views_count = COALESCE(views_count, 0) + 1,
    views = COALESCE(views, 0) + 1,
    updated_at = now()
  WHERE id = p_ebook_id
  RETURNING views_count INTO v_next;

  RETURN COALESCE(v_next, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.duplicate_flipbook(
  p_source_ebook_id uuid,
  p_actor_id text,
  p_org_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user public.profiles%ROWTYPE;
  v_source public.flipbooks%ROWTYPE;
  v_member public.organization_members%ROWTYPE;
  v_new_id uuid := gen_random_uuid();
  v_new_slug text;
  v_target_org uuid;
  v_next_count integer;
BEGIN
  SELECT * INTO v_user
  FROM public.profiles
  WHERE id = p_actor_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND', 'reason', 'User record does not exist.');
  END IF;

  IF v_user.is_suspended THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_SUSPENDED', 'reason', 'Account is suspended.');
  END IF;

  SELECT * INTO v_source
  FROM public.flipbooks
  WHERE id = p_source_ebook_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'reason', 'Source flipbook not found.');
  END IF;

  v_target_org := COALESCE(p_org_id, v_source.org_id);

  IF v_source.org_id IS NOT NULL AND v_target_org IS DISTINCT FROM v_source.org_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'reason', 'Cannot duplicate across organizations.');
  END IF;

  IF v_target_org IS NOT NULL THEN
    SELECT * INTO v_member
    FROM public.organization_members
    WHERE org_id = v_target_org AND user_id = p_actor_id;

    IF NOT FOUND OR v_member.status <> 'active' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'ORG_MEMBERSHIP_REQUIRED', 'reason', 'Active organization membership required.');
    END IF;

    IF v_member.role NOT IN ('admin', 'editor') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN_ROLE', 'reason', 'Organization editor or admin role required.');
    END IF;
  ELSE
    IF v_user.plan_tier = 'enterprise' AND v_user.role = 'viewer' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN_ROLE', 'reason', 'Enterprise viewers cannot generate ebooks.');
    END IF;

    IF v_source.user_id <> p_actor_id AND v_source.visibility <> 'public' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'reason', 'Cannot duplicate private flipbook.');
    END IF;

    IF v_user.plan_tier = 'free' AND v_user.ebooks_generated_count >= 3 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'FREE_GENERATION_LIMIT_REACHED', 'reason', 'Free plan allows up to 3 lifetime ebooks.');
    END IF;
  END IF;

  v_next_count := v_user.ebooks_generated_count + 1;
  UPDATE public.profiles
  SET ebooks_generated_count = v_next_count, updated_at = now()
  WHERE id = p_actor_id;

  v_new_slug := regexp_replace(lower(COALESCE(v_source.slug, 'flipbook')), '[^a-z0-9-]+', '-', 'g') || '-copy-' || substr(replace(v_new_id::text, '-', ''), 1, 6);

  INSERT INTO public.flipbooks (
    id,
    user_id,
    org_id,
    slug,
    title,
    subtitle,
    description,
    storage_path,
    thumbnail_url,
    pages,
    settings,
    style_config,
    page_manifest,
    lead_form_config,
    reader_input_config,
    visibility,
    publish_status,
    passcode_hash,
    password_protected,
    disable_download,
    disable_print,
    size_bytes,
    views,
    views_count,
    access_mode,
    allowed_embed_origins
  )
  VALUES (
    v_new_id,
    p_actor_id,
    v_target_org,
    v_new_slug,
    left(v_source.title || ' (Copy)', 200),
    v_source.subtitle,
    v_source.description,
    v_source.storage_path,
    v_source.thumbnail_url,
    v_source.pages,
    v_source.settings,
    v_source.style_config,
    v_source.page_manifest,
    v_source.lead_form_config,
    v_source.reader_input_config,
    'private',
    'draft',
    NULL,
    false,
    v_source.disable_download,
    v_source.disable_print,
    v_source.size_bytes,
    0,
    0,
    'public_link',
    v_source.allowed_embed_origins
  );

  INSERT INTO public.flipbook_interactions (
    ebook_id,
    page_id,
    type,
    x_pct,
    y_pct,
    w_pct,
    h_pct,
    z_index,
    payload
  )
  SELECT
    v_new_id,
    page_id,
    type,
    x_pct,
    y_pct,
    w_pct,
    h_pct,
    z_index,
    payload
  FROM public.flipbook_interactions
  WHERE ebook_id = p_source_ebook_id;

  RETURN jsonb_build_object(
    'ok', true,
    'ebookId', v_new_id,
    'slug', v_new_slug,
    'ebooksGeneratedCount', v_next_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.increment_flipbook_views(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_flipbook_views(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.duplicate_flipbook(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.duplicate_flipbook(uuid, text, uuid) TO service_role;

ALTER TABLE public.flipbook_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbook_interactions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.flipbook_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbook_leads FORCE ROW LEVEL SECURITY;

ALTER TABLE public.flipbook_reader_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flipbook_reader_inputs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.flipbook_interactions FROM anon;
REVOKE ALL ON public.flipbook_leads FROM anon;
REVOKE ALL ON public.flipbook_reader_inputs FROM anon;

DROP POLICY IF EXISTS "flipbook_interactions_select_visible" ON public.flipbook_interactions;
CREATE POLICY "flipbook_interactions_select_visible"
  ON public.flipbook_interactions FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = flipbook_interactions.ebook_id
        AND (
          (f.org_id IS NULL AND f.user_id = public.current_app_user_id())
          OR (
            f.org_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.organization_members m
              WHERE m.org_id = f.org_id
                AND m.user_id = public.current_app_user_id()
                AND m.status = 'active'
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "flipbook_interactions_write_editor" ON public.flipbook_interactions;
CREATE POLICY "flipbook_interactions_write_editor"
  ON public.flipbook_interactions FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = flipbook_interactions.ebook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = public.current_app_user_id()
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = public.current_app_user_id()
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
                AND m.user_id = public.current_app_user_id()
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
      WHERE f.id = flipbook_interactions.ebook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = public.current_app_user_id()
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = public.current_app_user_id()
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
                AND m.user_id = public.current_app_user_id()
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "flipbook_leads_select_editor" ON public.flipbook_leads;
CREATE POLICY "flipbook_leads_select_editor"
  ON public.flipbook_leads FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = flipbook_leads.ebook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = public.current_app_user_id()
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = public.current_app_user_id()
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
                AND m.user_id = public.current_app_user_id()
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "flipbook_reader_inputs_select_editor" ON public.flipbook_reader_inputs;
CREATE POLICY "flipbook_reader_inputs_select_editor"
  ON public.flipbook_reader_inputs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = flipbook_reader_inputs.ebook_id
        AND (
          (
            f.org_id IS NULL
            AND f.user_id = public.current_app_user_id()
            AND EXISTS (
              SELECT 1 FROM public.profiles p
              WHERE p.id = public.current_app_user_id()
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
                AND m.user_id = public.current_app_user_id()
                AND m.role IN ('admin', 'editor')
                AND m.status = 'active'
            )
          )
        )
    )
  );

UPDATE storage.buckets
SET
  allowed_mime_types = ARRAY[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'audio/mpeg',
    'audio/wav',
    'audio/ogg',
    'video/mp4',
    'video/webm'
  ]::text[],
  file_size_limit = 104857600
WHERE id = 'flipbooks';

COMMIT;
