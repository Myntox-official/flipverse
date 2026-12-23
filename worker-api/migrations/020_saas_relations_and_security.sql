BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS max_collections integer,
  ADD COLUMN IF NOT EXISTS max_categories integer,
  ADD COLUMN IF NOT EXISTS max_media_assets integer,
  ADD COLUMN IF NOT EXISTS max_leads_per_book integer,
  ADD COLUMN IF NOT EXISTS analytics_retention_days integer NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS daily_ai_requests integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS can_embed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_embed_origins integer,
  ADD COLUMN IF NOT EXISTS can_passcode_protect boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS can_invite_only_shares boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS can_org_only_shares boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS can_collect_leads boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS can_reader_inputs boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS can_export_csv boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS can_use_ai_summary boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS can_custom_domains boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_custom_domains integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS can_use_api_keys boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_api_keys integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS can_use_webhooks boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_webhooks integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS can_multi_member boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_seats integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS can_remove_branding boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS active_books_only boolean NOT NULL DEFAULT true;

INSERT INTO public.plans (
  slug, name, price_monthly, price_annual, max_ebooks_total, can_share_links,
  daily_share_limit, storage_gb, max_collections, max_categories, max_media_assets,
  max_leads_per_book, analytics_retention_days, daily_ai_requests, can_embed,
  max_embed_origins, can_passcode_protect, can_invite_only_shares, can_org_only_shares,
  can_collect_leads, can_reader_inputs, can_export_csv, can_use_ai_summary,
  can_custom_domains, max_custom_domains, can_use_api_keys, max_api_keys,
  can_use_webhooks, max_webhooks, can_multi_member, max_seats, can_remove_branding,
  active_books_only
) VALUES
  (
    'free', 'Free', 0, 0, 3, true,
    10, 1, 5, 10, 50,
    50, 7, 5, true,
    3, true, false, false,
    true, true, false, true,
    false, 0, false, 0,
    false, 0, false, 1, false,
    true
  ),
  (
    'standard', 'Standard', 19, 15, NULL, true,
    200, 25, NULL, NULL, 500,
    NULL, 90, 50, true,
    NULL, true, true, false,
    true, true, true, true,
    false, 0, false, 0,
    false, 0, false, 1, true,
    false
  ),
  (
    'enterprise', 'Enterprise', 49, 39, NULL, true,
    NULL, 250, NULL, NULL, NULL,
    NULL, 365, 200, true,
    NULL, true, true, true,
    true, true, true, true,
    true, 20, true, 25,
    true, 20, true, 50, true,
    false
  )
ON CONFLICT (slug) DO UPDATE SET
  max_ebooks_total = EXCLUDED.max_ebooks_total,
  can_share_links = EXCLUDED.can_share_links,
  daily_share_limit = EXCLUDED.daily_share_limit,
  storage_gb = EXCLUDED.storage_gb,
  max_collections = EXCLUDED.max_collections,
  max_categories = EXCLUDED.max_categories,
  max_media_assets = EXCLUDED.max_media_assets,
  max_leads_per_book = EXCLUDED.max_leads_per_book,
  analytics_retention_days = EXCLUDED.analytics_retention_days,
  daily_ai_requests = EXCLUDED.daily_ai_requests,
  can_embed = EXCLUDED.can_embed,
  max_embed_origins = EXCLUDED.max_embed_origins,
  can_passcode_protect = EXCLUDED.can_passcode_protect,
  can_invite_only_shares = EXCLUDED.can_invite_only_shares,
  can_org_only_shares = EXCLUDED.can_org_only_shares,
  can_collect_leads = EXCLUDED.can_collect_leads,
  can_reader_inputs = EXCLUDED.can_reader_inputs,
  can_export_csv = EXCLUDED.can_export_csv,
  can_use_ai_summary = EXCLUDED.can_use_ai_summary,
  can_custom_domains = EXCLUDED.can_custom_domains,
  max_custom_domains = EXCLUDED.max_custom_domains,
  can_use_api_keys = EXCLUDED.can_use_api_keys,
  max_api_keys = EXCLUDED.max_api_keys,
  can_use_webhooks = EXCLUDED.can_use_webhooks,
  max_webhooks = EXCLUDED.max_webhooks,
  can_multi_member = EXCLUDED.can_multi_member,
  max_seats = EXCLUDED.max_seats,
  can_remove_branding = EXCLUDED.can_remove_branding,
  active_books_only = EXCLUDED.active_books_only;

