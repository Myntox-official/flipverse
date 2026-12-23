-- Dedicated workspace-scoped Media Vault for Editor logos, backgrounds, audio, and hotspots,
-- plus unified editor_config and toc_items columns on public.flipbooks.

BEGIN;

CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  organization_id uuid NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  asset_kind varchar(24) NOT NULL CHECK (asset_kind IN ('logo', 'background', 'audio', 'hotspot_image', 'hotspot_video')),
  r2_key text NOT NULL UNIQUE,
  original_filename varchar(255) NOT NULL DEFAULT '',
  mime_type varchar(100) NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  duration_ms integer NULL,
  width integer NULL,
  height integer NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_assets_personal
  ON public.media_assets (user_id, asset_kind, created_at DESC)
  WHERE organization_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_media_assets_org
  ON public.media_assets (organization_id, asset_kind, created_at DESC)
  WHERE organization_id IS NOT NULL;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS editor_config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS toc_items jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
