-- Expand collections.color check constraint for tactile layered folder palette (zero purple)
BEGIN;

ALTER TABLE public.collections
  DROP CONSTRAINT IF EXISTS collections_color_check,
  ADD CONSTRAINT collections_color_check CHECK (
    color IN ('blue', 'coral', 'tangerine', 'rose', 'amber', 'blush', 'sand', 'emerald', 'teal', 'slate')
  );

COMMIT;
