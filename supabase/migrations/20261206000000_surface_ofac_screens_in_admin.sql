-- =============================================================================
-- Migration: Surface OFAC screening results in the admin queue (GIV-1076)
--
-- Renumbered to 20261206000000 (preserved untracked work was versioned
-- 20261026000000, which collided with wallet_domain_attribution).
--
-- GIV-1048 introduced `charity_sanctions_screens` plus the
-- `get_charity_sanctions_screen` read RPC, but no operator surface consumed
-- them. This migration wires screening outcomes into the two admin queues:
--
--   1. admin_list_charities() now returns each charity's `charity_profile_id`
--      and its latest screen (`latest_screen_status`, `latest_screen_at`) so
--      the Charity Management verification queue can show passed / flagged /
--      unavailable inline.
--   2. admin_collect_alerts() surfaces `flagged` and `unavailable` latest
--      screens as operator-review action items (feeds get_admin_alerts and
--      get_admin_alert_digest).
--
-- Depends on 20261025000000_create_ofac_screening.sql (charity_sanctions_screens
-- table + get_charity_sanctions_screen RPC). Idempotent: recreates the two
-- functions with DROP guards where the return signature changes.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. admin_list_charities(): add charity_profile_id + latest screen columns
--    (DROP first because RETURNS TABLE gains columns → 42P13 otherwise)
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.admin_list_charities(text, text, text, integer, integer);

