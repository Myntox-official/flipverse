INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'flipbooks',
  'flipbooks',
  false,
  104857600,
  ARRAY['application/pdf']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 104857600,
    allowed_mime_types = ARRAY['application/pdf']::text[];

DROP POLICY IF EXISTS "storage_flipbooks_owner_read" ON storage.objects;
CREATE POLICY "storage_flipbooks_owner_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'flipbooks'
    AND (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

DROP POLICY IF EXISTS "storage_flipbooks_owner_delete" ON storage.objects;
CREATE POLICY "storage_flipbooks_owner_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'flipbooks'
    AND (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );
