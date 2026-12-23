-- ============================================================================
-- Unified Polymorphic Sharing (ebook | chapter | collection) & Atomic Quotas
-- ============================================================================

BEGIN;

ALTER TABLE public.share_links
  ALTER COLUMN flipbook_id DROP NOT NULL;

ALTER TABLE public.share_links
  ADD COLUMN IF NOT EXISTS resource_type text NOT NULL DEFAULT 'ebook'
    CHECK (resource_type IN ('ebook', 'chapter', 'collection')),
  ADD COLUMN IF NOT EXISTS resource_id text,
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS access_mode text NOT NULL DEFAULT 'public'
    CHECK (access_mode IN ('public', 'passcode', 'org_only', 'invite_only')),
  ADD COLUMN IF NOT EXISTS include_subfolders boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS chapter_start_page integer,
  ADD COLUMN IF NOT EXISTS chapter_end_page integer,
  ADD COLUMN IF NOT EXISTS allowed_emails text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.share_links
SET resource_id = flipbook_id::text
WHERE resource_id IS NULL AND flipbook_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_share_links_resource
  ON public.share_links (resource_type, resource_id)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.share_daily_quotas (
  user_id text NOT NULL,
  utc_date date NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')::DATE,
  share_count integer NOT NULL DEFAULT 0 CHECK (share_count >= 0),
  PRIMARY KEY (user_id, utc_date)
);

COMMIT;
