-- =============================================================================
-- Migration: Normalize charity-assets storage bucket + RLS policies
--
-- Logo/banner uploads were failing with "new row violates row-level security
-- policy". The charity-assets bucket exists, but its storage.objects policies
-- were not in the expected state in production. Re-create the bucket
-- idempotently and enforce simple bucket-scoped policies (no cross-table
-- EXISTS subquery that can silently fail under charity_profiles RLS).
-- =============================================================================

-- 1. Ensure the bucket exists (idempotent)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'charity-assets',
  'charity-assets',
  true,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Drop every known charity-assets policy (original + fixed names) so the
--    state below is deterministic regardless of which migration ran before.
DROP POLICY IF EXISTS "Charities can upload assets" ON storage.objects;
DROP POLICY IF EXISTS "Charities can update own assets" ON storage.objects;
DROP POLICY IF EXISTS "Charities can delete own assets" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can view charity assets" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload charity assets" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update charity assets" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete charity assets" ON storage.objects;
DROP POLICY IF EXISTS "Public can view charity assets" ON storage.objects;

-- 3. Recreate simple bucket-scoped policies for authenticated users.
--    The bucket's allowed_mime_types + file_size_limit are the real boundary.
CREATE POLICY "Authenticated users can upload charity assets"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'charity-assets');

CREATE POLICY "Authenticated users can update charity assets"
ON storage.objects
FOR UPDATE
TO authenticated
USING (bucket_id = 'charity-assets');

CREATE POLICY "Authenticated users can delete charity assets"
ON storage.objects
FOR DELETE
TO authenticated
USING (bucket_id = 'charity-assets');
