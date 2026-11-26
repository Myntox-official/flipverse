CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.book_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  page_number integer NOT NULL,
  chunk_index integer NOT NULL DEFAULT 0,
  content text NOT NULL,
  embedding vector(768),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_book_chunks_flipbook ON public.book_chunks(flipbook_id, page_number);
CREATE INDEX IF NOT EXISTS idx_book_chunks_embedding ON public.book_chunks USING hnsw (embedding vector_cosine_ops);

ALTER TABLE public.book_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "book_chunks_org_or_owner_select" ON public.book_chunks;
CREATE POLICY "book_chunks_org_or_owner_select" ON public.book_chunks
  FOR SELECT USING (
    (org_id IS NOT NULL AND public.is_org_member(org_id))
    OR EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = book_chunks.flipbook_id
        AND (f.user_id = (auth.jwt()->>'sub') OR f.access_mode = 'public_link')
    )
  );

CREATE OR REPLACE FUNCTION public.match_book_chunks(
  target_flipbook_id uuid,
  query_embedding vector(768),
  match_count integer DEFAULT 5
)
RETURNS TABLE (
  id uuid,
  page_number integer,
  content text,
  similarity float
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.page_number,
    c.content,
    1 - (c.embedding <=> query_embedding) AS similarity
  FROM public.book_chunks c
  WHERE c.flipbook_id = target_flipbook_id
    AND c.embedding IS NOT NULL
  ORDER BY c.embedding <=> query_embedding
  LIMIT GREATEST(1, LEAST(match_count, 20));
$$;
