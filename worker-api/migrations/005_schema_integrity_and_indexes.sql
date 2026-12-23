-- ============================================================================
-- Migration 005: Schema Integrity Constraints, Foreign Keys, Complete RLS, & Indexes
-- Forward-only, idempotent hardening for Neon PostgreSQL + pgvector
-- ============================================================================

BEGIN;

-- 1. Clean up any orphaned child rows before adding cascading foreign keys
DELETE FROM public.conversion_jobs cj
WHERE NOT EXISTS (SELECT 1 FROM public.flipbooks f WHERE f.id = cj.flipbook_id);

DELETE FROM public.analytics_events ae
WHERE NOT EXISTS (SELECT 1 FROM public.flipbooks f WHERE f.id = ae.flipbook_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversion_jobs_flipbook') THEN
    ALTER TABLE public.conversion_jobs
      ADD CONSTRAINT fk_conversion_jobs_flipbook
      FOREIGN KEY (flipbook_id) REFERENCES public.flipbooks(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_analytics_events_flipbook') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT fk_analytics_events_flipbook
      FOREIGN KEY (flipbook_id) REFERENCES public.flipbooks(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 2. Normalize values and enforce domain CHECK constraints
UPDATE public.profiles
SET billing_status = 'free'
WHERE billing_status NOT IN ('free', 'active', 'trialing', 'past_due', 'canceled', 'frozen', 'unpaid');

UPDATE public.flipbooks
SET visibility = 'private'
WHERE visibility NOT IN ('private', 'unlisted', 'public', 'restricted');

UPDATE public.flipbooks
SET publish_status = 'draft'
WHERE publish_status NOT IN ('draft', 'published', 'unlisted', 'archived');

UPDATE public.flipbooks
SET processing_status = 'ready'
WHERE processing_status NOT IN ('queued', 'processing', 'ready', 'failed');

UPDATE public.flipbooks
SET access_mode = 'public_link'
WHERE access_mode NOT IN ('public_link', 'passcode', 'lead_gate', 'org_sso', 'grant_only', 'invite_only', 'private');

UPDATE public.subscriptions
SET plan_tier = 'free'
WHERE plan_tier NOT IN ('free', 'standard', 'enterprise');

UPDATE public.subscriptions
SET interval = 'month'
WHERE interval NOT IN ('month', 'year');

UPDATE public.subscriptions
SET status = 'active'
WHERE status NOT IN ('active', 'trialing', 'past_due', 'canceled', 'halted', 'paused', 'created', 'authenticated');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_role') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_role CHECK (role IN ('viewer', 'editor', 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_plan_tier') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_plan_tier CHECK (plan_tier IN ('free', 'standard', 'enterprise'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_billing_status') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_billing_status CHECK (billing_status IN ('free', 'active', 'trialing', 'past_due', 'canceled', 'frozen', 'unpaid'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_visibility') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_visibility CHECK (visibility IN ('private', 'unlisted', 'public', 'restricted'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_publish_status') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_publish_status CHECK (publish_status IN ('draft', 'published', 'unlisted', 'archived'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_processing_status') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_processing_status CHECK (processing_status IN ('queued', 'processing', 'ready', 'failed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_flipbooks_access_mode') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT chk_flipbooks_access_mode CHECK (access_mode IN ('public_link', 'passcode', 'lead_gate', 'org_sso', 'grant_only', 'invite_only', 'private'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscriptions_plan_tier') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT chk_subscriptions_plan_tier CHECK (plan_tier IN ('free', 'standard', 'enterprise'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscriptions_interval') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT chk_subscriptions_interval CHECK (interval IN ('month', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscriptions_status') THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT chk_subscriptions_status CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'halted', 'paused', 'created', 'authenticated'));
  END IF;
END $$;

-- 3. Complete RLS policies on flipbook/tenant child tables enabled in 002
CREATE OR REPLACE FUNCTION public.can_access_flipbook(p_flipbook_id uuid, p_roles text[] DEFAULT ARRAY['admin','editor','viewer'])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.flipbooks f
    WHERE f.id = p_flipbook_id
      AND f.deleted_at IS NULL
      AND (
        f.user_id = public.app_current_user_id()
        OR (f.workspace_id IS NOT NULL AND public.is_workspace_member(f.workspace_id, p_roles))
      )
  );
$$;

DROP POLICY IF EXISTS share_links_member_select ON public.share_links;
CREATE POLICY share_links_member_select ON public.share_links
  FOR SELECT
  USING (public.can_access_flipbook(flipbook_id));

DROP POLICY IF EXISTS share_links_editor_write ON public.share_links;
CREATE POLICY share_links_editor_write ON public.share_links
  FOR ALL
  USING (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbook_leads_editor_all ON public.flipbook_leads;
CREATE POLICY flipbook_leads_editor_all ON public.flipbook_leads
  FOR ALL
  USING (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbook_reader_inputs_editor_all ON public.flipbook_reader_inputs;
CREATE POLICY flipbook_reader_inputs_editor_all ON public.flipbook_reader_inputs
  FOR ALL
  USING (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS flipbook_interactions_member_select ON public.flipbook_interactions;
CREATE POLICY flipbook_interactions_member_select ON public.flipbook_interactions
  FOR SELECT
  USING (public.can_access_flipbook(ebook_id));

DROP POLICY IF EXISTS flipbook_interactions_editor_write ON public.flipbook_interactions;
CREATE POLICY flipbook_interactions_editor_write ON public.flipbook_interactions
  FOR ALL
  USING (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS api_keys_owner_or_admin ON public.api_keys;
CREATE POLICY api_keys_owner_or_admin ON public.api_keys
  FOR ALL
  USING (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  )
  WITH CHECK (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  );

DROP POLICY IF EXISTS webhook_endpoints_owner_or_admin ON public.webhook_endpoints;
CREATE POLICY webhook_endpoints_owner_or_admin ON public.webhook_endpoints
  FOR ALL
  USING (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  )
  WITH CHECK (
    user_id = public.app_current_user_id()
    OR (org_id IS NOT NULL AND public.is_workspace_member(org_id, ARRAY['admin']))
  );

DROP POLICY IF EXISTS custom_domains_editor_all ON public.custom_domains;
CREATE POLICY custom_domains_editor_all ON public.custom_domains
  FOR ALL
  USING (owner_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']))
  WITH CHECK (owner_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

-- 4. Enable RLS on remaining sensitive tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ebook_share_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_dead_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_self_all ON public.profiles;
CREATE POLICY profiles_self_all ON public.profiles
  FOR ALL
  USING (deleted_at IS NULL AND id = public.app_current_user_id())
  WITH CHECK (id = public.app_current_user_id());

DROP POLICY IF EXISTS subscriptions_self_select ON public.subscriptions;
CREATE POLICY subscriptions_self_select ON public.subscriptions
  FOR SELECT
  USING (user_id = public.app_current_user_id());

DROP POLICY IF EXISTS billing_payments_self_select ON public.billing_payments;
CREATE POLICY billing_payments_self_select ON public.billing_payments
  FOR SELECT
  USING (user_id = public.app_current_user_id());

DROP POLICY IF EXISTS organizations_member_select ON public.organizations;
CREATE POLICY organizations_member_select ON public.organizations
  FOR SELECT
  USING (admin_user_id = public.app_current_user_id() OR public.is_workspace_member(id));

DROP POLICY IF EXISTS organization_members_member_select ON public.organization_members;
CREATE POLICY organization_members_member_select ON public.organization_members
  FOR SELECT
  USING (user_id = public.app_current_user_id() OR public.is_workspace_member(org_id));

DROP POLICY IF EXISTS conversion_jobs_member_all ON public.conversion_jobs;
CREATE POLICY conversion_jobs_member_all ON public.conversion_jobs
  FOR ALL
  USING (user_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id))
  WITH CHECK (user_id = public.app_current_user_id() OR public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS book_chunks_member_select ON public.book_chunks;
CREATE POLICY book_chunks_member_select ON public.book_chunks
  FOR SELECT
  USING (public.can_access_flipbook(flipbook_id));

DROP POLICY IF EXISTS analytics_events_member_select ON public.analytics_events;
CREATE POLICY analytics_events_member_select ON public.analytics_events
  FOR SELECT
  USING (public.can_access_flipbook(flipbook_id));

DROP POLICY IF EXISTS access_grants_member_all ON public.access_grants;
CREATE POLICY access_grants_member_all ON public.access_grants
  FOR ALL
  USING (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.can_access_flipbook(flipbook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS ebook_share_events_owner_all ON public.ebook_share_events;
CREATE POLICY ebook_share_events_owner_all ON public.ebook_share_events
  FOR ALL
  USING (user_id = public.app_current_user_id() OR public.can_access_flipbook(ebook_id))
  WITH CHECK (user_id = public.app_current_user_id() OR public.can_access_flipbook(ebook_id, ARRAY['admin', 'editor']));

DROP POLICY IF EXISTS privacy_exports_self_all ON public.privacy_exports;
CREATE POLICY privacy_exports_self_all ON public.privacy_exports
  FOR ALL
  USING (user_id = public.app_current_user_id())
  WITH CHECK (user_id = public.app_current_user_id());

-- Note: processed_webhook_events and webhook_dead_letters have RLS enabled with zero user policies,
-- restricting direct access strictly to table owner / backend service connections.

-- 5. Performance & lookup indexes
CREATE INDEX IF NOT EXISTS idx_analytics_events_flipbook_created
  ON public.analytics_events (flipbook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_flipbook_created
  ON public.conversion_jobs (flipbook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_flipbooks_public_created
  ON public.flipbooks (created_at DESC)
  WHERE visibility = 'public' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_privacy_exports_expires_at
  ON public.privacy_exports (expires_at)
  WHERE expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_access_grants_flipbook_email
  ON public.access_grants (flipbook_id, lower(email));

CREATE INDEX IF NOT EXISTS idx_share_links_flipbook
  ON public.share_links (flipbook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_book_chunks_embedding_hnsw
  ON public.book_chunks USING hnsw (embedding vector_cosine_ops);

COMMIT;
