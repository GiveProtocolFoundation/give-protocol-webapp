-- =============================================================================
-- GIV-1053 (MVP-OPS-05): Per-charity fiat fund, append-only ledger schema,
-- CFIA activation gating, and normalized disbursement_status vocabulary.
--
-- Design invariants:
--   1. Dedicated charity_fiat_funds + charity_fiat_ledger_entries tables;
--      does NOT reuse portfolio_funds or charity_details.available_balance.
--   2. Append-only ledger enforced via BEFORE UPDATE OR DELETE trigger.
--   3. Per-charity available / pending / granted balances are derived directly
--      from posted ledger entries (never stored as mutable counters).
--   4. Fund activation is strictly gated on both a recorded cfia_acceptances
--      row (CHECK constraint + FK) and the platform_config feature flag
--      `fiat_fund_cfia_activation_enabled` (default: false until legal text
--      is finalized).
--   5. Normalizes fiat_donations.disbursement_status to the canonical
--      forwarding state machine vocabulary:
--      ('pending', 'approved', 'sent', 'settled', 'failed').
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Normalize fiat_donations.disbursement_status vocabulary
-- -----------------------------------------------------------------------------
-- Drop the legacy CHECK constraint first so legacy rows can be normalized
-- cleanly without violating either the old or new constraint.
ALTER TABLE public.fiat_donations
  DROP CONSTRAINT IF EXISTS fiat_donations_disbursement_status_check;

UPDATE public.fiat_donations
SET disbursement_status = CASE
  WHEN disbursement_status IS NULL OR disbursement_status = 'received' THEN 'pending'
  WHEN disbursement_status IN ('disbursed', 'completed') THEN 'settled'
  WHEN disbursement_status = 'processing' THEN 'sent'
  WHEN disbursement_status IN ('pending', 'approved', 'sent', 'settled', 'failed') THEN disbursement_status
  ELSE 'pending'
END
WHERE disbursement_status IS NULL
   OR disbursement_status NOT IN ('pending', 'approved', 'sent', 'settled', 'failed');

ALTER TABLE public.fiat_donations
  ALTER COLUMN disbursement_status SET DEFAULT 'pending',
  ALTER COLUMN disbursement_status SET NOT NULL;

ALTER TABLE public.fiat_donations
  ADD CONSTRAINT fiat_donations_disbursement_status_check
    CHECK (disbursement_status IN ('pending', 'approved', 'sent', 'settled', 'failed'));

COMMENT ON COLUMN public.fiat_donations.disbursement_status IS
  'Normalized fiat-forwarding disbursement status (GIV-1053/GIV-1054): '
  'pending (captured, awaiting monthly run) -> approved -> sent -> settled | failed.';

