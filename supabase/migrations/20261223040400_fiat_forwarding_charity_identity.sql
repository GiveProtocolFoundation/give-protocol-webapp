-- =============================================================================
-- PayPal migration, PR 1.1: forward card gifts to the right charity account
--
-- A card gift carries the id of the charity's public page (charity_profiles),
-- because that is what the donation form knows, and many of those charities have
-- no account yet. Funds, grants and the ledger belong to the charity's account
-- (profiles). A forwarding run therefore failed on the first card gift.
--
-- fiat_charity_account_id is the one place that turns either id into the
-- account id. It is applied when a run is previewed or created, not when the
-- gift is recorded, so gifts made before a charity claims its page follow it
-- afterwards.
--
-- Gifts to a charity with no verified account stay pending. The preview lists
-- them with fund_status 'unclaimed' so that the money owed stays visible.
--
-- Both functions also use the settled USD amount, so gifts charged in another
-- currency are forwarded once PayPal has converted them. A gift with no USD
-- amount stays pending.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fiat_charity_account_id(p_charity_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT p.id
     FROM public.profiles p
     WHERE p.id = p_charity_id AND p.type = 'charity'),
    -- Only a verified claim: a pending one must not receive another charity's money.
    (SELECT p.id
     FROM public.charity_profiles cp
     JOIN public.profiles p ON p.user_id = cp.claimed_by AND p.type = 'charity'
     WHERE cp.id = p_charity_id AND cp.status = 'verified')
  );
$$;

COMMENT ON FUNCTION public.fiat_charity_account_id(UUID) IS
  'Charity account (profiles.id) for a profiles or charity_profiles id. NULL when the charity has no verified account.';

