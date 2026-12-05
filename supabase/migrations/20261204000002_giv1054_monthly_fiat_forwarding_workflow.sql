-- =============================================================================
-- GIV-1054 (MVP-OPS-02): Monthly fiat-forwarding admin workflow
--
-- Manual-at-MVP record-keeping and admin batch workflow built on top of the
-- GIV-1053 (MVP-OPS-05) per-charity fiat fund & append-only ledger schema.
--
-- Features:
--   1. Configurable PPA §6.4 rules in platform_config + immutable snapshot
--      per monthly forwarding run (USD 10 min, >= 14 days holding period,
--      typical 15-45 days disbursement window, USD only).
--   2. Monthly forwarding runs & per-charity grant records (period, charity,
--      cleared contributions, fees, net grant, ACH/wire method + reference).
--   3. Strict state machine pending -> approved -> sent -> settled | failed
--      enforced by trigger + RPC, with immutable append-only audit log.
--   4. Syncs normalized fiat_donations.disbursement_status and posts 'grant'
--      (and 'fee') entries to charity_fiat_ledger_entries on settlement.
--   5. Charity-facing read access (RLS + RPC) so CharityPortal reflects run
--      status in real time.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Configurable PPA §6.4 rules in platform_config
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_config (key, value, description) VALUES
  ('ppa_6_4_min_grant_cents', '1000'::jsonb, 'PPA §6.4 minimum net fiat grant amount in USD cents ($10.00). Balances below roll over.'),
  ('ppa_6_4_holding_period_days', '14'::jsonb, 'PPA §6.4 minimum days a fiat contribution must clear before inclusion in a monthly grant (>=14 days).'),
  ('ppa_6_4_typical_disbursement_min_days', '15'::jsonb, 'PPA §6.4 typical disbursement window lower bound in days (15-45 days).'),
  ('ppa_6_4_typical_disbursement_max_days', '45'::jsonb, 'PPA §6.4 typical disbursement window upper bound in days (15-45 days).'),
  ('ppa_6_4_allowed_currencies', '["USD"]'::jsonb, 'PPA §6.4 supported fiat forwarding currencies (USD only at MVP).')
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Monthly forwarding runs table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiat_forwarding_runs (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  period_label       TEXT        NOT NULL
    CONSTRAINT fiat_forwarding_runs_period_label_check CHECK (length(btrim(period_label)) > 0),
  period_start       TIMESTAMPTZ NOT NULL,
  period_end         TIMESTAMPTZ NOT NULL,
  status             TEXT        NOT NULL DEFAULT 'open'
    CONSTRAINT fiat_forwarding_runs_status_check CHECK (status IN ('open', 'in_progress', 'completed', 'cancelled')),
  ppa_rules_snapshot JSONB       NOT NULL,
  notes              TEXT,
  created_by         UUID        REFERENCES auth.users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fiat_forwarding_runs_period_order CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_runs_period
  ON public.fiat_forwarding_runs (period_label DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_runs_status
  ON public.fiat_forwarding_runs (status);

COMMENT ON TABLE public.fiat_forwarding_runs IS
  'Monthly manual-at-MVP fiat forwarding batch runs (GIV-1054 / MVP-OPS-02). '
  'Records the period and an immutable snapshot of PPA §6.4 rules in effect.';

-- -----------------------------------------------------------------------------
-- 3. Per-charity forwarding grants table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiat_forwarding_grants (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id                      UUID        NOT NULL REFERENCES public.fiat_forwarding_runs(id) ON DELETE RESTRICT,
  fund_id                     UUID        NOT NULL REFERENCES public.charity_fiat_funds(id) ON DELETE RESTRICT,
  charity_id                  UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  period_label                TEXT        NOT NULL,
  currency                    TEXT        NOT NULL DEFAULT 'USD'
    CONSTRAINT fiat_forwarding_grants_currency_check CHECK (currency = 'USD'),
  cleared_contributions_cents BIGINT      NOT NULL
    CONSTRAINT fiat_forwarding_grants_cleared_check CHECK (cleared_contributions_cents >= 0),
  fees_cents                  BIGINT      NOT NULL DEFAULT 0
    CONSTRAINT fiat_forwarding_grants_fees_check CHECK (fees_cents >= 0),
  dispute_holds_cents         BIGINT      NOT NULL DEFAULT 0
    CONSTRAINT fiat_forwarding_grants_holds_check CHECK (dispute_holds_cents >= 0),
  net_grant_cents             BIGINT      NOT NULL
    CONSTRAINT fiat_forwarding_grants_net_check CHECK (net_grant_cents > 0),
  donation_count              INTEGER     NOT NULL DEFAULT 0
    CONSTRAINT fiat_forwarding_grants_donation_count_check CHECK (donation_count >= 0),
  status                      TEXT        NOT NULL DEFAULT 'pending'
    CONSTRAINT fiat_forwarding_grants_status_check CHECK (status IN ('pending', 'approved', 'sent', 'settled', 'failed')),
  payment_method              TEXT
    CONSTRAINT fiat_forwarding_grants_method_check CHECK (payment_method IS NULL OR payment_method IN ('ach', 'wire')),
  payment_reference           TEXT,
  failure_reason              TEXT,
  notes                       TEXT,
  approved_by                 UUID        REFERENCES auth.users(id),
  approved_at                 TIMESTAMPTZ,
  sent_by                     UUID        REFERENCES auth.users(id),
  sent_at                     TIMESTAMPTZ,
  settled_by                  UUID        REFERENCES auth.users(id),
  settled_at                  TIMESTAMPTZ,
  failed_by                   UUID        REFERENCES auth.users(id),
  failed_at                   TIMESTAMPTZ,
  ledger_entry_id             UUID        REFERENCES public.charity_fiat_ledger_entries(id) ON DELETE RESTRICT,
  created_by                  UUID        REFERENCES auth.users(id),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_fiat_forwarding_grants_run_charity UNIQUE (run_id, charity_id),
  CONSTRAINT chk_fiat_forwarding_grants_sent_requires_method_ref
    CHECK (
      status NOT IN ('sent', 'settled')
      OR (payment_method IN ('ach', 'wire') AND payment_reference IS NOT NULL AND length(btrim(payment_reference)) > 0)
    ),
  CONSTRAINT chk_fiat_forwarding_grants_failed_requires_reason
    CHECK (
      status <> 'failed'
      OR (failure_reason IS NOT NULL AND length(btrim(failure_reason)) > 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_grants_run_id
  ON public.fiat_forwarding_grants (run_id);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_grants_charity_id
  ON public.fiat_forwarding_grants (charity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_grants_status
  ON public.fiat_forwarding_grants (status);

-- Link ledger entries back to forwarding grants (1 grant ledger entry per grant)
ALTER TABLE public.charity_fiat_ledger_entries
  ADD COLUMN IF NOT EXISTS forwarding_grant_id UUID
    REFERENCES public.fiat_forwarding_grants(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_charity_fiat_ledger_grant_entry
  ON public.charity_fiat_ledger_entries (forwarding_grant_id)
  WHERE entry_type = 'grant' AND forwarding_grant_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. Grant-to-donation mapping table (prevents double-forwarding)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiat_forwarding_grant_donations (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id     UUID        NOT NULL REFERENCES public.fiat_forwarding_grants(id) ON DELETE CASCADE,
  donation_id  UUID        NOT NULL REFERENCES public.fiat_donations(id) ON DELETE RESTRICT,
  amount_cents BIGINT      NOT NULL CHECK (amount_cents > 0),
  is_active    BOOLEAN     NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_grant_donations_grant_id
  ON public.fiat_forwarding_grant_donations (grant_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fiat_forwarding_active_donation
  ON public.fiat_forwarding_grant_donations (donation_id)
  WHERE is_active = true;

-- -----------------------------------------------------------------------------
-- 5. Immutable append-only forwarding audit log
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fiat_forwarding_audit_log (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id          UUID        NOT NULL REFERENCES public.fiat_forwarding_grants(id) ON DELETE RESTRICT,
  run_id            UUID        NOT NULL REFERENCES public.fiat_forwarding_runs(id) ON DELETE RESTRICT,
  charity_id        UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  from_status       TEXT,
  to_status         TEXT        NOT NULL
    CONSTRAINT fiat_forwarding_audit_to_status_check CHECK (to_status IN ('pending', 'approved', 'sent', 'settled', 'failed')),
  actor_id          UUID        REFERENCES auth.users(id),
  payment_method    TEXT,
  payment_reference TEXT,
  note              TEXT,
  metadata          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_audit_grant_id
  ON public.fiat_forwarding_audit_log (grant_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_fiat_forwarding_audit_run_id
  ON public.fiat_forwarding_audit_log (run_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.trg_fiat_forwarding_audit_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'fiat_forwarding_audit_log is immutable; % operations are forbidden', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS enforce_fiat_forwarding_audit_immutable ON public.fiat_forwarding_audit_log;
CREATE TRIGGER enforce_fiat_forwarding_audit_immutable
  BEFORE UPDATE OR DELETE ON public.fiat_forwarding_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fiat_forwarding_audit_immutable();

-- -----------------------------------------------------------------------------
-- 6. State-machine & updated_at triggers on runs and grants
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_set_fiat_forwarding_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_fiat_forwarding_runs_updated_at ON public.fiat_forwarding_runs;
CREATE TRIGGER set_fiat_forwarding_runs_updated_at
  BEFORE UPDATE ON public.fiat_forwarding_runs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_fiat_forwarding_updated_at();

DROP TRIGGER IF EXISTS set_fiat_forwarding_grants_updated_at ON public.fiat_forwarding_grants;
CREATE TRIGGER set_fiat_forwarding_grants_updated_at
  BEFORE UPDATE ON public.fiat_forwarding_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_set_fiat_forwarding_updated_at();

-- Strict state machine guard: pending -> approved -> sent -> settled | failed
CREATE OR REPLACE FUNCTION public.trg_validate_fiat_forwarding_grant_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'pending' AND NEW.status IN ('approved', 'failed') THEN
    RETURN NEW;
  ELSIF OLD.status = 'approved' AND NEW.status IN ('sent', 'failed') THEN
    RETURN NEW;
  ELSIF OLD.status = 'sent' AND NEW.status IN ('settled', 'failed') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid fiat forwarding grant transition: % -> % (allowed: pending->approved->sent->settled|failed)',
    OLD.status, NEW.status;
END;
$$;

DROP TRIGGER IF EXISTS validate_fiat_forwarding_grant_transition ON public.fiat_forwarding_grants;
CREATE TRIGGER validate_fiat_forwarding_grant_transition
  BEFORE UPDATE OF status ON public.fiat_forwarding_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_validate_fiat_forwarding_grant_transition();

-- -----------------------------------------------------------------------------
-- 7. Row-Level Security
-- -----------------------------------------------------------------------------
ALTER TABLE public.fiat_forwarding_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiat_forwarding_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiat_forwarding_grant_donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiat_forwarding_audit_log ENABLE ROW LEVEL SECURITY;

-- Runs: admin + service_role
DROP POLICY IF EXISTS "fiat_forwarding_runs_admin_select" ON public.fiat_forwarding_runs;
CREATE POLICY "fiat_forwarding_runs_admin_select"
  ON public.fiat_forwarding_runs
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin_user()));

DROP POLICY IF EXISTS "fiat_forwarding_runs_service_all" ON public.fiat_forwarding_runs;
CREATE POLICY "fiat_forwarding_runs_service_all"
  ON public.fiat_forwarding_runs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Grants: admin + owning charity + service_role
DROP POLICY IF EXISTS "fiat_forwarding_grants_admin_select" ON public.fiat_forwarding_grants;
CREATE POLICY "fiat_forwarding_grants_admin_select"
  ON public.fiat_forwarding_grants
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin_user()));

DROP POLICY IF EXISTS "fiat_forwarding_grants_charity_owner_select" ON public.fiat_forwarding_grants;
CREATE POLICY "fiat_forwarding_grants_charity_owner_select"
  ON public.fiat_forwarding_grants
  FOR SELECT
  TO authenticated
  USING (
    charity_id IN (
      SELECT p.id FROM public.profiles p
      WHERE p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "fiat_forwarding_grants_service_all" ON public.fiat_forwarding_grants;
CREATE POLICY "fiat_forwarding_grants_service_all"
  ON public.fiat_forwarding_grants
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Grant donations: admin + service_role
DROP POLICY IF EXISTS "fiat_forwarding_grant_donations_admin_select" ON public.fiat_forwarding_grant_donations;
CREATE POLICY "fiat_forwarding_grant_donations_admin_select"
  ON public.fiat_forwarding_grant_donations
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin_user()));

DROP POLICY IF EXISTS "fiat_forwarding_grant_donations_service_all" ON public.fiat_forwarding_grant_donations;
CREATE POLICY "fiat_forwarding_grant_donations_service_all"
  ON public.fiat_forwarding_grant_donations
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Audit log: admin SELECT + service_role SELECT/INSERT
DROP POLICY IF EXISTS "fiat_forwarding_audit_admin_select" ON public.fiat_forwarding_audit_log;
CREATE POLICY "fiat_forwarding_audit_admin_select"
  ON public.fiat_forwarding_audit_log
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin_user()));

DROP POLICY IF EXISTS "fiat_forwarding_audit_service_select" ON public.fiat_forwarding_audit_log;
CREATE POLICY "fiat_forwarding_audit_service_select"
  ON public.fiat_forwarding_audit_log
  FOR SELECT
  TO service_role
  USING (true);

DROP POLICY IF EXISTS "fiat_forwarding_audit_service_insert" ON public.fiat_forwarding_audit_log;
CREATE POLICY "fiat_forwarding_audit_service_insert"
  ON public.fiat_forwarding_audit_log
  FOR INSERT
  TO service_role
  WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- 8. RPCs: PPA §6.4 rules, preview, run creation, state transitions, listings,
--    and charity-facing disbursement status
-- -----------------------------------------------------------------------------

-- Internal helper to read active PPA §6.4 rules as JSONB
CREATE OR REPLACE FUNCTION public.get_ppa_6_4_rules_jsonb()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_min_grant_cents INTEGER := 1000;
  v_holding_days    INTEGER := 14;
  v_typical_min     INTEGER := 15;
  v_typical_max     INTEGER := 45;
  v_currencies      JSONB   := '["USD"]'::jsonb;
  v_val             JSONB;
BEGIN
  SELECT pc.value INTO v_val FROM public.platform_config pc WHERE pc.key = 'ppa_6_4_min_grant_cents';
  IF v_val IS NOT NULL THEN v_min_grant_cents := (v_val #>> '{}')::INTEGER; END IF;

  SELECT pc.value INTO v_val FROM public.platform_config pc WHERE pc.key = 'ppa_6_4_holding_period_days';
  IF v_val IS NOT NULL THEN v_holding_days := (v_val #>> '{}')::INTEGER; END IF;

  SELECT pc.value INTO v_val FROM public.platform_config pc WHERE pc.key = 'ppa_6_4_typical_disbursement_min_days';
  IF v_val IS NOT NULL THEN v_typical_min := (v_val #>> '{}')::INTEGER; END IF;

  SELECT pc.value INTO v_val FROM public.platform_config pc WHERE pc.key = 'ppa_6_4_typical_disbursement_max_days';
  IF v_val IS NOT NULL THEN v_typical_max := (v_val #>> '{}')::INTEGER; END IF;

  SELECT pc.value INTO v_val FROM public.platform_config pc WHERE pc.key = 'ppa_6_4_allowed_currencies';
  IF v_val IS NOT NULL THEN v_currencies := v_val; END IF;

  RETURN jsonb_build_object(
    'min_grant_cents', v_min_grant_cents,
    'holding_period_days', v_holding_days,
    'typical_disbursement_min_days', v_typical_min,
    'typical_disbursement_max_days', v_typical_max,
    'allowed_currencies', v_currencies,
    'currency_policy', 'USD_ONLY'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ppa_6_4_rules_jsonb() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ppa_6_4_rules_jsonb() TO authenticated, service_role;

-- Admin RPC: read active PPA §6.4 rules
CREATE OR REPLACE FUNCTION public.admin_get_fiat_forwarding_rules()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  RETURN public.get_ppa_6_4_rules_jsonb();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_fiat_forwarding_rules() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_fiat_forwarding_rules() TO authenticated, service_role;

-- Admin RPC: update configurable PPA §6.4 rules (USD-only enforced)
CREATE OR REPLACE FUNCTION public.admin_update_fiat_forwarding_rules(
  p_min_grant_cents               INTEGER,
  p_holding_period_days           INTEGER,
  p_typical_disbursement_min_days INTEGER,
  p_typical_disbursement_max_days INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id UUID := (SELECT auth.uid());
  v_old      JSONB;
  v_key      TEXT;
  v_new_val  JSONB;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  IF p_min_grant_cents IS NULL OR p_min_grant_cents < 100 THEN
    RAISE EXCEPTION 'min_grant_cents must be at least 100 ($1.00)';
  END IF;

  IF p_holding_period_days IS NULL OR p_holding_period_days < 0 THEN
    RAISE EXCEPTION 'holding_period_days must be >= 0';
  END IF;

  IF p_typical_disbursement_min_days IS NULL
     OR p_typical_disbursement_max_days IS NULL
     OR p_typical_disbursement_min_days < 1
     OR p_typical_disbursement_max_days < p_typical_disbursement_min_days THEN
    RAISE EXCEPTION 'typical disbursement window must have 1 <= min_days <= max_days';
  END IF;

  FOR v_key, v_new_val IN
    SELECT * FROM (VALUES
      ('ppa_6_4_min_grant_cents', to_jsonb(p_min_grant_cents)),
      ('ppa_6_4_holding_period_days', to_jsonb(p_holding_period_days)),
      ('ppa_6_4_typical_disbursement_min_days', to_jsonb(p_typical_disbursement_min_days)),
      ('ppa_6_4_typical_disbursement_max_days', to_jsonb(p_typical_disbursement_max_days))
    ) AS updates(k, v)
  LOOP
    SELECT pc.value INTO v_old FROM public.platform_config pc WHERE pc.key = v_key;

    INSERT INTO public.platform_config (key, value, updated_by, updated_at)
    VALUES (v_key, v_new_val, v_admin_id, now())
    ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_by = v_admin_id,
        updated_at = now();

    INSERT INTO public.platform_config_audit (config_key, old_value, new_value, admin_user_id)
    VALUES (v_key, v_old, v_new_val, v_admin_id);
  END LOOP;

  RETURN public.get_ppa_6_4_rules_jsonb();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_fiat_forwarding_rules(INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_fiat_forwarding_rules(INTEGER, INTEGER, INTEGER, INTEGER) TO authenticated, service_role;

-- Admin RPC: preview eligible charities & cleared USD contributions for a run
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
      COALESCE(SUM(dh.hold_amount_cents), 0)::BIGINT AS hold_cents
    FROM public.disbursement_holds dh
    WHERE dh.status = 'active'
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
    GREATEST(0, ed.total_cents - COALESCE(h.hold_cents, 0))::BIGINT AS net_eligible_cents,
    (GREATEST(0, ed.total_cents - COALESCE(h.hold_cents, 0)) >= v_min_grant) AS meets_minimum,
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

-- Admin RPC: create a monthly forwarding run and pending per-charity grants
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
    SELECT COALESCE(SUM(dh.hold_amount_cents), 0)::BIGINT
    INTO v_hold_cents
    FROM public.disbursement_holds dh
    WHERE dh.charity_id = v_charity.charity_id
      AND dh.status = 'active'
      AND dh.currency = 'USD';

    v_fee_cents := GREATEST(
      0,
      COALESCE((p_fees_by_charity ->> v_charity.charity_id::TEXT)::BIGINT, 0)
    );

    v_net_cents := v_charity.cleared_cents - v_fee_cents - v_hold_cents;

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
      v_net_cents,
      v_charity.donation_count,
      'pending',
      v_admin_id
    )
    RETURNING id INTO v_grant_id;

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

-- Admin RPC: transition a forwarding grant through pending -> approved -> sent -> settled | failed
CREATE OR REPLACE FUNCTION public.admin_transition_fiat_forwarding_grant(
  p_grant_id          UUID,
  p_to_status         TEXT,
  p_payment_method    TEXT DEFAULT NULL,
  p_payment_reference TEXT DEFAULT NULL,
  p_note              TEXT DEFAULT NULL
)
RETURNS public.fiat_forwarding_grants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin_id         UUID := (SELECT auth.uid());
  v_grant            public.fiat_forwarding_grants;
  v_updated          public.fiat_forwarding_grants;
  v_ledger_entry_id  UUID;
  v_remaining_open   INTEGER;
  v_effective_method TEXT;
  v_effective_ref    TEXT;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  SELECT * INTO v_grant
  FROM public.fiat_forwarding_grants
  WHERE id = p_grant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fiat forwarding grant % not found', p_grant_id;
  END IF;

  IF p_to_status = 'sent' THEN
    v_effective_method := COALESCE(p_payment_method, v_grant.payment_method);
    v_effective_ref := COALESCE(NULLIF(btrim(p_payment_reference), ''), v_grant.payment_reference);
    IF v_effective_method IS NULL OR v_effective_method NOT IN ('ach', 'wire') THEN
      RAISE EXCEPTION 'Transition to sent requires payment_method (ach or wire)';
    END IF;
    IF v_effective_ref IS NULL OR length(btrim(v_effective_ref)) = 0 THEN
      RAISE EXCEPTION 'Transition to sent requires a non-empty payment_reference';
    END IF;
  ELSIF p_to_status = 'failed' THEN
    IF p_note IS NULL OR length(btrim(p_note)) = 0 THEN
      RAISE EXCEPTION 'Transition to failed requires a failure reason in p_note';
    END IF;
  END IF;

  -- On settlement, post the immutable 'grant' (and optional 'fee') ledger entry
  IF p_to_status = 'settled' THEN
    INSERT INTO public.charity_fiat_ledger_entries (
      fund_id,
      charity_id,
      entry_type,
      amount_cents,
      currency,
      forwarding_grant_id,
      external_reference,
      note,
      occurred_at,
      recorded_by
    )
    VALUES (
      v_grant.fund_id,
      v_grant.charity_id,
      'grant',
      v_grant.net_grant_cents,
      'USD',
      v_grant.id,
      v_grant.payment_reference,
      COALESCE(p_note, 'Settled monthly fiat grant for period ' || v_grant.period_label),
      now(),
      v_admin_id
    )
    RETURNING id INTO v_ledger_entry_id;

    IF v_grant.fees_cents > 0 THEN
      INSERT INTO public.charity_fiat_ledger_entries (
        fund_id,
        charity_id,
        entry_type,
        amount_cents,
        currency,
        forwarding_grant_id,
        external_reference,
        note,
        occurred_at,
        recorded_by
      )
      VALUES (
        v_grant.fund_id,
        v_grant.charity_id,
        'fee',
        v_grant.fees_cents,
        'USD',
        v_grant.id,
        v_grant.payment_reference,
        'Forwarding fees for period ' || v_grant.period_label,
        now(),
        v_admin_id
      );
    END IF;
  END IF;

  -- Update grant (state-machine trigger validates allowed transitions)
  UPDATE public.fiat_forwarding_grants
  SET
    status = p_to_status,
    payment_method = COALESCE(v_effective_method, payment_method),
    payment_reference = COALESCE(v_effective_ref, payment_reference),
    failure_reason = CASE WHEN p_to_status = 'failed' THEN btrim(p_note) ELSE failure_reason END,
    notes = CASE WHEN p_note IS NOT NULL AND p_to_status <> 'failed' THEN p_note ELSE notes END,
    approved_by = CASE WHEN p_to_status = 'approved' THEN v_admin_id ELSE approved_by END,
    approved_at = CASE WHEN p_to_status = 'approved' THEN now() ELSE approved_at END,
    sent_by = CASE WHEN p_to_status = 'sent' THEN v_admin_id ELSE sent_by END,
    sent_at = CASE WHEN p_to_status = 'sent' THEN now() ELSE sent_at END,
    settled_by = CASE WHEN p_to_status = 'settled' THEN v_admin_id ELSE settled_by END,
    settled_at = CASE WHEN p_to_status = 'settled' THEN now() ELSE settled_at END,
    failed_by = CASE WHEN p_to_status = 'failed' THEN v_admin_id ELSE failed_by END,
    failed_at = CASE WHEN p_to_status = 'failed' THEN now() ELSE failed_at END,
    ledger_entry_id = COALESCE(v_ledger_entry_id, ledger_entry_id)
  WHERE id = p_grant_id
  RETURNING * INTO v_updated;

  -- Sync normalized disbursement_status on linked fiat_donations
  UPDATE public.fiat_donations fd
  SET disbursement_status = p_to_status,
      updated_at = now()
  WHERE fd.id IN (
    SELECT fgd.donation_id
    FROM public.fiat_forwarding_grant_donations fgd
    WHERE fgd.grant_id = p_grant_id
      AND fgd.is_active = true
  );

  -- If failed, deactivate grant-donation links so donations can be retried
  IF p_to_status = 'failed' THEN
    UPDATE public.fiat_forwarding_grant_donations
    SET is_active = false
    WHERE grant_id = p_grant_id;
  END IF;

  -- Append immutable audit log entry
  INSERT INTO public.fiat_forwarding_audit_log (
    grant_id,
    run_id,
    charity_id,
    from_status,
    to_status,
    actor_id,
    payment_method,
    payment_reference,
    note,
    metadata
  )
  VALUES (
    v_grant.id,
    v_grant.run_id,
    v_grant.charity_id,
    v_grant.status,
    p_to_status,
    v_admin_id,
    v_updated.payment_method,
    v_updated.payment_reference,
    p_note,
    jsonb_build_object(
      'net_grant_cents', v_grant.net_grant_cents,
      'ledger_entry_id', v_ledger_entry_id
    )
  );

  -- Update parent run status based on child grant states
  SELECT COUNT(*)::INTEGER INTO v_remaining_open
  FROM public.fiat_forwarding_grants g
  WHERE g.run_id = v_grant.run_id
    AND g.status NOT IN ('settled', 'failed');

  UPDATE public.fiat_forwarding_runs
  SET status = CASE WHEN v_remaining_open = 0 THEN 'completed' ELSE 'in_progress' END
  WHERE id = v_grant.run_id
    AND status <> 'cancelled';

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_transition_fiat_forwarding_grant(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_transition_fiat_forwarding_grant(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- Admin RPC: list monthly forwarding runs with aggregate totals
CREATE OR REPLACE FUNCTION public.admin_list_fiat_forwarding_runs(
  p_limit  INTEGER DEFAULT 25,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id                       UUID,
  period_label             TEXT,
  period_start             TIMESTAMPTZ,
  period_end               TIMESTAMPTZ,
  status                   TEXT,
  ppa_rules_snapshot       JSONB,
  notes                    TEXT,
  created_by               UUID,
  created_at               TIMESTAMPTZ,
  updated_at               TIMESTAMPTZ,
  grant_count              BIGINT,
  pending_count            BIGINT,
  approved_count           BIGINT,
  sent_count               BIGINT,
  settled_count            BIGINT,
  failed_count             BIGINT,
  total_cleared_cents      BIGINT,
  total_fees_cents         BIGINT,
  total_net_grant_cents    BIGINT,
  total_count              BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit  INTEGER := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.period_label,
    r.period_start,
    r.period_end,
    r.status,
    r.ppa_rules_snapshot,
    r.notes,
    r.created_by,
    r.created_at,
    r.updated_at,
    COUNT(g.id)::BIGINT AS grant_count,
    COUNT(g.id) FILTER (WHERE g.status = 'pending')::BIGINT AS pending_count,
    COUNT(g.id) FILTER (WHERE g.status = 'approved')::BIGINT AS approved_count,
    COUNT(g.id) FILTER (WHERE g.status = 'sent')::BIGINT AS sent_count,
    COUNT(g.id) FILTER (WHERE g.status = 'settled')::BIGINT AS settled_count,
    COUNT(g.id) FILTER (WHERE g.status = 'failed')::BIGINT AS failed_count,
    COALESCE(SUM(g.cleared_contributions_cents), 0)::BIGINT AS total_cleared_cents,
    COALESCE(SUM(g.fees_cents), 0)::BIGINT AS total_fees_cents,
    COALESCE(SUM(g.net_grant_cents), 0)::BIGINT AS total_net_grant_cents,
    COUNT(*) OVER()::BIGINT AS total_count
  FROM public.fiat_forwarding_runs r
  LEFT JOIN public.fiat_forwarding_grants g ON g.run_id = r.id
  GROUP BY r.id
  ORDER BY r.period_label DESC, r.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_fiat_forwarding_runs(INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_fiat_forwarding_runs(INTEGER, INTEGER) TO authenticated, service_role;

-- Admin RPC: get full detail for a single run (grants + immutable audit trail)
CREATE OR REPLACE FUNCTION public.admin_get_fiat_forwarding_run_detail(
  p_run_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run    JSONB;
  v_grants JSONB;
  v_audit  JSONB;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  SELECT to_jsonb(r) INTO v_run
  FROM public.fiat_forwarding_runs r
  WHERE r.id = p_run_id;

  IF v_run IS NULL THEN
    RAISE EXCEPTION 'Fiat forwarding run % not found', p_run_id;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(gr) ORDER BY gr.net_grant_cents DESC), '[]'::jsonb)
  INTO v_grants
  FROM (
    SELECT
      g.*,
      COALESCE(cp.name, p.meta->>'name', p.meta->>'organization_name', 'Charity ' || left(g.charity_id::TEXT, 8)) AS charity_name,
      f.status AS fund_status
    FROM public.fiat_forwarding_grants g
    LEFT JOIN public.charity_fiat_funds f ON f.id = g.fund_id
    LEFT JOIN public.profiles p ON p.id = g.charity_id
    LEFT JOIN public.charity_profiles cp ON cp.id = f.charity_profile_id
    WHERE g.run_id = p_run_id
  ) gr;

  SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC), '[]'::jsonb)
  INTO v_audit
  FROM public.fiat_forwarding_audit_log a
  WHERE a.run_id = p_run_id;

  RETURN jsonb_build_object(
    'run', v_run,
    'grants', v_grants,
    'audit_log', v_audit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_fiat_forwarding_run_detail(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_fiat_forwarding_run_detail(UUID) TO authenticated, service_role;

-- Charity-facing RPC: read own fiat forwarding grant status (used by CharityPortal)
CREATE OR REPLACE FUNCTION public.get_charity_fiat_forwarding_grants(
  p_charity_id UUID
)
RETURNS TABLE (
  id                          UUID,
  run_id                      UUID,
  period_label                TEXT,
  currency                    TEXT,
  cleared_contributions_cents BIGINT,
  fees_cents                  BIGINT,
  dispute_holds_cents         BIGINT,
  net_grant_cents             BIGINT,
  donation_count              INTEGER,
  status                      TEXT,
  payment_method              TEXT,
  payment_reference           TEXT,
  failure_reason              TEXT,
  approved_at                 TIMESTAMPTZ,
  sent_at                     TIMESTAMPTZ,
  settled_at                  TIMESTAMPTZ,
  failed_at                   TIMESTAMPTZ,
  created_at                  TIMESTAMPTZ,
  updated_at                  TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT public.is_admin_user() AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_charity_id AND p.user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Access denied: caller does not own charity %', p_charity_id;
  END IF;

  RETURN QUERY
  SELECT
    g.id,
    g.run_id,
    g.period_label,
    g.currency,
    g.cleared_contributions_cents,
    g.fees_cents,
    g.dispute_holds_cents,
    g.net_grant_cents,
    g.donation_count,
    g.status,
    g.payment_method,
    g.payment_reference,
    g.failure_reason,
    g.approved_at,
    g.sent_at,
    g.settled_at,
    g.failed_at,
    g.created_at,
    g.updated_at
  FROM public.fiat_forwarding_grants g
  WHERE g.charity_id = p_charity_id
  ORDER BY g.period_label DESC, g.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_charity_fiat_forwarding_grants(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_charity_fiat_forwarding_grants(UUID) TO authenticated, service_role;
