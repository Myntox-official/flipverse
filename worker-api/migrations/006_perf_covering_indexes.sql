-- Migration 006: Covering & partial indexes for Neon PostgreSQL hot-path queries
-- Non-destructive CREATE INDEX IF NOT EXISTS statements.

CREATE INDEX IF NOT EXISTS idx_flipbooks_user_active_usage
  ON public.flipbooks (user_id, updated_at DESC)
  INCLUDE (size_bytes)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_flipbooks_workspace_active_updated
  ON public.flipbooks (workspace_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_workspace_created
  ON public.audit_logs (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_objects_cleanup_pending
  ON public.media_objects (created_at)
  WHERE status = 'pending';
