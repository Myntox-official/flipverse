-- Expand collection colors (slate, blue, emerald, amber, rose, teal) + description & sort_order
BEGIN;

ALTER TABLE public.collections
  DROP CONSTRAINT IF EXISTS collections_color_check,
  ADD CONSTRAINT collections_color_check CHECK (color IN ('slate', 'blue', 'emerald', 'amber', 'rose', 'teal')),
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

COMMIT;
