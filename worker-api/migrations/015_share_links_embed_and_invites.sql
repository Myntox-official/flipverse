-- Add embed flags, origin allowlist, last_accessed_at, and normalized share_link_invites.

BEGIN;

ALTER TABLE public.share_links
  ADD COLUMN IF NOT EXISTS allow_embed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allowed_embed_origins text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS last_accessed_at timestamptz NULL;

CREATE TABLE IF NOT EXISTS public.share_link_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_link_id uuid NOT NULL REFERENCES public.share_links(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (share_link_id, email)
);

CREATE INDEX IF NOT EXISTS idx_share_link_invites_link_id
  ON public.share_link_invites (share_link_id);

COMMIT;
