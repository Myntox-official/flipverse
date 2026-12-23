CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_flipbooks_user_active_created
  ON public.flipbooks (user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_flipbooks_workspace_active_created
  ON public.flipbooks (workspace_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_flipbooks_public_active_created
  ON public.flipbooks (created_at DESC)
  WHERE deleted_at IS NULL AND visibility = 'public';

CREATE INDEX IF NOT EXISTS idx_flipbooks_title_trgm
  ON public.flipbooks USING gin (COALESCE(title, '') gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_flipbooks_description_trgm
  ON public.flipbooks USING gin (COALESCE(description, '') gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_share_links_token_active
  ON public.share_links (token)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_share_links_flipbook_active
  ON public.share_links (flipbook_id, created_at DESC)
  WHERE revoked_at IS NULL;
