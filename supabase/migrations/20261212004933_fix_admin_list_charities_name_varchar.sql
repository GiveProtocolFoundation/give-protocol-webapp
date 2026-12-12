-- =============================================================================
-- Fix admin_list_charities 42804 ("structure of query does not match function
-- result type") on /admin/charities.
--
-- Root cause: profiles.name is VARCHAR(255) (20251230000000), but the function
-- declares `name TEXT` and selected `p.name` without a cast. PL/pgSQL RETURN
-- QUERY does not coerce varchar to text, so every call fails with:
--   Returned type character varying(255) does not match expected type text
--   in column 3.
--
-- Fix: same body as 20261206000000_surface_ofac_screens_in_admin.sql, with
-- every projected column cast explicitly to its declared type so future
-- column retypes cannot reintroduce 42804. Signature is unchanged, so
-- CREATE OR REPLACE keeps existing grants.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.admin_list_charities(
  p_status        TEXT        DEFAULT NULL,
  p_category      TEXT        DEFAULT NULL,
  p_search        TEXT        DEFAULT NULL,
  p_page          INT         DEFAULT 1,
  p_limit         INT         DEFAULT 50
)
RETURNS TABLE (
  id                    UUID,
  user_id               UUID,
  name                  TEXT,
  category              TEXT,
  logo_url              TEXT,
  mission               TEXT,
  verification_id       UUID,
  verification_status   TEXT,
  review_notes          TEXT,
  reviewed_at           TIMESTAMPTZ,
  wallet_address        TEXT,
  created_at            TIMESTAMPTZ,
  updated_at            TIMESTAMPTZ,
  total_count           BIGINT,
  ein                   TEXT,
  signer_name           TEXT,
  signer_email          TEXT,
  signer_phone          TEXT,
  claimed_at            TIMESTAMPTZ,
  charity_profile_status TEXT,
  charity_profile_id    UUID,
  latest_screen_status  TEXT,
  latest_screen_at      TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_offset INT;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  IF p_page < 1 THEN p_page := 1; END IF;
  IF p_limit < 1 OR p_limit > 200 THEN p_limit := 50; END IF;
  v_offset := (p_page - 1) * p_limit;

  RETURN QUERY
  WITH filtered AS (
    SELECT
      p.id::UUID                                  AS id,
      p.user_id::UUID                             AS user_id,
      p.name::TEXT                                AS name,
      (p.meta ->> 'category')::TEXT              AS category,
      (p.meta ->> 'logoUrl')::TEXT               AS logo_url,
      (p.meta ->> 'mission')::TEXT               AS mission,
      cv.id::UUID                                 AS verification_id,
      COALESCE(cv.status, 'pending')::TEXT        AS verification_status,
      cv.review_notes::TEXT                       AS review_notes,
      cv.reviewed_at::TIMESTAMPTZ                 AS reviewed_at,
      (p.meta ->> 'walletAddress')::TEXT          AS wallet_address,
      p.created_at::TIMESTAMPTZ                   AS created_at,
      p.updated_at::TIMESTAMPTZ                   AS updated_at,
      cp.ein::TEXT                                AS ein,
      cp.authorized_signer_name::TEXT             AS signer_name,
      cp.authorized_signer_email::TEXT            AS signer_email,
      cp.authorized_signer_phone::TEXT            AS signer_phone,
      cp.claimed_at::TIMESTAMPTZ                  AS claimed_at,
      cp.status::TEXT                             AS charity_profile_status,
      cp.id::UUID                                 AS charity_profile_id,
      ls.status::TEXT                             AS latest_screen_status,
      ls.created_at::TIMESTAMPTZ                  AS latest_screen_at
    FROM profiles p
    LEFT JOIN charity_verifications cv ON cv.charity_id = p.id
    LEFT JOIN charity_profiles cp ON cp.claimed_by = p.user_id
    LEFT JOIN LATERAL (
      SELECT css.status, css.created_at
      FROM charity_sanctions_screens css
      WHERE css.charity_profile_id = cp.id
      ORDER BY css.created_at DESC
      LIMIT 1
    ) ls ON true
    WHERE p.type = 'charity'
      AND (p_status   IS NULL OR COALESCE(cv.status, 'pending') = p_status)
      AND (p_category IS NULL OR (p.meta ->> 'category') = p_category)
      AND (p_search   IS NULL OR p.name ILIKE '%' || p_search || '%'
           OR cp.ein ILIKE '%' || p_search || '%')
  )
  SELECT
    f.id,
    f.user_id,
    f.name,
    f.category,
    f.logo_url,
    f.mission,
    f.verification_id,
    f.verification_status,
    f.review_notes,
    f.reviewed_at,
    f.wallet_address,
    f.created_at,
    f.updated_at,
    (SELECT COUNT(*) FROM filtered)::BIGINT AS total_count,
    f.ein,
    f.signer_name,
    f.signer_email,
    f.signer_phone,
    f.claimed_at,
    f.charity_profile_status,
    f.charity_profile_id,
    f.latest_screen_status,
    f.latest_screen_at
  FROM filtered f
  ORDER BY
    CASE f.verification_status
      WHEN 'pending'   THEN 1
      WHEN 'verified'  THEN 2
      WHEN 'approved'  THEN 2
      WHEN 'suspended' THEN 3
      WHEN 'rejected'  THEN 4
      ELSE 5
    END,
    f.created_at DESC
  LIMIT p_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_charities(text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_charities(text, text, text, integer, integer) TO authenticated, service_role;
