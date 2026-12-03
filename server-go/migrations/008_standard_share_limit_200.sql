-- Update Standard plan daily share quota to 200 shares / UTC day
BEGIN;

UPDATE public.plans
SET daily_share_limit = 200
WHERE slug = 'standard';

COMMIT;
