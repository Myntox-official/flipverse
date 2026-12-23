-- ============================================================================
-- Folders / Collections Management System (Max Depth 3, Safe Delete)
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  organization_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.collections(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  color text NOT NULL DEFAULT 'blue' CHECK (color IN ('slate', 'blue', 'emerald', 'amber')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_personal_unique_name
  ON public.collections (user_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_org_unique_name
  ON public.collections (organization_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE organization_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_collections_user_scope
  ON public.collections (user_id)
  WHERE organization_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_collections_org_scope
  ON public.collections (organization_id)
  WHERE organization_id IS NOT NULL;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS collection_id uuid REFERENCES public.collections(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_flipbooks_collection_id
  ON public.flipbooks (collection_id)
  WHERE deleted_at IS NULL;

COMMIT;
