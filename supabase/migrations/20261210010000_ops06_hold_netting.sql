-- =============================================================================
-- MVP-OPS-06 / PPA 9.6: net disbursement holds exactly once
--
-- Before this migration a forwarding run subtracted every 'active' hold from
-- the grant but never marked the hold used, so the same hold came off every
-- monthly grant. helcim-webhook also set a lost dispute's hold to 'applied',
-- which dropped it from netting, so a lost dispute was never recovered.
--
-- Hold lifecycle after this migration:
--   active      outstanding; netted by the next grant for the charity
--   applied     netted by netted_grant_id; posted to the ledger when that
--               grant settles; back to active if that grant fails
--   released    dispute won before netting; no money moved
--   credit_due  dispute won after netting; the charity is owed the amount
--   credited    paid back by credited_grant_id; posted as dispute_release
--               when that grant settles; back to credit_due if it fails
--
-- A grant is created only if net = cleared - fees - holds + credits meets the
-- PPA 6.4 minimum. Otherwise the charity's contributions stay pending and the
-- holds stay outstanding, which keeps the money that is owed (PPA 9.6). The
-- 60-day invoice fallback in PPA 9.6 remains a manual step.
--
-- Also:
--   * fiat_donation_is_granted no longer counts a failed grant as granted.
--   * open_fiat_dispute_hold / resolve_fiat_dispute_hold: one place for the
--     dispute hold rules, used by helcim-webhook (and later paypal-webhook).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Hold and grant columns
-- -----------------------------------------------------------------------------
ALTER TABLE public.disbursement_holds
  ADD COLUMN IF NOT EXISTS netted_grant_id UUID
    REFERENCES public.fiat_forwarding_grants(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS credited_grant_id UUID
    REFERENCES public.fiat_forwarding_grants(id) ON DELETE RESTRICT;

ALTER TABLE public.disbursement_holds
  DROP CONSTRAINT IF EXISTS disbursement_holds_status_check;

ALTER TABLE public.disbursement_holds
  ADD CONSTRAINT disbursement_holds_status_check
    CHECK (status IN ('active', 'applied', 'released', 'credit_due', 'credited'));

CREATE INDEX IF NOT EXISTS idx_disbursement_holds_netted_grant
  ON public.disbursement_holds (netted_grant_id) WHERE netted_grant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_disbursement_holds_credited_grant
  ON public.disbursement_holds (credited_grant_id) WHERE credited_grant_id IS NOT NULL;

COMMENT ON COLUMN public.disbursement_holds.status IS
  'active: outstanding; applied: netted by netted_grant_id; released: dispute won before netting; credit_due: dispute won after netting; credited: paid back by credited_grant_id.';

ALTER TABLE public.fiat_forwarding_grants
  ADD COLUMN IF NOT EXISTS hold_credits_cents BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.fiat_forwarding_grants
  DROP CONSTRAINT IF EXISTS fiat_forwarding_grants_hold_credits_check;

ALTER TABLE public.fiat_forwarding_grants
  ADD CONSTRAINT fiat_forwarding_grants_hold_credits_check CHECK (hold_credits_cents >= 0);

-- -----------------------------------------------------------------------------
-- 2. A failed grant is not a grant
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiat_donation_is_granted(p_donation_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
           SELECT 1
           FROM public.fiat_forwarding_grant_donations fgd
           WHERE fgd.donation_id = p_donation_id
             AND fgd.is_active = true
         )
      OR EXISTS (
           SELECT 1
           FROM public.fiat_donations fd
           WHERE fd.id = p_donation_id
             AND fd.disbursement_status IN ('sent', 'settled')
         );
$$;

-- -----------------------------------------------------------------------------
-- 3. Forwarding preview and run creation consume holds and credits
-- -----------------------------------------------------------------------------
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
  WITH eligible_donations AS (
    SELECT
      fd.charity_id,
      COUNT(*)::INTEGER AS donation_count,
      COALESCE(SUM(fd.amount_cents), 0)::BIGINT AS total_cents
    FROM public.fiat_donations fd
    WHERE fd.charity_id IS NOT NULL
      AND fd.status = 'completed'
      AND fd.currency = 'USD'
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
    GROUP BY fd.charity_id
  ),
  holds AS (
    SELECT
      dh.charity_id,
      COALESCE(SUM(dh.hold_amount_cents) FILTER (WHERE dh.status = 'active'), 0)::BIGINT AS hold_cents,
      COALESCE(SUM(dh.hold_amount_cents) FILTER (WHERE dh.status = 'credit_due'), 0)::BIGINT AS credit_cents
    FROM public.disbursement_holds dh
    WHERE dh.status IN ('active', 'credit_due')
      AND dh.currency = 'USD'
    GROUP BY dh.charity_id
  )
  SELECT
    ed.charity_id,
    COALESCE(cp.name, p.meta->>'name', p.meta->>'organization_name', 'Charity ' || left(ed.charity_id::TEXT, 8)) AS charity_name,
    f.id AS fund_id,
    COALESCE(f.status, 'inactive') AS fund_status,
    'USD'::TEXT AS currency,
    ed.donation_count AS eligible_donation_count,
    ed.total_cents AS cleared_contributions_cents,
    COALESCE(h.hold_cents, 0)::BIGINT AS active_dispute_holds_cents,
    GREATEST(0, ed.total_cents - COALESCE(h.hold_cents, 0) + COALESCE(h.credit_cents, 0))::BIGINT AS net_eligible_cents,
    (GREATEST(0, ed.total_cents - COALESCE(h.hold_cents, 0) + COALESCE(h.credit_cents, 0)) >= v_min_grant) AS meets_minimum,
    v_cutoff AS holding_cutoff_at,
    v_min_grant AS min_grant_cents
  FROM eligible_donations ed
  LEFT JOIN holds h ON h.charity_id = ed.charity_id
  LEFT JOIN public.charity_fiat_funds f ON f.charity_id = ed.charity_id AND f.currency = 'USD'
  LEFT JOIN public.profiles p ON p.id = ed.charity_id
  LEFT JOIN public.charity_profiles cp ON cp.id = f.charity_profile_id
  ORDER BY net_eligible_cents DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_preview_fiat_forwarding_run(TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_preview_fiat_forwarding_run(TIMESTAMPTZ) TO authenticated, service_role;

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
      fd.charity_id,
      COUNT(*)::INTEGER AS donation_count,
      COALESCE(SUM(fd.amount_cents), 0)::BIGINT AS cleared_cents
    FROM public.fiat_donations fd
    WHERE fd.charity_id IS NOT NULL
      AND fd.status = 'completed'
      AND fd.currency = 'USD'
      AND fd.disbursement_status = 'pending'
      AND fd.created_at <= v_cutoff
      AND (p_charity_ids IS NULL OR fd.charity_id = ANY(p_charity_ids))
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
    GROUP BY fd.charity_id
  LOOP
    -- MVP-OPS-06 / PPA 9.6: net every outstanding hold, and pay back every
    -- credit from a dispute won after its hold was netted. The rows are locked
    -- so the amounts summed are exactly the rows marked below.
    SELECT COALESCE(array_agg(h.id), '{}'), COALESCE(SUM(h.hold_amount_cents), 0)::BIGINT
    INTO v_hold_ids, v_hold_cents
    FROM (
      SELECT dh.id, dh.hold_amount_cents
      FROM public.disbursement_holds dh
      WHERE dh.charity_id = v_charity.charity_id
        AND dh.status = 'active'
        AND dh.currency = 'USD'
      FOR UPDATE
    ) h;

    SELECT COALESCE(array_agg(c.id), '{}'), COALESCE(SUM(c.hold_amount_cents), 0)::BIGINT
    INTO v_credit_ids, v_credit_cents
    FROM (
      SELECT dh.id, dh.hold_amount_cents
      FROM public.disbursement_holds dh
      WHERE dh.charity_id = v_charity.charity_id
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
    INSERT INTO public.charity_fiat_funds (charity_id, currency, status)
    VALUES (v_charity.charity_id, 'USD', 'inactive')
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
      fd.charity_id,
      'contribution',
      fd.amount_cents::BIGINT,
      'USD',
      fd.id,
      fd.transaction_id,
      'Auto-posted from fiat_donations for forwarding run ' || btrim(p_period_label),
      fd.created_at,
      v_admin_id
    FROM public.fiat_donations fd
    WHERE fd.charity_id = v_charity.charity_id
      AND fd.status = 'completed'
      AND fd.currency = 'USD'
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
    -- the ledger.
    UPDATE public.disbursement_holds
    SET status = 'applied', applied_at = now(), netted_grant_id = v_grant_id
    WHERE id = ANY(v_hold_ids);

    UPDATE public.disbursement_holds
    SET status = 'credited', credited_grant_id = v_grant_id
    WHERE id = ANY(v_credit_ids);

    -- Link all eligible donations to this grant
    INSERT INTO public.fiat_forwarding_grant_donations (grant_id, donation_id, amount_cents)
    SELECT
      v_grant_id,
      fd.id,
      fd.amount_cents::BIGINT
    FROM public.fiat_donations fd
    WHERE fd.charity_id = v_charity.charity_id
      AND fd.status = 'completed'
      AND fd.currency = 'USD'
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

REVOKE ALL ON FUNCTION public.admin_create_fiat_forwarding_run(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, UUID[], JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_fiat_forwarding_run(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, UUID[], JSONB, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Grant settlement posts netted holds and credits; failure puts them back
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fiat_forwarding_grant_holds()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'settled' THEN
    INSERT INTO public.charity_fiat_ledger_entries (
      fund_id, charity_id, entry_type, amount_cents, currency,
      refund_id, dispute_id, disbursement_hold_id, forwarding_grant_id,
      external_reference, note, occurred_at, recorded_by
    )
    SELECT
      NEW.fund_id,
      dh.charity_id,
      CASE WHEN dh.refund_id IS NOT NULL THEN 'refund' ELSE 'dispute_hold' END,
      dh.hold_amount_cents,
      'USD',
      dh.refund_id,
      dh.dispute_id,
      dh.id,
      NEW.id,
      NEW.payment_reference,
      'Netted from grant for period ' || NEW.period_label || ' (PPA 9.6)',
      now(),
      (SELECT auth.uid())
    FROM public.disbursement_holds dh
    WHERE dh.netted_grant_id = NEW.id;

    INSERT INTO public.charity_fiat_ledger_entries (
      fund_id, charity_id, entry_type, amount_cents, currency,
      dispute_id, disbursement_hold_id, forwarding_grant_id,
      external_reference, note, occurred_at, recorded_by
    )
    SELECT
      NEW.fund_id,
      dh.charity_id,
      'dispute_release',
      dh.hold_amount_cents,
      'USD',
      dh.dispute_id,
      dh.id,
      NEW.id,
      NEW.payment_reference,
      'Dispute won after netting; repaid in grant for period ' || NEW.period_label,
      now(),
      (SELECT auth.uid())
    FROM public.disbursement_holds dh
    WHERE dh.credited_grant_id = NEW.id;

  ELSIF NEW.status = 'failed' THEN
    UPDATE public.disbursement_holds
    SET status = 'active', applied_at = NULL, netted_grant_id = NULL
    WHERE netted_grant_id = NEW.id AND status = 'applied';

    -- A dispute won while this grant was in flight became credit_due, but the
    -- grant never paid out, so nothing was netted: the hold is just released.
    UPDATE public.disbursement_holds
    SET status = 'released', applied_at = NULL, netted_grant_id = NULL
    WHERE netted_grant_id = NEW.id AND status = 'credit_due' AND credited_grant_id IS NULL;

    UPDATE public.disbursement_holds
    SET status = 'credit_due', credited_grant_id = NULL
    WHERE credited_grant_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fiat_forwarding_grant_holds() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS fiat_forwarding_grant_holds ON public.fiat_forwarding_grants;
CREATE TRIGGER fiat_forwarding_grant_holds
  AFTER UPDATE OF status ON public.fiat_forwarding_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fiat_forwarding_grant_holds();

-- -----------------------------------------------------------------------------
-- 5. Dispute holds (PPA 9.5(e): disputed amount + dispute fee - Platform Fee)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_fiat_dispute_hold(
  p_dispute_id        UUID,
  p_dispute_fee_cents BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dispute RECORD;
  v_hold_id UUID;
  v_amount  BIGINT;
BEGIN
  SELECT d.id, d.amount_cents, d.currency, fd.charity_id
  INTO v_dispute
  FROM public.fiat_disputes d
  JOIN public.fiat_donations fd ON fd.id = d.donation_id
  WHERE d.id = p_dispute_id
  FOR UPDATE OF d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  SELECT id, hold_amount_cents INTO v_hold_id, v_amount
  FROM public.disbursement_holds
  WHERE dispute_id = p_dispute_id;

  IF FOUND THEN
    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold_id,
      'hold_cents', v_amount, 'already_open', true);
  END IF;

  IF v_dispute.charity_id IS NULL THEN
    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', NULL, 'hold_cents', 0);
  END IF;

  v_amount := public.fiat_recovery_amount_cents(v_dispute.amount_cents, p_dispute_fee_cents);

  UPDATE public.fiat_disputes
  SET net_amount_cents = v_amount
  WHERE id = p_dispute_id;

  IF v_amount > 0 THEN
    INSERT INTO public.disbursement_holds (
      charity_id, dispute_id, hold_amount_cents, currency, status, note
    )
    VALUES (
      v_dispute.charity_id, p_dispute_id, v_amount, v_dispute.currency, 'active',
      'Dispute hold under PPA 9.5(e) and 9.6'
    )
    RETURNING id INTO v_hold_id;
  END IF;

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold_id,
    'hold_cents', v_amount, 'already_open', false);
END;
$$;

REVOKE ALL ON FUNCTION public.open_fiat_dispute_hold(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_fiat_dispute_hold(UUID, BIGINT) TO service_role;

-- Won: an outstanding hold is released; a netted hold becomes a credit owed to
-- the charity. Lost or settled: the hold stands and is netted (or already was).
CREATE OR REPLACE FUNCTION public.resolve_fiat_dispute_hold(
  p_dispute_id UUID,
  p_status     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hold RECORD;
  v_new  TEXT;
BEGIN
  IF p_status NOT IN ('resolved_won', 'resolved_lost', 'resolved_settled') THEN
    RAISE EXCEPTION 'Unsupported dispute resolution %', p_status;
  END IF;

  UPDATE public.fiat_disputes
  SET status = p_status, resolved_at = now()
  WHERE id = p_dispute_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  SELECT id, status INTO v_hold
  FROM public.disbursement_holds
  WHERE dispute_id = p_dispute_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_status', NULL);
  END IF;

  IF p_status = 'resolved_won' THEN
    v_new := CASE v_hold.status
               WHEN 'active' THEN 'released'
               WHEN 'applied' THEN 'credit_due'
               ELSE v_hold.status
             END;
    UPDATE public.disbursement_holds
    SET status = v_new,
        released_at = now(),
        note = COALESCE(note, '') || ' | dispute won'
    WHERE id = v_hold.id;
  ELSE
    v_new := v_hold.status;
    UPDATE public.fiat_disputes
    SET netting_note = 'Dispute ' || p_status || '; hold stands and is netted from grants'
    WHERE id = p_dispute_id;
  END IF;

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold.id, 'hold_status', v_new);
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_fiat_dispute_hold(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_fiat_dispute_hold(UUID, TEXT) TO service_role;
