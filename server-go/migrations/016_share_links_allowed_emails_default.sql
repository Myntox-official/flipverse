ALTER TABLE public.share_links
  ALTER COLUMN allowed_emails SET DEFAULT '{}'::text[],
  ALTER COLUMN allowed_embed_origins SET DEFAULT '{}'::text[];