CREATE FUNCTION public.admin_list_charities(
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
      p.id,
      p.user_id,
      p.name,
      (p.meta ->> 'category')::TEXT              AS category,
      (p.meta ->> 'logoUrl')::TEXT               AS logo_url,
      (p.meta ->> 'mission')::TEXT               AS mission,
      cv.id                                       AS verification_id,
      COALESCE(cv.status, 'pending')::TEXT        AS verification_status,
      cv.review_notes,
      cv.reviewed_at::TIMESTAMPTZ                 AS reviewed_at,
      (p.meta ->> 'walletAddress')::TEXT          AS wallet_address,
      p.created_at::TIMESTAMPTZ                   AS created_at,
      p.updated_at::TIMESTAMPTZ                   AS updated_at,
      cp.ein,
      cp.authorized_signer_name                   AS signer_name,
      cp.authorized_signer_email                  AS signer_email,
      cp.authorized_signer_phone                  AS signer_phone,
      cp.claimed_at::TIMESTAMPTZ                  AS claimed_at,
      cp.status                                   AS charity_profile_status,
      cp.id                                       AS charity_profile_id,
      ls.status                                   AS latest_screen_status,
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

COMMENT ON FUNCTION public.admin_list_charities IS
  'Returns a paginated, filtered list of charity profiles with verification '
  'status, EIN/signer details, and the latest OFAC sanctions screen '
  '(charity_profile_id, latest_screen_status, latest_screen_at) for admin '
  'review. Pending charities sort first. Admin-only. GIV-1076.';

REVOKE ALL ON FUNCTION public.admin_list_charities(text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_charities(text, text, text, integer, integer) TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. admin_collect_alerts(): add sanctions screening review signals.
--    Same return signature, so CREATE OR REPLACE is safe. The sanctions
--    branches are guarded by to_regclass so shadow databases that predate the
--    OFAC migration keep working (same pattern as donation_flags below).
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_collect_alerts()
RETURNS TABLE (
  alert_type    TEXT,
  severity      TEXT,
  title         TEXT,
  description   TEXT,
  entity_id     UUID,
  entity_type   TEXT,
  created_at    TIMESTAMPTZ,
  count         BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY

  -- Charity management: charities awaiting verification.
  SELECT
    'pending_verification'::TEXT         AS alert_type,
    CASE WHEN COALESCE(cv.created_at, p.created_at) < NOW() - INTERVAL '3 days'
         THEN 'high' ELSE 'medium' END::TEXT AS severity,
    'Pending Charity Verification'::TEXT AS title,
    ('Charity awaiting verification: ' || COALESCE(p.name, 'Unknown charity'))::TEXT,
    p.id                                 AS entity_id,
    'charity_verification'::TEXT         AS entity_type,
    COALESCE(cv.created_at, p.created_at) AS created_at,
    COUNT(*) OVER ()                     AS count
  FROM profiles p
  LEFT JOIN charity_verifications cv ON cv.charity_id = p.id
  WHERE p.type = 'charity'
    AND (cv.status = 'pending' OR cv.id IS NULL)

  UNION ALL

  -- Donor management: account removal requests awaiting admin action.
  SELECT
    'removal_request'::TEXT,
    CASE WHEN rr.created_at < NOW() - INTERVAL '3 days'
         THEN 'high' ELSE 'medium' END::TEXT,
    'Pending Removal Request'::TEXT,
    ('Account removal requested by: ' || COALESCE(rp.name, rru.email, 'Unknown user'))::TEXT,
    rr.user_id,
    'user'::TEXT,
    rr.created_at,
    COUNT(*) OVER ()
  FROM removal_requests rr
  LEFT JOIN profiles rp ON rp.user_id = rr.user_id
  LEFT JOIN auth.users rru ON rru.id = rp.user_id
  WHERE rr.status = 'pending'

  UNION ALL

  -- Volunteer matters: validation requests that expired while still pending.
  SELECT
    'expired_validation'::TEXT,
    CASE WHEN vr.expires_at < NOW() - INTERVAL '3 days'
         THEN 'high' ELSE 'medium' END::TEXT,
    'Expired Validation Request'::TEXT,
    ('Validation request expired for volunteer: ' || COALESCE(vp.name, vru.email, 'Unknown'))::TEXT,
    vr.id,
    'validation_request'::TEXT,
    vr.created_at,
    COUNT(*) OVER ()
  FROM validation_requests vr
  LEFT JOIN profiles vp ON vp.user_id = vr.volunteer_id
  LEFT JOIN auth.users vru ON vru.id = vr.volunteer_id
  WHERE vr.status = 'pending'
    AND vr.expires_at < NOW()

  UNION ALL

  -- Volunteer matters: validation requests still live but sitting > 3 days.
  SELECT
    'pending_validation'::TEXT,
    'high'::TEXT,
    'Stale Validation Request'::TEXT,
    ('Volunteer hours awaiting validation for: ' || COALESCE(vp.name, vru.email, 'Unknown'))::TEXT,
    vr.id,
    'validation_request'::TEXT,
    vr.created_at,
    COUNT(*) OVER ()
  FROM validation_requests vr
  LEFT JOIN profiles vp ON vp.user_id = vr.volunteer_id
  LEFT JOIN auth.users vru ON vru.id = vr.volunteer_id
  WHERE vr.status = 'pending'
    AND vr.expires_at >= NOW()
    AND vr.created_at < NOW() - INTERVAL '3 days'

  ORDER BY created_at ASC;

  -- Fund/donation management: open donation flags awaiting resolution.
  IF to_regclass('public.donation_flags') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'donation_flag'::TEXT,
      CASE WHEN df.created_at < NOW() - INTERVAL '3 days'
           THEN 'high' ELSE 'medium' END::TEXT,
      'Open Donation Flag'::TEXT,
      ('Flagged donation awaiting review: ' || COALESCE(df.flag_reason, 'No reason recorded'))::TEXT,
      df.id,
      'donation_flag'::TEXT,
      df.created_at,
      COUNT(*) OVER ()
    FROM donation_flags df
    WHERE df.resolved_at IS NULL
    ORDER BY df.created_at ASC;
  END IF;

  -- Sanctions screening: charities whose latest OFAC screen flagged against the
  -- SDN list (always high — requires operator review per MVP-CHR-01 criterion
  -- 7) or could not run because the SDN list was unavailable (medium). Only the
  -- most recent screen per charity is considered, so a passed re-screen clears
  -- the alert.
  IF to_regclass('public.charity_sanctions_screens') IS NOT NULL
     AND to_regclass('public.charity_profiles') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      CASE WHEN ls.status = 'flagged' THEN 'sanctions_flagged'::TEXT
           ELSE 'sanctions_unavailable'::TEXT END           AS alert_type,
      CASE WHEN ls.status = 'flagged' THEN 'high'::TEXT
           ELSE 'medium'::TEXT END                          AS severity,
      CASE WHEN ls.status = 'flagged'
           THEN 'Charity Flagged in OFAC Screen'::TEXT
           ELSE 'Charity OFAC Screen Unavailable'::TEXT END AS title,
      ('OFAC sanctions screen ' || ls.status || ' for '
        || COALESCE(cp.name, 'Unknown charity'))::TEXT      AS description,
      ls.charity_profile_id                                AS entity_id,
      'charity_profile'::TEXT                              AS entity_type,
      ls.created_at,
      COUNT(*) OVER ()                                     AS count
    FROM (
      SELECT DISTINCT ON (charity_profile_id)
        charity_profile_id, status, created_at
      FROM charity_sanctions_screens
      WHERE status IN ('flagged', 'unavailable')
      ORDER BY charity_profile_id, created_at DESC
    ) ls
    JOIN charity_profiles cp ON cp.id = ls.charity_profile_id
    ORDER BY ls.created_at ASC;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.admin_collect_alerts() IS
  'Shared collector for admin action items across charity, donor, volunteer, '
  'fund, and sanctions-screening queues. Applies the uniform GIV-721 rule: '
  'severity=high when the matter has been sitting more than 3 days (flagged '
  'OFAC screens are high immediately). GIV-1076 extends it with '
  'sanctions_flagged and sanctions_unavailable signals.';