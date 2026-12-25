-- =============================================================================
-- PayPal migration, PR 1.3 (C): show stuck payments to the admins
--
-- admin_collect_alerts is that of 20261219040000 plus the last query. Alerts
-- name no donor.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fiat_payment_alerts()
RETURNS TABLE (
  alert_type  TEXT,
  severity    TEXT,
  title       TEXT,
  description TEXT,
  entity_id   UUID,
  entity_type TEXT,
  created_at  TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- A person must decide the outcome. Once resolved, shown for two weeks.
  SELECT 'dispute_review', 'high', 'Payment Dispute Needs Review',
         'Dispute ' || d.processor_dispute_id || ': ' || d.review_note,
         d.id, 'fiat_dispute', d.opened_at
  FROM public.fiat_disputes d
  WHERE d.review_note IS NOT NULL
    AND (d.status IN ('open', 'under_review') OR d.updated_at > now() - INTERVAL '14 days')

  UNION ALL

  -- PayPal refused or could not finish a refund, and nothing replaced it.
  SELECT 'refund_failed', 'high', 'Refund Failed',
         'Refund ' || fr.id || ' failed; the donor has not been refunded',
         fr.id, 'fiat_refund', fr.created_at
  FROM public.fiat_refunds fr
  WHERE fr.status = 'failed'
    AND fr.updated_at > now() - INTERVAL '14 days'
    AND NOT EXISTS (
      SELECT 1 FROM public.fiat_refunds later
      WHERE later.donation_id = fr.donation_id
        AND later.created_at > fr.created_at
        AND later.status IN ('processing', 'completed')
    )

  UNION ALL

  -- No answer from the processor, or a bank refund that takes too long.
  SELECT 'refund_stuck', 'high', 'Refund Not Confirmed',
         'Refund ' || fr.id || ' is still ' || fr.status,
         fr.id, 'fiat_refund', fr.created_at
  FROM public.fiat_refunds fr
  WHERE (fr.status IN ('approved', 'processing') AND COALESCE(fr.processor_refund_id, '') = ''
         AND fr.updated_at < now() - INTERVAL '1 hour')
     OR (fr.status = 'processing' AND fr.updated_at < now() - INTERVAL '7 days')
     OR (fr.status = 'completed' AND fr.finalized_at IS NULL AND fr.updated_at < now() - INTERVAL '1 hour')

  UNION ALL

  -- The donor may have been charged without a gift record or receipt.
  SELECT 'payment_unrecorded', 'high', 'Payment Not Recorded',
         'Checkout ' || cs.id || ' (PayPal order ' || COALESCE(cs.paypal_order_id, 'unknown')
           || ') is still ' || cs.state,
         cs.id, 'checkout_session', cs.created_at
  FROM public.checkout_sessions cs
  WHERE cs.provider = 'paypal'
    AND ((cs.state IN ('capturing', 'captured') AND cs.created_at < now() - INTERVAL '1 day')
      OR (cs.state = 'pending' AND cs.created_at < now() - INTERVAL '10 days'))

  UNION ALL

  SELECT 'paypal_event_failed', 'high', 'PayPal Event Not Applied',
         e.event_type || ' event ' || e.event_id || ' was not applied after ' || e.attempts || ' attempts',
         NULL::UUID, 'paypal_event', e.received_at
  FROM public.paypal_webhook_events e
  WHERE e.status <> 'processed'
    AND e.received_at < now() - INTERVAL '1 hour';
$$;

REVOKE ALL ON FUNCTION public.fiat_payment_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiat_payment_alerts() TO service_role;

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

  -- Card payments that need a person.
  RETURN QUERY
  SELECT pa.alert_type, pa.severity, pa.title, pa.description, pa.entity_id,
         pa.entity_type, pa.created_at, COUNT(*) OVER (PARTITION BY pa.alert_type)
  FROM public.fiat_payment_alerts() pa
  ORDER BY pa.created_at ASC;
END;
$$;
