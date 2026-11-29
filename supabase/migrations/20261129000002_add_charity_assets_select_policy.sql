-- =============================================================================
-- Migration: Add SELECT policy for charity-assets (required for upsert)
--
-- Logo/banner uploads use `upsert: true`, which requires SELECT + INSERT +
-- UPDATE on storage.objects. The INSERT/UPDATE policies exist, but the SELECT
-- policy was removed by 20260530000004 (to block unauthenticated bucket
-- listing). The upload still failed with HTTP 400 because the upsert's
-- existence check cannot read the row it is about to replace.
--
-- Re-add a SELECT policy scoped to `authenticated` only — this restores the
-- upsert path without re-opening unauthenticated bucket enumeration.
-- =============================================================================

DROP POLICY IF EXISTS "Authenticated users can read charity assets" ON storage.objects;

CREATE POLICY "Authenticated users can read charity assets"
ON storage.objects
FOR SELECT
TO authenticated
USING (bucket_id = 'charity-assets');
