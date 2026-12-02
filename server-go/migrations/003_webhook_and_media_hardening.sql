-- ============================================================================
-- Phase 2 Hardening: Idempotent Svix Webhook Ledger & R2 Media Metadata
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.processed_webhook_events (
  svix_id text PRIMARY KEY,
  event_type text NOT NULL,
  event_timestamp bigint NOT NULL DEFAULT 0,
  processed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.media_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  uploaded_by text NOT NULL,
  object_key text NOT NULL UNIQUE,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_objects_ws_status
  ON public.media_objects (workspace_id, status, created_at);

ALTER TABLE public.media_objects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_objects_select_member ON public.media_objects;
CREATE POLICY media_objects_select_member ON public.media_objects
  FOR SELECT
  USING (status <> 'deleted' AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS media_objects_write_editor ON public.media_objects;
CREATE POLICY media_objects_write_editor ON public.media_objects
  FOR ALL
  USING (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']))
  WITH CHECK (public.is_workspace_member(workspace_id, ARRAY['admin', 'editor']));

COMMIT;
