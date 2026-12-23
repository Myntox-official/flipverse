-- ============================================================================
-- Categories & Post-Upload Organization System
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  organization_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name varchar(48) NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 48),
  slug varchar(64) NOT NULL,
  color varchar(16) NOT NULL DEFAULT 'blue' CHECK (
    color IN ('blue', 'coral', 'tangerine', 'rose', 'amber', 'blush', 'sand', 'emerald', 'teal', 'slate')
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_personal_unique_name
  ON public.categories (user_id, lower(btrim(name)))
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_org_unique_name
  ON public.categories (organization_id, lower(btrim(name)))
  WHERE organization_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ebook_categories (
  ebook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  PRIMARY KEY (ebook_id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_ebook_categories_category_id
  ON public.ebook_categories (category_id);

COMMIT;