INSERT INTO public.workspaces (id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status)
SELECT
  gen_random_uuid(),
  COALESCE(NULLIF(p.full_name, ''), NULLIF(p.email, ''), 'Personal Workspace'),
  'personal-' || regexp_replace(lower(p.id), '[^a-z0-9]+', '-', 'g') || '-' || substr(md5(p.id), 1, 6),
  'personal',
  CASE WHEN p.plan_tier IN ('free', 'standard') THEN p.plan_tier ELSE 'free' END,
  p.id,
  1,
  CASE WHEN p.plan_tier = 'standard' THEN 'active' ELSE 'free' END
FROM public.profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM public.workspaces w
  WHERE w.owner_user_id = p.id AND w.type = 'personal' AND w.deleted_at IS NULL
)
ON CONFLICT DO NOTHING;

INSERT INTO public.workspace_members (workspace_id, user_id, email, role, status)
SELECT w.id, w.owner_user_id, p.email, 'admin', 'active'
FROM public.workspaces w
LEFT JOIN public.profiles p ON p.id = w.owner_user_id
WHERE w.type = 'personal' AND w.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
    WHERE wm.workspace_id = w.id AND wm.user_id = w.owner_user_id
  )
ON CONFLICT (workspace_id, user_id) DO NOTHING;

DO $$
DECLARE
  rec record;
BEGIN
  IF to_regclass('public.organizations') IS NOT NULL THEN
    FOR rec IN
      SELECT conname, conrelid::regclass AS tbl
      FROM pg_constraint
      WHERE contype = 'f'
        AND confrelid = 'public.organizations'::regclass
    LOOP
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', rec.tbl, rec.conname);
    END LOOP;
  END IF;
END $$;

ALTER TABLE public.collections ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.media_assets ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.share_links ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.ebook_categories ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.conversion_jobs ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.custom_domains ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.flipbook_leads ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.flipbook_reader_inputs ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.flipbook_interactions ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;
ALTER TABLE public.access_grants ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE;

