-- =============================================================================
-- PayPal migration, PR 1.1: report card gifts in USD
--
-- Admin reports divided every amount by 100 and labelled it USD, so a gift of
-- EUR 50 counted as $50 and one of JPY 3,000 as $30. They now use the settled
-- USD amount (fiat_usd_cents). A gift with no USD amount is still listed and
-- counted, with an empty USD value.
--
-- admin_list_donations also returns the processor. It and admin_list_donors
-- failed with "structure of query does not match function result type" as soon as
-- there was a row to return, because names and emails are varchar; both now cast
-- to text.
--
-- The rest of each function is unchanged from production. admin_donation_summary
-- had been corrected there without a migration (text casts and default dates);
-- this brings the repository in line.
-- =============================================================================

-- The return type changes, so this one is dropped and created again.
DROP FUNCTION IF EXISTS public.admin_list_donations(
  TEXT, UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, NUMERIC, BOOLEAN, INT, INT
);

CREATE FUNCTION public.admin_list_donations(
  p_payment_method TEXT        DEFAULT NULL,
  p_charity_id     UUID        DEFAULT NULL,
  p_donor_user_id  UUID        DEFAULT NULL,
  p_search         TEXT        DEFAULT NULL,
  p_date_from      TIMESTAMPTZ DEFAULT NULL,
  p_date_to        TIMESTAMPTZ DEFAULT NULL,
  p_min_amount_usd NUMERIC     DEFAULT NULL,
  p_max_amount_usd NUMERIC     DEFAULT NULL,
  p_flagged        BOOLEAN     DEFAULT NULL,
  p_page           INT         DEFAULT 1,
  p_limit          INT         DEFAULT 50
)
RETURNS TABLE (
  id                 UUID,
  payment_method     TEXT,
  amount             NUMERIC,
  amount_usd         NUMERIC,
  currency           TEXT,
  charity_id         UUID,
  charity_name       TEXT,
  donor_user_id      UUID,
  donor_email        TEXT,
  donor_display_name TEXT,
  tx_hash            TEXT,
  processor_id       TEXT,
  status             TEXT,
  is_flagged         BOOLEAN,
  open_flag_count    BIGINT,
  created_at         TIMESTAMPTZ,
  total_count        BIGINT,
  processor          TEXT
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
  WITH unified AS (
    -- On-chain / legacy donations. amount is USD by platform convention.
    SELECT
      d.id,
      'crypto'::TEXT               AS payment_method,
      d.amount::NUMERIC            AS amount,
      d.amount::NUMERIC            AS amount_usd,
      NULL::TEXT                   AS currency,
      d.charity_id,
      d.donor_id                   AS donor_user_id,
      d.tx_hash                    AS tx_hash,
      NULL::TEXT                   AS processor_id,
      'completed'::TEXT            AS status,
      d.created_at::TIMESTAMPTZ    AS created_at,
      NULL::TEXT                   AS processor
    FROM donations d
    UNION ALL
    SELECT
      fd.id,
      'fiat'::TEXT                 AS payment_method,
      fd.amount_cents::NUMERIC     AS amount,
      (fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) / 100) AS amount_usd,
      fd.currency,
      fd.charity_id,
      fd.donor_id                  AS donor_user_id,
      NULL::TEXT                   AS tx_hash,
      fd.transaction_id            AS processor_id,
      fd.status,
      fd.created_at::TIMESTAMPTZ   AS created_at,
      fd.processor
    FROM fiat_donations fd
  ),
  enriched AS (
    SELECT
      u.id,
      u.payment_method,
      u.amount,
      u.amount_usd,
      u.currency,
      u.charity_id,
      COALESCE(chp.name::TEXT, chpf.name)    AS charity_name,
      u.donor_user_id,
      au.email::TEXT                          AS donor_email,
      dp.name::TEXT                           AS donor_display_name,
      u.tx_hash,
      u.processor_id,
      u.status,
      COALESCE(fl.open_count, 0)::BIGINT      AS open_flag_count,
      (COALESCE(fl.open_count, 0) > 0)        AS is_flagged,
      u.created_at,
      u.processor
    FROM unified u
    LEFT JOIN profiles chp ON chp.id = u.charity_id
    LEFT JOIN charity_profiles chpf ON chpf.id = u.charity_id
    LEFT JOIN profiles dp ON dp.id = u.donor_user_id
    LEFT JOIN auth.users au ON au.id = u.donor_user_id
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS open_count
      FROM donation_flags f
      WHERE f.donation_id = u.id AND f.resolved_at IS NULL
    ) fl ON TRUE
  ),
  filtered AS (
    SELECT * FROM enriched e
    WHERE (p_payment_method IS NULL OR e.payment_method = p_payment_method)
      AND (p_charity_id     IS NULL OR e.charity_id = p_charity_id)
      AND (p_donor_user_id  IS NULL OR e.donor_user_id = p_donor_user_id)
      AND (p_date_from      IS NULL OR e.created_at >= p_date_from)
      AND (p_date_to        IS NULL OR e.created_at <= p_date_to)
      AND (p_min_amount_usd IS NULL OR e.amount_usd >= p_min_amount_usd)
      AND (p_max_amount_usd IS NULL OR e.amount_usd <= p_max_amount_usd)
      AND (p_flagged        IS NULL OR e.is_flagged = p_flagged)
      AND (p_search         IS NULL
           OR e.charity_name ILIKE '%' || p_search || '%'
           OR e.donor_email ILIKE '%' || p_search || '%'
           OR e.donor_display_name ILIKE '%' || p_search || '%'
           OR e.processor_id ILIKE '%' || p_search || '%')
  )
  SELECT
    f.id,
    f.payment_method,
    f.amount,
    f.amount_usd,
    f.currency,
    f.charity_id,
    f.charity_name,
    f.donor_user_id,
    f.donor_email,
    f.donor_display_name,
    f.tx_hash,
    f.processor_id,
    f.status,
    f.is_flagged,
    f.open_flag_count,
    f.created_at,
    (SELECT COUNT(*) FROM filtered)::BIGINT AS total_count,
    f.processor
  FROM filtered f
  ORDER BY f.created_at DESC
  LIMIT p_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_donations(
  TEXT, UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, NUMERIC, BOOLEAN, INT, INT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_donations(
  TEXT, UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, NUMERIC, BOOLEAN, INT, INT
) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_donation_summary(
  p_date_from TIMESTAMPTZ DEFAULT (now() - INTERVAL '30 days'),
  p_date_to   TIMESTAMPTZ DEFAULT now(),
  p_group_by  TEXT        DEFAULT 'day'
)
RETURNS TABLE (
  group_key        TEXT,
  payment_method   TEXT,
  total_amount_usd NUMERIC,
  donation_count   BIGINT,
  charity_id       UUID,
  charity_name     TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  RETURN QUERY
  WITH unified AS (
    SELECT
      'crypto'::TEXT AS payment_method,
      d.amount::NUMERIC AS amount_usd,
      d.charity_id,
      d.created_at::TIMESTAMPTZ AS created_at
    FROM donations d
    UNION ALL
    SELECT
      'fiat'::TEXT,
      fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) / 100,
      fd.charity_id,
      fd.created_at::TIMESTAMPTZ
    FROM fiat_donations fd
    WHERE fd.status = 'completed'
  ),
  in_range AS (
    SELECT *
    FROM unified u
    WHERE u.created_at >= p_date_from AND u.created_at <= p_date_to
  )
  SELECT
    (
      CASE p_group_by
        WHEN 'charity' THEN COALESCE(p.name::TEXT, cp.name::TEXT, r.charity_id::TEXT)
        WHEN 'day' THEN to_char(r.created_at, 'YYYY-MM-DD')
        WHEN 'week' THEN to_char(date_trunc('week', r.created_at), 'YYYY-MM-DD')
        WHEN 'month' THEN to_char(r.created_at, 'YYYY-MM')
        WHEN 'payment_method' THEN r.payment_method
      END
    )::TEXT AS group_key,
    r.payment_method::TEXT AS payment_method,
    COALESCE(SUM(r.amount_usd), 0)::NUMERIC AS total_amount_usd,
    COUNT(*)::BIGINT AS donation_count,
    CASE WHEN p_group_by = 'charity' THEN r.charity_id ELSE NULL END AS charity_id,
    CASE WHEN p_group_by = 'charity' THEN COALESCE(p.name::TEXT, cp.name::TEXT) ELSE NULL END::TEXT AS charity_name
  FROM in_range r
  LEFT JOIN profiles p ON p.id = r.charity_id
  LEFT JOIN charity_profiles cp ON cp.id = r.charity_id
  GROUP BY
    1,
    r.payment_method,
    CASE WHEN p_group_by = 'charity' THEN r.charity_id ELSE NULL END,
    CASE WHEN p_group_by = 'charity' THEN COALESCE(p.name::TEXT, cp.name::TEXT) ELSE NULL END
  ORDER BY 1, r.payment_method;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_donor_activity_report(
  p_date_from TIMESTAMPTZ,
  p_date_to   TIMESTAMPTZ
)
RETURNS TABLE (
  period            TEXT,
  new_donors        BIGINT,
  active_donors     BIGINT,
  dormant_donors    BIGINT,
  avg_donation_usd  NUMERIC,
  repeat_donor_rate NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  RETURN QUERY
  WITH unified AS (
    SELECT d.donor_id, d.amount::NUMERIC AS amount_usd, d.created_at::TIMESTAMPTZ AS created_at
    FROM donations d
    UNION ALL
    SELECT fd.donor_id, fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) / 100, fd.created_at::TIMESTAMPTZ
    FROM fiat_donations fd
    WHERE fd.status = 'completed'
  ),
  months AS (
    SELECT month_start FROM generate_series(
      date_trunc('month', p_date_from),
      date_trunc('month', p_date_to),
      INTERVAL '1 month'
    ) AS g(month_start)
  ),
  per_month AS (
    SELECT
      m.month_start,
      (SELECT COUNT(*) FROM profiles p
        WHERE p.type = 'donor'
          AND p.created_at >= m.month_start
          AND p.created_at < m.month_start + INTERVAL '1 month')::BIGINT AS new_donors,
      (SELECT COUNT(DISTINCT u.donor_id) FROM unified u
        WHERE u.created_at >= m.month_start
          AND u.created_at < m.month_start + INTERVAL '1 month')::BIGINT AS active_donors,
      (SELECT COUNT(DISTINCT prior.donor_id) FROM unified prior
        WHERE prior.created_at < m.month_start
          AND prior.donor_id NOT IN (
            SELECT u2.donor_id FROM unified u2
            WHERE u2.created_at >= m.month_start
              AND u2.created_at < m.month_start + INTERVAL '1 month'
              AND u2.donor_id IS NOT NULL
          )
          AND prior.donor_id IS NOT NULL)::BIGINT AS dormant_donors,
      (SELECT COALESCE(AVG(u.amount_usd), 0) FROM unified u
        WHERE u.created_at >= m.month_start
          AND u.created_at < m.month_start + INTERVAL '1 month')::NUMERIC AS avg_donation_usd,
      (SELECT COUNT(*) FROM (
          SELECT u.donor_id FROM unified u
          WHERE u.created_at >= m.month_start
            AND u.created_at < m.month_start + INTERVAL '1 month'
            AND u.donor_id IS NOT NULL
          GROUP BY u.donor_id
          HAVING COUNT(*) > 1
        ) rep)::BIGINT AS repeat_donors
    FROM months m
  )
  SELECT
    to_char(pm.month_start, 'YYYY-MM') AS period,
    pm.new_donors,
    pm.active_donors,
    pm.dormant_donors,
    ROUND(pm.avg_donation_usd, 2) AS avg_donation_usd,
    CASE WHEN pm.active_donors > 0
      THEN ROUND(pm.repeat_donors::NUMERIC / pm.active_donors, 4)
      ELSE 0 END AS repeat_donor_rate
  FROM per_month pm
  ORDER BY pm.month_start;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result            JSONB;
  v_total_donors      BIGINT;
  v_total_charities   BIGINT;
  v_verified_charities BIGINT;
  v_pending_charities  BIGINT;
  v_total_volunteers  BIGINT;
  v_crypto_volume_usd NUMERIC;
  v_fiat_volume_usd   NUMERIC;
  v_total_volume_usd  NUMERIC;
  v_donations_7d      BIGINT;
  v_donations_30d     BIGINT;
  v_registrations_7d  BIGINT;
  v_registrations_30d BIGINT;
BEGIN
  -- Admin guard: JWT metadata first, profiles table fallback
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*) INTO v_total_donors
  FROM profiles WHERE type = 'donor';

  SELECT COUNT(*) INTO v_total_charities
  FROM profiles WHERE type = 'charity';

  -- GIV-372 FIX: Count verified from charity_verifications,
  -- but count pending as charities WITHOUT a non-pending verification row
  SELECT COUNT(*) INTO v_verified_charities
  FROM charity_verifications
  WHERE status IN ('verified', 'approved');

  SELECT COUNT(*) INTO v_pending_charities
  FROM profiles p
  LEFT JOIN charity_verifications cv ON cv.charity_id = p.id
  WHERE p.type = 'charity'
    AND (cv.status = 'pending' OR cv.id IS NULL);

  SELECT COUNT(*) INTO v_total_volunteers
  FROM profiles WHERE type = 'volunteer';

  SELECT COALESCE(SUM(amount), 0) INTO v_crypto_volume_usd
  FROM donations;

  SELECT COALESCE(SUM(fiat_usd_cents(amount_cents, currency, settled_gross_minor, settlement_currency)), 0) / 100 INTO v_fiat_volume_usd
  FROM fiat_donations WHERE status = 'completed';

  v_total_volume_usd := v_crypto_volume_usd + v_fiat_volume_usd;

  SELECT COUNT(*) INTO v_donations_7d
  FROM (
    SELECT id FROM donations WHERE created_at >= NOW() - INTERVAL '7 days'
    UNION ALL
    SELECT id FROM fiat_donations WHERE created_at >= NOW() - INTERVAL '7 days' AND status = 'completed'
  ) d;

  SELECT COUNT(*) INTO v_donations_30d
  FROM (
    SELECT id FROM donations WHERE created_at >= NOW() - INTERVAL '30 days'
    UNION ALL
    SELECT id FROM fiat_donations WHERE created_at >= NOW() - INTERVAL '30 days' AND status = 'completed'
  ) d;

  SELECT COUNT(*) INTO v_registrations_7d
  FROM profiles WHERE created_at >= NOW() - INTERVAL '7 days';

  SELECT COUNT(*) INTO v_registrations_30d
  FROM profiles WHERE created_at >= NOW() - INTERVAL '30 days';

  v_result := jsonb_build_object(
    'totalDonors',         v_total_donors,
    'totalCharities',      v_total_charities,
    'verifiedCharities',   v_verified_charities,
    'pendingCharities',    v_pending_charities,
    'totalVolunteers',     v_total_volunteers,
    'cryptoVolumeUsd',     v_crypto_volume_usd,
    'fiatVolumeUsd',       v_fiat_volume_usd,
    'totalVolumeUsd',      v_total_volume_usd,
    'trends', jsonb_build_object(
      'donations7d',       v_donations_7d,
      'donations30d',      v_donations_30d,
      'registrations7d',   v_registrations_7d,
      'registrations30d',  v_registrations_30d
    )
  );

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_platform_health_summary(
  p_period TEXT DEFAULT '30d'
)
RETURNS TABLE (
  metric   TEXT,
  value    NUMERIC,
  trend_7d NUMERIC,
  trend_30d NUMERIC,
  unit     TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_interval INTERVAL;
  v_now      TIMESTAMPTZ := NOW();
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  v_interval := CASE p_period
    WHEN '7d'  THEN INTERVAL '7 days'
    WHEN '90d' THEN INTERVAL '90 days'
    ELSE INTERVAL '30 days'
  END;

  RETURN QUERY

  -- Total Users
  SELECT
    'Total Users'::text,
    (SELECT COUNT(*)::numeric FROM profiles),
    (SELECT COUNT(*)::numeric FROM profiles WHERE created_at >= v_now - INTERVAL '7 days'),
    (SELECT COUNT(*)::numeric FROM profiles WHERE created_at >= v_now - INTERVAL '30 days'),
    'count'::text

  UNION ALL

  -- Active Charities
  SELECT
    'Active Charities'::text,
    (SELECT COUNT(*)::numeric FROM profiles WHERE type = 'charity'),
    (SELECT COUNT(*)::numeric FROM profiles WHERE type = 'charity' AND created_at >= v_now - INTERVAL '7 days'),
    (SELECT COUNT(*)::numeric FROM profiles WHERE type = 'charity' AND created_at >= v_now - INTERVAL '30 days'),
    'count'::text

  UNION ALL

  -- Total Donation Volume (USD)
  SELECT
    'Donation Volume'::text,
    (
      SELECT COALESCE(SUM(d.amount), 0) +
             COALESCE((SELECT SUM(fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)) / 100.0 FROM fiat_donations fd WHERE fd.status = 'completed'), 0)
      FROM donations d
    )::numeric,
    (
      SELECT COALESCE(SUM(d.amount), 0) +
             COALESCE((SELECT SUM(fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)) / 100.0 FROM fiat_donations fd WHERE fd.status = 'completed' AND fd.created_at >= v_now - INTERVAL '7 days'), 0)
      FROM donations d
      WHERE d.created_at >= v_now - INTERVAL '7 days'
    )::numeric,
    (
      SELECT COALESCE(SUM(d.amount), 0) +
             COALESCE((SELECT SUM(fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)) / 100.0 FROM fiat_donations fd WHERE fd.status = 'completed' AND fd.created_at >= v_now - INTERVAL '30 days'), 0)
      FROM donations d
      WHERE d.created_at >= v_now - INTERVAL '30 days'
    )::numeric,
    'usd'::text

  UNION ALL

  -- Volunteer Hours Submitted
  SELECT
    'Volunteer Hours'::text,
    (SELECT COALESCE(SUM(avh.hours), 0)::numeric FROM all_volunteer_hours avh),
    (SELECT COALESCE(SUM(avh.hours), 0)::numeric FROM all_volunteer_hours avh WHERE avh.created_at >= v_now - INTERVAL '7 days'),
    (SELECT COALESCE(SUM(avh.hours), 0)::numeric FROM all_volunteer_hours avh WHERE avh.created_at >= v_now - INTERVAL '30 days'),
    'hours'::text

  UNION ALL

  -- Pending Verifications
  SELECT
    'Pending Verifications'::text,
    (SELECT COUNT(*)::numeric FROM charity_verifications WHERE status = 'pending'),
    NULL::numeric,
    NULL::numeric,
    'count'::text

  UNION ALL

  -- Validation Approval Rate
  SELECT
    'Validation Approval Rate'::text,
    CASE
      WHEN (SELECT COUNT(*) FROM validation_requests WHERE status IN ('approved', 'rejected')) = 0 THEN 0
      ELSE (
        SELECT (COUNT(*) FILTER (WHERE status = 'approved'))::numeric /
               NULLIF(COUNT(*) FILTER (WHERE status IN ('approved', 'rejected')), 0)::numeric
        FROM validation_requests
      )
    END,
    NULL::numeric,
    NULL::numeric,
    'ratio'::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_donors(
  p_status        TEXT        DEFAULT NULL,
  p_auth_method   TEXT        DEFAULT NULL,
  p_search        TEXT        DEFAULT NULL,
  p_date_from     TIMESTAMPTZ DEFAULT NULL,
  p_date_to       TIMESTAMPTZ DEFAULT NULL,
  p_min_donated   NUMERIC     DEFAULT NULL,
  p_page          INT         DEFAULT 1,
  p_limit         INT         DEFAULT 50
)
RETURNS TABLE (
  user_id             UUID,
  email               TEXT,
  display_name        TEXT,
  wallet_address      TEXT,
  primary_auth_method TEXT,
  user_status         TEXT,
  total_crypto_usd    NUMERIC,
  total_fiat_usd      NUMERIC,
  donation_count      BIGINT,
  created_at          TIMESTAMPTZ,
  total_count         BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_offset      INT;
  v_result_count BIGINT;
BEGIN
  -- Guard: only admin users can call this function
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  -- Clamp pagination
  IF p_page < 1 THEN p_page := 1; END IF;
  IF p_limit < 1 OR p_limit > 200 THEN p_limit := 50; END IF;
  v_offset := (p_page - 1) * p_limit;

  RETURN QUERY
  WITH donor_profiles AS (
    SELECT
      p.user_id,
      au.email::TEXT                    AS email,
      p.name::TEXT                      AS display_name,
      ui.wallet_address,
      COALESCE(ui.primary_auth_method, 'email')::TEXT AS primary_auth_method,
      p.user_status,
      p.created_at
    FROM profiles p
    JOIN auth.users au ON au.id = p.user_id
    LEFT JOIN user_identities ui ON ui.user_id = p.user_id
    WHERE p.type = 'donor'
      AND (p_status      IS NULL OR p.user_status = p_status)
      AND (p_auth_method IS NULL OR COALESCE(ui.primary_auth_method, 'email') = p_auth_method)
      AND (p_date_from   IS NULL OR p.created_at >= p_date_from)
      AND (p_date_to     IS NULL OR p.created_at <= p_date_to)
      AND (p_search      IS NULL
           OR au.email ILIKE '%' || p_search || '%'
           OR ui.wallet_address ILIKE '%' || p_search || '%'
           OR p.name ILIKE '%' || p_search || '%')
  ),
  donation_totals AS (
    SELECT
      d.donor_id           AS uid,
      SUM(d.amount)::NUMERIC AS crypto_usd,
      COUNT(*)::BIGINT       AS crypto_count
    FROM donations d
    WHERE d.donor_id IS NOT NULL
    GROUP BY d.donor_id
  ),
  fiat_totals AS (
    SELECT
      fd.donor_id         AS uid,
      SUM(fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)) / 100 AS fiat_usd,
      COUNT(*)::BIGINT                     AS fiat_count
    FROM fiat_donations fd
    WHERE fd.donor_id IS NOT NULL
    GROUP BY fd.donor_id
  ),
  combined AS (
    SELECT
      dp.user_id,
      dp.email,
      dp.display_name,
      dp.wallet_address,
      dp.primary_auth_method,
      dp.user_status,
      COALESCE(dt.crypto_usd, 0)                        AS total_crypto_usd,
      COALESCE(ft.fiat_usd, 0)                          AS total_fiat_usd,
      COALESCE(dt.crypto_count, 0) + COALESCE(ft.fiat_count, 0) AS donation_count,
      dp.created_at
    FROM donor_profiles dp
    LEFT JOIN donation_totals dt ON dt.uid = dp.user_id
    LEFT JOIN fiat_totals     ft ON ft.uid = dp.user_id
    WHERE (p_min_donated IS NULL
           OR (COALESCE(dt.crypto_usd, 0) + COALESCE(ft.fiat_usd, 0)) >= p_min_donated)
  )
  SELECT
    c.user_id,
    c.email,
    c.display_name,
    c.wallet_address,
    c.primary_auth_method,
    c.user_status,
    c.total_crypto_usd,
    c.total_fiat_usd,
    c.donation_count,
    c.created_at,
    (SELECT COUNT(*) FROM combined)::BIGINT AS total_count
  FROM combined c
  ORDER BY c.created_at DESC
  LIMIT p_limit
  OFFSET v_offset;

  -- Audit the PII list access (after query so result_count is available)
  GET DIAGNOSTICS v_result_count = ROW_COUNT;
  PERFORM insert_admin_audit_read_entry(
    'user',
    NULL,
    jsonb_build_object(
      'source', 'admin_list_donors',
      'page', p_page,
      'limit', p_limit,
      'result_count', v_result_count
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_donor_detail(
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  -- Guard: only admin users can call this function
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  -- Audit the single-entity PII access
  PERFORM insert_admin_audit_read_entry(
    'user',
    p_user_id,
    jsonb_build_object('source', 'admin_get_donor_detail')
  );

  SELECT jsonb_build_object(
    'profile', jsonb_build_object(
      'userId',           p.user_id,
      'email',            au.email,
      'displayName',      p.name,
      'userStatus',       p.user_status,
      'createdAt',        p.created_at
    ),
    'identity', jsonb_build_object(
      'walletAddress',     ui.wallet_address,
      'primaryAuthMethod', COALESCE(ui.primary_auth_method, 'email'),
      'walletLinkedAt',    ui.wallet_linked_at
    ),
    'donationSummary', jsonb_build_object(
      'cryptoDonationCount', COALESCE((SELECT COUNT(*) FROM donations d WHERE d.donor_id = p_user_id), 0),
      'cryptoTotalUsd',      COALESCE((SELECT SUM(d.amount) FROM donations d WHERE d.donor_id = p_user_id), 0),
      'fiatDonationCount',   COALESCE((SELECT COUNT(*) FROM fiat_donations fd WHERE fd.donor_id = p_user_id), 0),
      'fiatTotalUsd',        COALESCE((SELECT SUM(fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)) / 100 FROM fiat_donations fd WHERE fd.donor_id = p_user_id), 0)
    ),
    'recentCryptoDonations', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id',         d.id,
        'amount',     d.amount,
        'charityId',  d.charity_id,
        'createdAt',  d.created_at
      ) ORDER BY d.created_at DESC), '[]'::jsonb)
      FROM donations d
      WHERE d.donor_id = p_user_id
      LIMIT 10
    ),
    'recentFiatDonations', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id',          fd.id,
        'amountCents', fd.amount_cents,
        'currency',    fd.currency,
        'charityId',   fd.charity_id,
        'createdAt',   fd.created_at
      ) ORDER BY fd.created_at DESC), '[]'::jsonb)
      FROM fiat_donations fd
      WHERE fd.donor_id = p_user_id
      LIMIT 10
    ),
    'statusHistory', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id',             usa.id,
        'previousStatus', usa.previous_status,
        'newStatus',      usa.new_status,
        'reason',         usa.reason,
        'adminUserId',    usa.admin_user_id,
        'createdAt',      usa.created_at
      ) ORDER BY usa.created_at DESC), '[]'::jsonb)
      FROM user_status_audit usa
      WHERE usa.user_id = p_user_id
      LIMIT 20
    )
  )
  INTO v_result
  FROM profiles p
  JOIN auth.users au ON au.id = p.user_id
  LEFT JOIN user_identities ui ON ui.user_id = p.user_id
  WHERE p.user_id = p_user_id;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_recent_activity(
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id            UUID,
  event_type    TEXT,
  description   TEXT,
  actor_id      UUID,
  actor_name    TEXT,
  entity_id     UUID,
  entity_type   TEXT,
  amount_usd    NUMERIC,
  event_time    TIMESTAMPTZ,
  total_count   BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit  INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_result_count BIGINT;
BEGIN
  -- Admin guard
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH events AS (
    -- Crypto donations
    SELECT
      d.id                                                    AS event_id,
      'donation'::TEXT                                        AS event_type,
      'Crypto donation to ' || COALESCE(cp.name, 'charity')
                                                              AS description,
      d.donor_id                                              AS actor_id,
      COALESCE(dp.name, du.email, 'Unknown donor')::TEXT      AS actor_name,
      d.charity_id                                            AS entity_id,
      'donation'::TEXT                                        AS entity_type,
      d.amount                                                AS amount_usd,
      d.created_at::TIMESTAMPTZ                               AS event_time
    FROM donations d
    LEFT JOIN profiles dp ON dp.id = d.donor_id
    LEFT JOIN auth.users du ON du.id = dp.user_id
    LEFT JOIN profiles cp ON cp.id = d.charity_id

    UNION ALL

    -- Fiat donations
    SELECT
      fd.id,
      'donation'::TEXT,
      'Fiat donation to ' || COALESCE(cp.name, 'charity'),
      fd.donor_id,
      COALESCE(dp.name, fdu.email, 'Unknown donor')::TEXT,
      fd.charity_id,
      'donation'::TEXT,
      fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) / 100,
      fd.created_at::TIMESTAMPTZ
    FROM fiat_donations fd
    LEFT JOIN profiles dp ON dp.id = fd.donor_id
    LEFT JOIN auth.users fdu ON fdu.id = dp.user_id
    LEFT JOIN profiles cp ON cp.id = fd.charity_id
    WHERE fd.status = 'completed'

    UNION ALL

    -- New user registrations
    SELECT
      p.id,
      'registration'::TEXT,
      initcap(p.type) || ' registered: ' || COALESCE(p.name, pu.email, 'Unknown'),
      p.id,
      COALESCE(p.name, pu.email, 'Unknown')::TEXT,
      p.id,
      'user'::TEXT,
      NULL::NUMERIC,
      p.created_at::TIMESTAMPTZ
    FROM profiles p
    LEFT JOIN auth.users pu ON pu.id = p.user_id

    UNION ALL

    -- Charity verification status changes
    SELECT
      cv.id,
      'verification'::TEXT,
      'Charity verification ' || cv.status || ': ' || COALESCE(cp.name, 'charity'),
      cv.charity_id,
      COALESCE(cp.name, 'Unknown charity')::TEXT,
      cv.charity_id,
      'charity_verification'::TEXT,
      NULL::NUMERIC,
      cv.updated_at::TIMESTAMPTZ
    FROM charity_verifications cv
    LEFT JOIN profiles cp ON cp.id = cv.charity_id

    UNION ALL

    -- Volunteer hours submissions
    SELECT
      vh.id,
      'volunteer_hours'::TEXT,
      'Volunteer hours submitted: ' || vh.hours || 'h for ' || COALESCE(op.title, 'opportunity'),
      vh.volunteer_id,
      COALESCE(vp.name, vu.email, 'Unknown volunteer')::TEXT,
      vh.opportunity_id,
      'volunteer_hours'::TEXT,
      NULL::NUMERIC,
      vh.created_at::TIMESTAMPTZ
    FROM volunteer_hours vh
    LEFT JOIN profiles vp ON vp.user_id = vh.volunteer_id
    LEFT JOIN auth.users vu ON vu.id = vp.user_id
    LEFT JOIN volunteer_opportunities op ON op.id = vh.opportunity_id
  ),
  counted AS (
    SELECT *, COUNT(*) OVER () AS total
    FROM events
  )
  SELECT
    c.event_id,
    c.event_type,
    c.description,
    c.actor_id,
    c.actor_name,
    c.entity_id,
    c.entity_type,
    c.amount_usd,
    c.event_time,
    c.total
  FROM counted c
  ORDER BY c.event_time DESC
  LIMIT v_limit
  OFFSET v_offset;

  -- Audit the PII list access
  GET DIAGNOSTICS v_result_count = ROW_COUNT;
  PERFORM insert_admin_audit_read_entry(
    'user',
    NULL,
    jsonb_build_object(
      'source', 'get_admin_recent_activity',
      'limit', v_limit,
      'result_count', v_result_count
    )
  );
END;
$$;
