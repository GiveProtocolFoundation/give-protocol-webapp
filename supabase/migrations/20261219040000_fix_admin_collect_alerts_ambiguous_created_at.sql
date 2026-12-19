-- =============================================================================
-- Migration: Fix ambiguous created_at in admin_collect_alerts() (42702)
--
-- Root cause:
--   admin_collect_alerts() has `RETURNS TABLE (..., created_at TIMESTAMPTZ, ...)`
--   in PL/pgSQL, which declares `created_at` as an output variable in function
--   scope. Its 4-branch UNION ALL query ended with an unqualified
--   `ORDER BY created_at ASC`, causing PostgreSQL error 42702:
--   `column reference "created_at" is ambiguous`.
--
-- Fix:
--   Wrap the 4-branch UNION ALL in a subquery aliased `alerts` and qualify
--   `ORDER BY alerts.created_at ASC`. The sanctions branch's DISTINCT ON
--   subquery also referenced `created_at` unqualified (same 42702), so its
--   columns are qualified with the `css` alias.
-- =============================================================================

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
  SELECT * FROM (
    -- Charity management: charities awaiting verification.
    SELECT
      'pending_verification'::TEXT         AS alert_type,
      CASE WHEN COALESCE(cv.created_at, p.created_at) < NOW() - INTERVAL '3 days'
           THEN 'high' ELSE 'medium' END::TEXT AS severity,
      'Pending Charity Verification'::TEXT AS title,
      ('Charity awaiting verification: ' || COALESCE(p.name, 'Unknown charity'))::TEXT AS description,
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
  ) AS alerts
  ORDER BY alerts.created_at ASC;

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
  -- SDN list or could not run because the SDN list was unavailable.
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
      SELECT DISTINCT ON (css.charity_profile_id)
        css.charity_profile_id, css.status, css.created_at
      FROM charity_sanctions_screens css
      WHERE css.status IN ('flagged', 'unavailable')
      ORDER BY css.charity_profile_id, css.created_at DESC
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

REVOKE ALL ON FUNCTION public.admin_collect_alerts() FROM PUBLIC, anon, authenticated;