UPDATE public.flipbooks f
SET workspace_id = COALESCE(
  (SELECT w.id FROM public.workspaces w WHERE w.id = f.org_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = f.user_id AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
)
WHERE f.workspace_id IS NULL;

UPDATE public.collections c
SET workspace_id = COALESCE(
  (SELECT w.id FROM public.workspaces w WHERE w.id = c.organization_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = c.user_id AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
)
WHERE c.workspace_id IS NULL;

UPDATE public.categories c
SET workspace_id = COALESCE(
  (SELECT w.id FROM public.workspaces w WHERE w.id = c.organization_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = c.user_id AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
)
WHERE c.workspace_id IS NULL;

UPDATE public.media_assets m
SET workspace_id = COALESCE(
  (SELECT w.id FROM public.workspaces w WHERE w.id = m.organization_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = m.user_id AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
)
WHERE m.workspace_id IS NULL;

UPDATE public.share_links s
SET workspace_id = COALESCE(
  (SELECT w.id FROM public.workspaces w WHERE w.id = s.organization_id LIMIT 1),
  (SELECT f.workspace_id FROM public.flipbooks f WHERE f.id = s.flipbook_id LIMIT 1),
  (SELECT c.workspace_id FROM public.collections c WHERE s.resource_type = 'collection' AND c.id::text = s.resource_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = s.created_by AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
)
WHERE s.workspace_id IS NULL;

UPDATE public.ebook_categories ec
SET workspace_id = f.workspace_id
FROM public.flipbooks f
WHERE f.id = ec.ebook_id AND ec.workspace_id IS NULL;

UPDATE public.conversion_jobs cj
SET workspace_id = COALESCE(
  (SELECT f.workspace_id FROM public.flipbooks f WHERE f.id = cj.flipbook_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.id = cj.org_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = cj.user_id AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
)
WHERE cj.workspace_id IS NULL;

UPDATE public.custom_domains cd
SET workspace_id = COALESCE(
  (SELECT f.workspace_id FROM public.flipbooks f WHERE f.id = cd.flipbook_id LIMIT 1),
  (SELECT w.id FROM public.workspaces w WHERE w.owner_user_id = cd.owner_id AND w.type = 'personal' AND w.deleted_at IS NULL LIMIT 1)
)
WHERE cd.workspace_id IS NULL;

UPDATE public.audit_logs al
SET workspace_id = (SELECT w.id FROM public.workspaces w WHERE w.id = al.org_id LIMIT 1)
WHERE al.workspace_id IS NULL AND al.org_id IS NOT NULL;

UPDATE public.flipbook_leads t
SET workspace_id = f.workspace_id FROM public.flipbooks f
WHERE f.id = t.ebook_id AND t.workspace_id IS NULL;

UPDATE public.flipbook_reader_inputs t
SET workspace_id = f.workspace_id FROM public.flipbooks f
WHERE f.id = t.ebook_id AND t.workspace_id IS NULL;

UPDATE public.flipbook_interactions t
SET workspace_id = f.workspace_id FROM public.flipbooks f
WHERE f.id = t.ebook_id AND t.workspace_id IS NULL;

UPDATE public.access_grants t
SET workspace_id = f.workspace_id FROM public.flipbooks f
WHERE f.id = t.flipbook_id AND t.workspace_id IS NULL;

UPDATE public.developer_api_keys k
SET workspace_id = (
  SELECT w.id FROM public.workspaces w
  WHERE w.owner_user_id = k.owner_id AND w.type = 'personal' AND w.deleted_at IS NULL
  LIMIT 1
)
WHERE k.workspace_id IS NULL;

UPDATE public.developer_webhooks wh
SET workspace_id = (
  SELECT w.id FROM public.workspaces w
  WHERE w.owner_user_id = wh.owner_id AND w.type = 'personal' AND w.deleted_at IS NULL
  LIMIT 1
)
WHERE wh.workspace_id IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'media_assets') THEN
    UPDATE public.media_assets m SET organization_id = NULL
    WHERE m.organization_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = m.organization_id);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_media_assets_org_workspace') THEN
      ALTER TABLE public.media_assets
        ADD CONSTRAINT fk_media_assets_org_workspace
        FOREIGN KEY (organization_id) REFERENCES public.workspaces(id) ON DELETE CASCADE;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_flipbooks_org_workspace') THEN
    UPDATE public.flipbooks f SET org_id = NULL
    WHERE f.org_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = f.org_id);
    ALTER TABLE public.flipbooks
      ADD CONSTRAINT fk_flipbooks_org_workspace
      FOREIGN KEY (org_id) REFERENCES public.workspaces(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversion_jobs_org_workspace') THEN
    UPDATE public.conversion_jobs cj SET org_id = NULL
    WHERE cj.org_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = cj.org_id);
    ALTER TABLE public.conversion_jobs
      ADD CONSTRAINT fk_conversion_jobs_org_workspace
      FOREIGN KEY (org_id) REFERENCES public.workspaces(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_audit_logs_org_workspace') THEN
    UPDATE public.audit_logs al SET org_id = NULL
    WHERE al.org_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = al.org_id);
    ALTER TABLE public.audit_logs
      ADD CONSTRAINT fk_audit_logs_org_workspace
      FOREIGN KEY (org_id) REFERENCES public.workspaces(id) ON DELETE SET NULL;
  END IF;
END $$;

UPDATE public.flipbooks f SET collection_id = NULL
WHERE f.collection_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.collections c
    WHERE c.id = f.collection_id AND c.workspace_id = f.workspace_id
  );

UPDATE public.collections c SET parent_id = NULL
WHERE c.parent_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.collections p
    WHERE p.id = c.parent_id AND p.workspace_id = c.workspace_id
  );

DELETE FROM public.ebook_categories ec
WHERE NOT EXISTS (
  SELECT 1 FROM public.flipbooks f
  JOIN public.categories c ON c.id = ec.category_id
  WHERE f.id = ec.ebook_id
    AND f.workspace_id IS NOT NULL
    AND f.workspace_id = c.workspace_id
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_workspaces_flipbooks_id_ws') THEN
    ALTER TABLE public.flipbooks ADD CONSTRAINT uq_workspaces_flipbooks_id_ws UNIQUE (id, workspace_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_collections_id_ws') THEN
    ALTER TABLE public.collections ADD CONSTRAINT uq_collections_id_ws UNIQUE (id, workspace_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_categories_id_ws') THEN
    ALTER TABLE public.categories ADD CONSTRAINT uq_categories_id_ws UNIQUE (id, workspace_id);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_flipbooks_collection_same_ws') THEN
    ALTER TABLE public.flipbooks
      ADD CONSTRAINT fk_flipbooks_collection_same_ws
      FOREIGN KEY (collection_id, workspace_id)
      REFERENCES public.collections(id, workspace_id)
      ON DELETE SET NULL (collection_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_collections_parent_same_ws') THEN
    ALTER TABLE public.collections
      ADD CONSTRAINT fk_collections_parent_same_ws
      FOREIGN KEY (parent_id, workspace_id)
      REFERENCES public.collections(id, workspace_id)
      ON DELETE SET NULL (parent_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ebook_categories_book_same_ws') THEN
    ALTER TABLE public.ebook_categories
      ADD CONSTRAINT fk_ebook_categories_book_same_ws
      FOREIGN KEY (ebook_id, workspace_id)
      REFERENCES public.flipbooks(id, workspace_id)
      ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ebook_categories_cat_same_ws') THEN
    ALTER TABLE public.ebook_categories
      ADD CONSTRAINT fk_ebook_categories_cat_same_ws
      FOREIGN KEY (category_id, workspace_id)
      REFERENCES public.categories(id, workspace_id)
      ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_share_links_book_same_ws') THEN
    ALTER TABLE public.share_links
      ADD CONSTRAINT fk_share_links_book_same_ws
      FOREIGN KEY (flipbook_id, workspace_id)
      REFERENCES public.flipbooks(id, workspace_id)
      ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_custom_domains_book_same_ws') THEN
    ALTER TABLE public.custom_domains
      ADD CONSTRAINT fk_custom_domains_book_same_ws
      FOREIGN KEY (flipbook_id, workspace_id)
      REFERENCES public.flipbooks(id, workspace_id)
      ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE public.developer_api_keys
  ADD COLUMN IF NOT EXISTS created_by text,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_used_ip text,
  ADD COLUMN IF NOT EXISTS revoked_by text;

UPDATE public.developer_api_keys
SET created_by = owner_id
WHERE created_by IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.developer_api_keys WHERE workspace_id IS NULL) THEN
    ALTER TABLE public.developer_api_keys ALTER COLUMN workspace_id SET NOT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.developer_api_keys WHERE created_by IS NULL) THEN
    ALTER TABLE public.developer_api_keys ALTER COLUMN created_by SET NOT NULL;
  END IF;
END $$;

ALTER TABLE public.custom_domains
  ALTER COLUMN cname_target SET DEFAULT 'domains.flipverse.app';

UPDATE public.custom_domains
SET cname_target = 'domains.flipverse.app'
WHERE cname_target = 'cname.flipbook.app';

CREATE INDEX IF NOT EXISTS idx_developer_api_keys_active_hash
  ON public.developer_api_keys (key_hash)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_developer_api_keys_ws_created
  ON public.developer_api_keys (workspace_id, created_at DESC)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_developer_api_keys_ws_creator
  ON public.developer_api_keys (workspace_id, created_by)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_developer_webhooks_ws_created
  ON public.developer_webhooks (workspace_id, created_at DESC)
  WHERE active = true;

CREATE INDEX IF NOT EXISTS idx_share_links_ws_created
  ON public.share_links (workspace_id, created_at DESC)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_custom_domains_ws_created
  ON public.custom_domains (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_ws_created
  ON public.conversion_jobs (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_invitations_ws_created
  ON public.organization_invitations (workspace_id, created_at DESC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_workspace_members_ws_status_role
  ON public.workspace_members (workspace_id, status, role);

CREATE INDEX IF NOT EXISTS idx_collections_ws_parent
  ON public.collections (workspace_id, parent_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_categories_ws_name
  ON public.categories (workspace_id, lower(btrim(name)));

CREATE INDEX IF NOT EXISTS idx_media_assets_ws_kind_created
  ON public.media_assets (workspace_id, asset_kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ebook_categories_ws_cat
  ON public.ebook_categories (workspace_id, category_id);

CREATE INDEX IF NOT EXISTS idx_flipbook_leads_ws_book_created
  ON public.flipbook_leads (workspace_id, ebook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_access_grants_ws_book_email
  ON public.access_grants (workspace_id, flipbook_id, lower(email));

DROP TABLE IF EXISTS public.organization_members CASCADE;
DROP TABLE IF EXISTS public.organizations CASCADE;
DROP TABLE IF EXISTS public.api_keys CASCADE;
DROP TABLE IF EXISTS public.webhook_endpoints CASCADE;
DROP TABLE IF EXISTS public.ebook_share_events CASCADE;

DO $$
DECLARE
  tbl text;
  all_public_tables text[];
BEGIN
  SELECT array_agg(tablename) INTO all_public_tables
  FROM pg_tables WHERE schemaname = 'public';

  IF all_public_tables IS NOT NULL THEN
    FOREACH tbl IN ARRAY all_public_tables LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    END LOOP;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;
  END IF;
END $$;

INSERT INTO public.schema_migrations (filename)
VALUES ('020_saas_relations_and_security.sql')
ON CONFLICT (filename) DO NOTHING;

COMMIT;
