CREATE TABLE IF NOT EXISTS public.analytics_daily_rollups (
  org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  flipbook_id uuid NOT NULL REFERENCES public.flipbooks(id) ON DELETE CASCADE,
  day date NOT NULL,
  page_number integer NOT NULL DEFAULT 0,
  views bigint NOT NULL DEFAULT 0,
  hotspot_clicks bigint NOT NULL DEFAULT 0,
  total_dwell_ms bigint NOT NULL DEFAULT 0,
  desktop_views bigint NOT NULL DEFAULT 0,
  mobile_views bigint NOT NULL DEFAULT 0,
  tablet_views bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (flipbook_id, day, page_number)
);

ALTER TABLE public.analytics_daily_rollups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "analytics_rollups_owner_or_org_select" ON public.analytics_daily_rollups;
CREATE POLICY "analytics_rollups_owner_or_org_select" ON public.analytics_daily_rollups
  FOR SELECT USING (
    (org_id IS NOT NULL AND public.is_org_member(org_id, ARRAY['admin', 'editor']))
    OR EXISTS (
      SELECT 1 FROM public.flipbooks f
      WHERE f.id = analytics_daily_rollups.flipbook_id AND f.user_id = (auth.jwt()->>'sub')
    )
  );

CREATE OR REPLACE FUNCTION public.upsert_analytics_rollups(rows jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item jsonb;
BEGIN
  FOR item IN SELECT * FROM jsonb_array_elements(rows)
  LOOP
    INSERT INTO public.analytics_daily_rollups (
      org_id, flipbook_id, day, page_number, views, hotspot_clicks,
      total_dwell_ms, desktop_views, mobile_views, tablet_views, updated_at
    )
    VALUES (
      NULLIF(item->>'org_id', '')::uuid,
      (item->>'flipbook_id')::uuid,
      (item->>'day')::date,
      COALESCE((item->>'page_number')::integer, 0),
      COALESCE((item->>'views')::bigint, 0),
      COALESCE((item->>'hotspot_clicks')::bigint, 0),
      COALESCE((item->>'total_dwell_ms')::bigint, 0),
      COALESCE((item->>'desktop_views')::bigint, 0),
      COALESCE((item->>'mobile_views')::bigint, 0),
      COALESCE((item->>'tablet_views')::bigint, 0),
      now()
    )
    ON CONFLICT (flipbook_id, day, page_number) DO UPDATE SET
      views = analytics_daily_rollups.views + EXCLUDED.views,
      hotspot_clicks = analytics_daily_rollups.hotspot_clicks + EXCLUDED.hotspot_clicks,
      total_dwell_ms = analytics_daily_rollups.total_dwell_ms + EXCLUDED.total_dwell_ms,
      desktop_views = analytics_daily_rollups.desktop_views + EXCLUDED.desktop_views,
      mobile_views = analytics_daily_rollups.mobile_views + EXCLUDED.mobile_views,
      tablet_views = analytics_daily_rollups.tablet_views + EXCLUDED.tablet_views,
      updated_at = now();
  END LOOP;
END;
$$;