-- -----------------------------------------------------------------------------
-- 2. Feature flag for CFIA-gated fund activation (OFF until legal text is final)
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_config (key, value, description)
VALUES (
  'fiat_fund_cfia_activation_enabled',
  'false'::jsonb,
  'Feature flag gating activation of charity fiat funds on recorded CFIA acceptance (GIV-1053). Keep false until CFIA legal text is final.'
)
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Per-charity fiat fund table (does NOT reuse portfolio_funds or
--    charity_details.available_balance)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.charity_fiat_funds (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  charity_id         UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  charity_profile_id UUID        REFERENCES public.charity_profiles(id) ON DELETE SET NULL,
  currency           TEXT        NOT NULL DEFAULT 'USD'
    CONSTRAINT charity_fiat_funds_currency_check CHECK (currency = 'USD'),
  status             TEXT        NOT NULL DEFAULT 'inactive'
    CONSTRAINT charity_fiat_funds_status_check CHECK (status IN ('inactive', 'active', 'suspended', 'closed')),
  cfia_acceptance_id UUID        REFERENCES public.cfia_acceptances(id) ON DELETE RESTRICT,
  activated_at       TIMESTAMPTZ,
  activated_by       UUID        REFERENCES auth.users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_charity_fiat_funds_charity_currency UNIQUE (charity_id, currency),
  CONSTRAINT chk_charity_fiat_funds_active_requires_cfia
    CHECK (status <> 'active' OR cfia_acceptance_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_charity_fiat_funds_charity_id
  ON public.charity_fiat_funds (charity_id);

CREATE INDEX IF NOT EXISTS idx_charity_fiat_funds_charity_profile_id
  ON public.charity_fiat_funds (charity_profile_id)
  WHERE charity_profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_charity_fiat_funds_status
  ON public.charity_fiat_funds (status);

COMMENT ON TABLE public.charity_fiat_funds IS
  'Per-charity USD fiat fund accounts (GIV-1053 / PPA §1.4 & §6.3). '
  'Separate from portfolio_funds and charity_details.available_balance. '
  'Activation requires a recorded cfia_acceptances row.';

CREATE OR REPLACE FUNCTION public.trg_set_charity_fiat_funds_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_charity_fiat_funds_updated_at ON public.charity_fiat_funds;
CREATE TRIGGER set_charity_fiat_funds_updated_at
  BEFORE UPDATE ON public.charity_fiat_funds
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_charity_fiat_funds_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Append-only fiat ledger entries table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.charity_fiat_ledger_entries (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_id              UUID        NOT NULL REFERENCES public.charity_fiat_funds(id) ON DELETE RESTRICT,
  charity_id           UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  entry_type           TEXT        NOT NULL
    CONSTRAINT charity_fiat_ledger_entries_type_check
      CHECK (entry_type IN ('contribution', 'fee', 'grant', 'refund', 'dispute_hold', 'dispute_release')),
  amount_cents         BIGINT      NOT NULL
    CONSTRAINT charity_fiat_ledger_entries_amount_check CHECK (amount_cents > 0),
  currency             TEXT        NOT NULL DEFAULT 'USD'
    CONSTRAINT charity_fiat_ledger_entries_currency_check CHECK (currency = 'USD'),
  donation_id          UUID        REFERENCES public.fiat_donations(id) ON DELETE RESTRICT,
  refund_id            UUID        REFERENCES public.fiat_refunds(id) ON DELETE RESTRICT,
  dispute_id           UUID        REFERENCES public.fiat_disputes(id) ON DELETE RESTRICT,
  disbursement_hold_id UUID        REFERENCES public.disbursement_holds(id) ON DELETE RESTRICT,
  external_reference   TEXT,
  note                 TEXT,
  metadata             JSONB       NOT NULL DEFAULT '{}'::jsonb,
  occurred_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by          UUID        REFERENCES auth.users(id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_charity_fiat_ledger_fund_occurred
  ON public.charity_fiat_ledger_entries (fund_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_charity_fiat_ledger_charity_type_occurred
  ON public.charity_fiat_ledger_entries (charity_id, entry_type, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_charity_fiat_ledger_donation_id
  ON public.charity_fiat_ledger_entries (donation_id)
  WHERE donation_id IS NOT NULL;

-- Prevent duplicate contribution postings for the same fiat_donation
CREATE UNIQUE INDEX IF NOT EXISTS uq_charity_fiat_ledger_contribution_donation
  ON public.charity_fiat_ledger_entries (donation_id)
  WHERE entry_type = 'contribution' AND donation_id IS NOT NULL;

COMMENT ON TABLE public.charity_fiat_ledger_entries IS
  'Immutable append-only fiat ledger per charity fund (GIV-1053). '
  'Supports contribution, fee, grant, refund, dispute_hold, and dispute_release entries.';

-- Enforce append-only immutability at the database layer
CREATE OR REPLACE FUNCTION public.trg_charity_fiat_ledger_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'charity_fiat_ledger_entries is append-only; % operations are forbidden', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS enforce_charity_fiat_ledger_immutable ON public.charity_fiat_ledger_entries;
CREATE TRIGGER enforce_charity_fiat_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.charity_fiat_ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_charity_fiat_ledger_immutable();

-- -----------------------------------------------------------------------------
-- 5. Row-Level Security
-- -----------------------------------------------------------------------------
ALTER TABLE public.charity_fiat_funds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charity_fiat_ledger_entries ENABLE ROW LEVEL SECURITY;

-- charity_fiat_funds policies
DROP POLICY IF EXISTS "charity_fiat_funds_admin_select" ON public.charity_fiat_funds;
CREATE POLICY "charity_fiat_funds_admin_select"
  ON public.charity_fiat_funds
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin_user()));

DROP POLICY IF EXISTS "charity_fiat_funds_owner_select" ON public.charity_fiat_funds;
CREATE POLICY "charity_fiat_funds_owner_select"
  ON public.charity_fiat_funds
  FOR SELECT
  TO authenticated
  USING (
    charity_id IN (
      SELECT p.id FROM public.profiles p
      WHERE p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "charity_fiat_funds_service_all" ON public.charity_fiat_funds;
CREATE POLICY "charity_fiat_funds_service_all"
  ON public.charity_fiat_funds
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- charity_fiat_ledger_entries policies
DROP POLICY IF EXISTS "charity_fiat_ledger_admin_select" ON public.charity_fiat_ledger_entries;
CREATE POLICY "charity_fiat_ledger_admin_select"
  ON public.charity_fiat_ledger_entries
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin_user()));

DROP POLICY IF EXISTS "charity_fiat_ledger_service_select" ON public.charity_fiat_ledger_entries;
CREATE POLICY "charity_fiat_ledger_service_select"
  ON public.charity_fiat_ledger_entries
  FOR SELECT
  TO service_role
  USING (true);

DROP POLICY IF EXISTS "charity_fiat_ledger_service_insert" ON public.charity_fiat_ledger_entries;
CREATE POLICY "charity_fiat_ledger_service_insert"
  ON public.charity_fiat_ledger_entries
  FOR INSERT
  TO service_role
  WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- 6. Admin-only RPCs for derived balances, ledger listing, entry recording,
--    and CFIA-gated fund activation
-- -----------------------------------------------------------------------------

-- Helper: derive per-charity available, pending, and granted balances directly
-- from posted append-only ledger entries.
CREATE OR REPLACE FUNCTION public.admin_get_charity_fiat_balances(
  p_charity_id UUID DEFAULT NULL,
  p_as_of      TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
  fund_id                   UUID,
  charity_id                UUID,
  charity_profile_id        UUID,
  charity_name              TEXT,
  fund_status               TEXT,
  cfia_acceptance_id        UUID,
  currency                  TEXT,
  total_contributions_cents BIGINT,
  total_fees_cents          BIGINT,
  total_refunds_cents       BIGINT,
  held_disputes_cents       BIGINT,
  granted_cents             BIGINT,
  pending_cents             BIGINT,
  available_cents           BIGINT,
  net_ledger_balance_cents  BIGINT,
  entry_count               BIGINT,
  activated_at              TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_holding_days INTEGER := 14;
  v_cfg_val      JSONB;
  v_cutoff       TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  SELECT pc.value INTO v_cfg_val
  FROM public.platform_config pc
  WHERE pc.key = 'ppa_6_4_holding_period_days';

  IF v_cfg_val IS NOT NULL THEN
    BEGIN
      v_holding_days := GREATEST(0, (v_cfg_val #>> '{}')::INTEGER);
    EXCEPTION WHEN OTHERS THEN
      v_holding_days := 14;
    END;
  END IF;

  v_cutoff := COALESCE(p_as_of, now()) - make_interval(days => v_holding_days);

  RETURN QUERY
  WITH ledger_agg AS (
    SELECT
      e.fund_id,
      COALESCE(SUM(CASE WHEN e.entry_type = 'contribution' THEN e.amount_cents ELSE 0 END), 0)::BIGINT AS contrib_cents,
      COALESCE(SUM(CASE WHEN e.entry_type = 'fee' THEN e.amount_cents ELSE 0 END), 0)::BIGINT AS fee_cents,
      COALESCE(SUM(CASE WHEN e.entry_type = 'refund' THEN e.amount_cents ELSE 0 END), 0)::BIGINT AS refund_cents,
      COALESCE(SUM(CASE WHEN e.entry_type = 'dispute_hold' THEN e.amount_cents ELSE 0 END), 0)::BIGINT AS hold_cents,
      COALESCE(SUM(CASE WHEN e.entry_type = 'dispute_release' THEN e.amount_cents ELSE 0 END), 0)::BIGINT AS release_cents,
      COALESCE(SUM(CASE WHEN e.entry_type = 'grant' THEN e.amount_cents ELSE 0 END), 0)::BIGINT AS grant_cents,
      COALESCE(SUM(CASE WHEN e.entry_type = 'contribution' AND e.occurred_at > v_cutoff THEN e.amount_cents ELSE 0 END), 0)::BIGINT AS pending_contrib_cents,
      COUNT(*)::BIGINT AS total_entries
    FROM public.charity_fiat_ledger_entries e
    WHERE e.occurred_at <= COALESCE(p_as_of, now())
    GROUP BY e.fund_id
  )
  SELECT
    f.id AS fund_id,
    f.charity_id,
    f.charity_profile_id,
    COALESCE(cp.name, p.meta->>'name', p.meta->>'organization_name', 'Charity ' || left(f.charity_id::TEXT, 8)) AS charity_name,
    f.status AS fund_status,
    f.cfia_acceptance_id,
    f.currency,
    COALESCE(la.contrib_cents, 0)::BIGINT AS total_contributions_cents,
    COALESCE(la.fee_cents, 0)::BIGINT AS total_fees_cents,
    COALESCE(la.refund_cents, 0)::BIGINT AS total_refunds_cents,
    GREATEST(0, COALESCE(la.hold_cents, 0) - COALESCE(la.release_cents, 0))::BIGINT AS held_disputes_cents,
    COALESCE(la.grant_cents, 0)::BIGINT AS granted_cents,
    COALESCE(la.pending_contrib_cents, 0)::BIGINT AS pending_cents,
    GREATEST(
      0,
      (
        COALESCE(la.contrib_cents, 0)
        - COALESCE(la.fee_cents, 0)
        - COALESCE(la.refund_cents, 0)
        - COALESCE(la.grant_cents, 0)
        - GREATEST(0, COALESCE(la.hold_cents, 0) - COALESCE(la.release_cents, 0))
      ) - COALESCE(la.pending_contrib_cents, 0)
    )::BIGINT AS available_cents,
    (
      COALESCE(la.contrib_cents, 0)
      - COALESCE(la.fee_cents, 0)
      - COALESCE(la.refund_cents, 0)
      - COALESCE(la.grant_cents, 0)
      - GREATEST(0, COALESCE(la.hold_cents, 0) - COALESCE(la.release_cents, 0))
    )::BIGINT AS net_ledger_balance_cents,
    COALESCE(la.total_entries, 0)::BIGINT AS entry_count,
    f.activated_at
  FROM public.charity_fiat_funds f
  LEFT JOIN ledger_agg la ON la.fund_id = f.id
  LEFT JOIN public.profiles p ON p.id = f.charity_id
  LEFT JOIN public.charity_profiles cp ON cp.id = f.charity_profile_id
  WHERE (p_charity_id IS NULL OR f.charity_id = p_charity_id)
  ORDER BY available_cents DESC, f.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_charity_fiat_balances(UUID, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_charity_fiat_balances(UUID, TIMESTAMPTZ) TO authenticated, service_role;

-- Admin RPC: list append-only fiat ledger entries
CREATE OR REPLACE FUNCTION public.admin_list_charity_fiat_ledger(
  p_charity_id UUID DEFAULT NULL,
  p_entry_type TEXT DEFAULT NULL,
  p_limit      INTEGER DEFAULT 50,
  p_offset     INTEGER DEFAULT 0
)
RETURNS TABLE (
  id                   UUID,
  fund_id              UUID,
  charity_id           UUID,
  entry_type           TEXT,
  amount_cents         BIGINT,
  currency             TEXT,
  donation_id          UUID,
  refund_id            UUID,
  dispute_id           UUID,
  disbursement_hold_id UUID,
  external_reference   TEXT,
  note                 TEXT,
  metadata             JSONB,
  occurred_at          TIMESTAMPTZ,
  recorded_by          UUID,
  created_at           TIMESTAMPTZ,
  total_count          BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit  INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  RETURN QUERY
  SELECT
    e.id,
    e.fund_id,
    e.charity_id,
    e.entry_type,
    e.amount_cents,
    e.currency,
    e.donation_id,
    e.refund_id,
    e.dispute_id,
    e.disbursement_hold_id,
    e.external_reference,
    e.note,
    e.metadata,
    e.occurred_at,
    e.recorded_by,
    e.created_at,
    COUNT(*) OVER()::BIGINT AS total_count
  FROM public.charity_fiat_ledger_entries e
  WHERE (p_charity_id IS NULL OR e.charity_id = p_charity_id)
    AND (p_entry_type IS NULL OR e.entry_type = p_entry_type)
  ORDER BY e.occurred_at DESC, e.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_charity_fiat_ledger(UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_charity_fiat_ledger(UUID, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

-- Admin RPC: activate a charity's fiat fund, gated on BOTH the feature flag
-- (`fiat_fund_cfia_activation_enabled = true`) and a recorded cfia_acceptances row.
CREATE OR REPLACE FUNCTION public.admin_activate_charity_fiat_fund(
  p_charity_id         UUID,
  p_charity_profile_id UUID
)
RETURNS public.charity_fiat_funds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_flag_enabled  BOOLEAN := false;
  v_cfia_id       UUID;
  v_fund          public.charity_fiat_funds;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  SELECT COALESCE((pc.value #>> '{}')::BOOLEAN, false)
  INTO v_flag_enabled
  FROM public.platform_config pc
  WHERE pc.key = 'fiat_fund_cfia_activation_enabled';

  IF NOT COALESCE(v_flag_enabled, false) THEN
    RAISE EXCEPTION 'Charity fiat fund activation is disabled: feature flag fiat_fund_cfia_activation_enabled is false pending final CFIA legal text';
  END IF;

  IF p_charity_profile_id IS NULL THEN
    RAISE EXCEPTION 'charity_profile_id is required to verify CFIA acceptance';
  END IF;

  SELECT ca.id INTO v_cfia_id
  FROM public.cfia_acceptances ca
  WHERE ca.charity_profile_id = p_charity_profile_id
  ORDER BY ca.accepted_at DESC
  LIMIT 1;

  IF v_cfia_id IS NULL THEN
    RAISE EXCEPTION 'Cannot activate fiat fund: no recorded CFIA acceptance for charity_profile_id %', p_charity_profile_id;
  END IF;

  INSERT INTO public.charity_fiat_funds (
    charity_id,
    charity_profile_id,
    currency,
    status,
    cfia_acceptance_id,
    activated_at,
    activated_by
  )
  VALUES (
    p_charity_id,
    p_charity_profile_id,
    'USD',
    'active',
    v_cfia_id,
    now(),
    (SELECT auth.uid())
  )
  ON CONFLICT (charity_id, currency) DO UPDATE
  SET charity_profile_id = EXCLUDED.charity_profile_id,
      status = 'active',
      cfia_acceptance_id = EXCLUDED.cfia_acceptance_id,
      activated_at = COALESCE(public.charity_fiat_funds.activated_at, now()),
      activated_by = COALESCE(public.charity_fiat_funds.activated_by, (SELECT auth.uid()))
  RETURNING * INTO v_fund;

  RETURN v_fund;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_activate_charity_fiat_fund(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_activate_charity_fiat_fund(UUID, UUID) TO authenticated, service_role;

-- Admin RPC: append an immutable entry to a charity's fiat ledger
CREATE OR REPLACE FUNCTION public.admin_record_fiat_ledger_entry(
  p_charity_id           UUID,
  p_entry_type           TEXT,
  p_amount_cents         BIGINT,
  p_currency             TEXT DEFAULT 'USD',
  p_donation_id          UUID DEFAULT NULL,
  p_refund_id            UUID DEFAULT NULL,
  p_dispute_id           UUID DEFAULT NULL,
  p_disbursement_hold_id UUID DEFAULT NULL,
  p_external_reference   TEXT DEFAULT NULL,
  p_note                 TEXT DEFAULT NULL,
  p_metadata             JSONB DEFAULT '{}'::jsonb,
  p_occurred_at          TIMESTAMPTZ DEFAULT now()
)
RETURNS public.charity_fiat_ledger_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_fund_id UUID;
  v_entry   public.charity_fiat_ledger_entries;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  IF p_currency <> 'USD' THEN
    RAISE EXCEPTION 'Unsupported currency %: only USD is allowed under PPA §6.4', p_currency;
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'amount_cents must be a positive integer';
  END IF;

  -- Ensure a fund record exists (starts inactive until CFIA-activated)
  INSERT INTO public.charity_fiat_funds (charity_id, currency, status)
  VALUES (p_charity_id, 'USD', 'inactive')
  ON CONFLICT (charity_id, currency) DO NOTHING;

  SELECT id INTO v_fund_id
  FROM public.charity_fiat_funds
  WHERE charity_id = p_charity_id AND currency = 'USD';

  INSERT INTO public.charity_fiat_ledger_entries (
    fund_id,
    charity_id,
    entry_type,
    amount_cents,
    currency,
    donation_id,
    refund_id,
    dispute_id,
    disbursement_hold_id,
    external_reference,
    note,
    metadata,
    occurred_at,
    recorded_by
  )
  VALUES (
    v_fund_id,
    p_charity_id,
    p_entry_type,
    p_amount_cents,
    'USD',
    p_donation_id,
    p_refund_id,
    p_dispute_id,
    p_disbursement_hold_id,
    p_external_reference,
    p_note,
    COALESCE(p_metadata, '{}'::jsonb),
    COALESCE(p_occurred_at, now()),
    (SELECT auth.uid())
  )
  RETURNING * INTO v_entry;

  RETURN v_entry;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_fiat_ledger_entry(UUID, TEXT, BIGINT, TEXT, UUID, UUID, UUID, UUID, TEXT, TEXT, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_fiat_ledger_entry(UUID, TEXT, BIGINT, TEXT, UUID, UUID, UUID, UUID, TEXT, TEXT, JSONB, TIMESTAMPTZ) TO authenticated, service_role;