REVOKE ALL ON FUNCTION public.fiat_charity_account_id(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiat_charity_account_id(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_preview_fiat_forwarding_run(
  p_period_end TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
  charity_id                  UUID,
  charity_name                TEXT,
  fund_id                     UUID,
  fund_status                 TEXT,
  currency                    TEXT,
  eligible_donation_count     INTEGER,
  cleared_contributions_cents BIGINT,
  active_dispute_holds_cents  BIGINT,
  net_eligible_cents          BIGINT,
  meets_minimum               BOOLEAN,
  holding_cutoff_at           TIMESTAMPTZ,
  min_grant_cents             INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rules        JSONB;
  v_min_grant    INTEGER;
  v_holding_days INTEGER;
  v_cutoff       TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  v_rules := public.get_ppa_6_4_rules_jsonb();
  v_min_grant := (v_rules->>'min_grant_cents')::INTEGER;
  v_holding_days := (v_rules->>'holding_period_days')::INTEGER;
  v_cutoff := COALESCE(p_period_end, now()) - make_interval(days => v_holding_days);

  RETURN QUERY
  WITH gifts AS (
    SELECT
      COALESCE(acct.account_id, fd.charity_id) AS payee_id,
      acct.account_id IS NOT NULL AS has_account,
      fd.charity_id AS gift_charity_id,
      public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) AS usd_cents
    FROM public.fiat_donations fd
    CROSS JOIN LATERAL (SELECT public.fiat_charity_account_id(fd.charity_id) AS account_id) acct
    WHERE fd.charity_id IS NOT NULL
      AND fd.status = 'completed'
      AND fd.disbursement_status = 'pending'
      AND fd.created_at <= v_cutoff
      AND NOT EXISTS (
        SELECT 1
        FROM public.fiat_forwarding_grant_donations fgd
        WHERE fgd.donation_id = fd.id
          AND fgd.is_active = true
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.fiat_refunds fr
        WHERE fr.donation_id = fd.id
          AND fr.status IN ('approved', 'processing', 'completed')
      )
  ),
  eligible_donations AS (
    SELECT
      g.payee_id AS charity_id,
      g.has_account,
      (array_agg(g.gift_charity_id))[1] AS gift_charity_id,
      COUNT(*)::INTEGER AS donation_count,
      SUM(g.usd_cents)::BIGINT AS total_cents
    FROM gifts g
    WHERE g.usd_cents IS NOT NULL
    GROUP BY g.payee_id, g.has_account
  ),
  holds AS (
    SELECT
      COALESCE(public.fiat_charity_account_id(dh.charity_id), dh.charity_id) AS charity_id,
      COALESCE(SUM(dh.hold_amount_cents) FILTER (WHERE dh.status = 'active'), 0)::BIGINT AS hold_cents,
      COALESCE(SUM(dh.hold_amount_cents) FILTER (WHERE dh.status = 'credit_due'), 0)::BIGINT AS credit_cents
    FROM public.disbursement_holds dh
    WHERE dh.status IN ('active', 'credit_due')
      AND dh.currency = 'USD'
    GROUP BY 1
  )
  SELECT
    ed.charity_id,
    COALESCE(cp.name, cpu.name, p.name::TEXT, p.meta->>'name', p.meta->>'organization_name', 'Charity ' || left(ed.charity_id::TEXT, 8)) AS charity_name,
    f.id AS fund_id,
    CASE WHEN ed.has_account THEN COALESCE(f.status, 'inactive') ELSE 'unclaimed' END AS fund_status,
    'USD'::TEXT AS currency,
    ed.donation_count AS eligible_donation_count,
    ed.total_cents AS cleared_contributions_cents,
    COALESCE(h.hold_cents, 0)::BIGINT AS active_dispute_holds_cents,
    GREATEST(0, ed.total_cents - COALESCE(h.hold_cents, 0) + COALESCE(h.credit_cents, 0))::BIGINT AS net_eligible_cents,
    (ed.has_account AND GREATEST(0, ed.total_cents - COALESCE(h.hold_cents, 0) + COALESCE(h.credit_cents, 0)) >= v_min_grant) AS meets_minimum,
    v_cutoff AS holding_cutoff_at,
    v_min_grant AS min_grant_cents
  FROM eligible_donations ed
  LEFT JOIN holds h ON h.charity_id = ed.charity_id
  LEFT JOIN public.charity_fiat_funds f ON f.charity_id = ed.charity_id AND f.currency = 'USD'
  LEFT JOIN public.profiles p ON p.id = ed.charity_id
  LEFT JOIN public.charity_profiles cp ON cp.id = f.charity_profile_id
  LEFT JOIN public.charity_profiles cpu ON cpu.id = ed.gift_charity_id
  ORDER BY net_eligible_cents DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_create_fiat_forwarding_run(
  p_period_label    TEXT,
  p_period_start    TIMESTAMPTZ,
  p_period_end      TIMESTAMPTZ,
  p_charity_ids     UUID[] DEFAULT NULL,
  p_fees_by_charity JSONB DEFAULT '{}'::jsonb,
  p_notes           TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id      UUID := (SELECT auth.uid());
  v_rules         JSONB;
  v_min_grant     INTEGER;
  v_holding_days  INTEGER;
  v_cutoff        TIMESTAMPTZ;
  v_run_id        UUID;
  v_charity       RECORD;
  v_fund_id       UUID;
  v_fee_cents     BIGINT;
  v_hold_cents    BIGINT;
  v_hold_ids      UUID[];
  v_credit_cents  BIGINT;
  v_credit_ids    UUID[];
  v_net_cents     BIGINT;
  v_grant_id      UUID;
  v_grants_count  INTEGER := 0;
  v_total_net     BIGINT := 0;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  IF p_period_label IS NULL OR length(btrim(p_period_label)) = 0 THEN
    RAISE EXCEPTION 'period_label is required (e.g. 2026-11)';
  END IF;

  IF p_period_end < p_period_start THEN
    RAISE EXCEPTION 'period_end must be >= period_start';
  END IF;

  v_rules := public.get_ppa_6_4_rules_jsonb();
  v_min_grant := (v_rules->>'min_grant_cents')::INTEGER;
  v_holding_days := (v_rules->>'holding_period_days')::INTEGER;
  v_cutoff := p_period_end - make_interval(days => v_holding_days);

  INSERT INTO public.fiat_forwarding_runs (
    period_label,
    period_start,
    period_end,
    status,
    ppa_rules_snapshot,
    notes,
    created_by
  )
  VALUES (
    btrim(p_period_label),
    p_period_start,
    p_period_end,
    'open',
    v_rules,
    p_notes,
    v_admin_id
  )
  RETURNING id INTO v_run_id;

  FOR v_charity IN
    SELECT
      acct.account_id AS charity_id,
      COUNT(*)::INTEGER AS donation_count,
      SUM(public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency))::BIGINT AS cleared_cents
    FROM public.fiat_donations fd
    CROSS JOIN LATERAL (SELECT public.fiat_charity_account_id(fd.charity_id) AS account_id) acct
    WHERE acct.account_id IS NOT NULL
      AND fd.status = 'completed'
      AND public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) IS NOT NULL
      AND fd.disbursement_status = 'pending'
      AND fd.created_at <= v_cutoff
      AND (p_charity_ids IS NULL OR acct.account_id = ANY(p_charity_ids))
      AND NOT EXISTS (
        SELECT 1
        FROM public.fiat_forwarding_grant_donations fgd
        WHERE fgd.donation_id = fd.id
          AND fgd.is_active = true
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.fiat_refunds fr
        WHERE fr.donation_id = fd.id
          AND fr.status IN ('approved', 'processing', 'completed')
      )
    GROUP BY acct.account_id
  LOOP
    -- MVP-OPS-06 / PPA 9.6: net every outstanding hold, and pay back every
    -- credit from a dispute won after its hold was netted. The rows are locked
    -- so the amounts summed are exactly the rows marked below.
    SELECT COALESCE(array_agg(h.id), '{}'), COALESCE(SUM(h.hold_amount_cents), 0)::BIGINT
    INTO v_hold_ids, v_hold_cents
    FROM (
      SELECT dh.id, dh.hold_amount_cents
      FROM public.disbursement_holds dh
      WHERE public.fiat_charity_account_id(dh.charity_id) = v_charity.charity_id
        AND dh.status = 'active'
        AND dh.currency = 'USD'
      FOR UPDATE
    ) h;

    SELECT COALESCE(array_agg(c.id), '{}'), COALESCE(SUM(c.hold_amount_cents), 0)::BIGINT
    INTO v_credit_ids, v_credit_cents
    FROM (
      SELECT dh.id, dh.hold_amount_cents
      FROM public.disbursement_holds dh
      WHERE public.fiat_charity_account_id(dh.charity_id) = v_charity.charity_id
        AND dh.status = 'credit_due'
        AND dh.currency = 'USD'
      FOR UPDATE
    ) c;

    v_fee_cents := GREATEST(
      0,
      COALESCE((p_fees_by_charity ->> v_charity.charity_id::TEXT)::BIGINT, 0)
    );

    v_net_cents := v_charity.cleared_cents - v_fee_cents - v_hold_cents + v_credit_cents;

    -- Enforce PPA §6.4 minimum net grant threshold ($10.00 default)
    IF v_net_cents < v_min_grant THEN
      CONTINUE;
    END IF;

    -- Ensure the charity has a fiat fund record in the GIV-1053 schema
    INSERT INTO public.charity_fiat_funds (charity_id, charity_profile_id, currency, status)
    VALUES (
      v_charity.charity_id,
      (SELECT cp.id
       FROM public.charity_profiles cp
       JOIN public.profiles p ON p.user_id = cp.claimed_by
       WHERE p.id = v_charity.charity_id AND cp.status = 'verified'
       ORDER BY cp.claimed_at NULLS LAST, cp.id
       LIMIT 1),
      'USD',
      'inactive'
    )
    ON CONFLICT (charity_id, currency) DO NOTHING;

    SELECT id INTO v_fund_id
    FROM public.charity_fiat_funds
    WHERE charity_id = v_charity.charity_id AND currency = 'USD';

    -- Idempotently ensure all included donations are posted as contribution
    -- entries in the GIV-1053 append-only ledger
    INSERT INTO public.charity_fiat_ledger_entries (
      fund_id,
      charity_id,
      entry_type,
      amount_cents,
      currency,
      donation_id,
      external_reference,
      note,
      occurred_at,
      recorded_by
    )
    SELECT
      v_fund_id,
      v_charity.charity_id,
      'contribution',
      public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)::BIGINT,
      'USD',
      fd.id,
      fd.transaction_id,
      'Auto-posted from fiat_donations for forwarding run ' || btrim(p_period_label),
      fd.created_at,
      v_admin_id
    FROM public.fiat_donations fd
    WHERE public.fiat_charity_account_id(fd.charity_id) = v_charity.charity_id
      AND fd.status = 'completed'
      AND public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) IS NOT NULL
      AND fd.disbursement_status = 'pending'
      AND fd.created_at <= v_cutoff
      AND NOT EXISTS (
        SELECT 1 FROM public.fiat_forwarding_grant_donations fgd
        WHERE fgd.donation_id = fd.id AND fgd.is_active = true
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.fiat_refunds fr
        WHERE fr.donation_id = fd.id AND fr.status IN ('approved', 'processing', 'completed')
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.charity_fiat_ledger_entries le
        WHERE le.donation_id = fd.id AND le.entry_type = 'contribution'
      );

    -- Create the pending forwarding grant
    INSERT INTO public.fiat_forwarding_grants (
      run_id,
      fund_id,
      charity_id,
      period_label,
      currency,
      cleared_contributions_cents,
      fees_cents,
      dispute_holds_cents,
      hold_credits_cents,
      net_grant_cents,
      donation_count,
      status,
      created_by
    )
    VALUES (
      v_run_id,
      v_fund_id,
      v_charity.charity_id,
      btrim(p_period_label),
      'USD',
      v_charity.cleared_cents,
      v_fee_cents,
      v_hold_cents,
      v_credit_cents,
      v_net_cents,
      v_charity.donation_count,
      'pending',
      v_admin_id
    )
    RETURNING id INTO v_grant_id;

    -- Consume the holds and credits in this grant. A failed grant puts them
    -- back (trg_fiat_forwarding_grant_holds); a settled grant posts them to
    -- the ledger, which needs the account id, so a hold written against the
    -- charity's public profile moves to its account here.
    UPDATE public.disbursement_holds
    SET status = 'applied', applied_at = now(), netted_grant_id = v_grant_id,
        charity_id = v_charity.charity_id
    WHERE id = ANY(v_hold_ids);

    UPDATE public.disbursement_holds
    SET status = 'credited', credited_grant_id = v_grant_id,
        charity_id = v_charity.charity_id
    WHERE id = ANY(v_credit_ids);

    -- Link all eligible donations to this grant
    INSERT INTO public.fiat_forwarding_grant_donations (grant_id, donation_id, amount_cents)
    SELECT
      v_grant_id,
      fd.id,
      public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)::BIGINT
    FROM public.fiat_donations fd
    WHERE public.fiat_charity_account_id(fd.charity_id) = v_charity.charity_id
      AND fd.status = 'completed'
      AND public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) IS NOT NULL
      AND fd.disbursement_status = 'pending'
      AND fd.created_at <= v_cutoff
      AND NOT EXISTS (
        SELECT 1 FROM public.fiat_forwarding_grant_donations fgd
        WHERE fgd.donation_id = fd.id AND fgd.is_active = true
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.fiat_refunds fr
        WHERE fr.donation_id = fd.id AND fr.status IN ('approved', 'processing', 'completed')
      );

    -- Immutable audit log entry for grant creation
    INSERT INTO public.fiat_forwarding_audit_log (
      grant_id,
      run_id,
      charity_id,
      from_status,
      to_status,
      actor_id,
      note,
      metadata
    )
    VALUES (
      v_grant_id,
      v_run_id,
      v_charity.charity_id,
      NULL,
      'pending',
      v_admin_id,
      'Grant created in monthly forwarding run ' || btrim(p_period_label),
      jsonb_build_object(
        'cleared_contributions_cents', v_charity.cleared_cents,
        'fees_cents', v_fee_cents,
        'dispute_holds_cents', v_hold_cents,
        'hold_credits_cents', v_credit_cents,
        'net_grant_cents', v_net_cents,
        'donation_count', v_charity.donation_count
      )
    );

    v_grants_count := v_grants_count + 1;
    v_total_net := v_total_net + v_net_cents;
  END LOOP;

  IF v_grants_count = 0 THEN
    RAISE EXCEPTION 'No charities met PPA §6.4 eligibility rules (USD only, >= % days old, net grant >= % cents)',
      v_holding_days, v_min_grant;
  END IF;

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'period_label', btrim(p_period_label),
    'grants_count', v_grants_count,
    'total_net_grant_cents', v_total_net,
    'ppa_rules_snapshot', v_rules
  );
END;
$$;
