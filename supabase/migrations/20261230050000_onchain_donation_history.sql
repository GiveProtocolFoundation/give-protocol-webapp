-- =============================================================================
-- Crypto donation history (MVP-DON-07, foundation-ops#38)
--
-- Nothing recorded a crypto gift: donor history and charity totals read
-- public.donations, and nothing wrote crypto gifts to it. Every ten minutes the
-- index-onchain-donations function now reads the gifts each donation contract
-- has recorded on its network.
--
--   onchain_contracts   the contracts to read, and how far each has been read
--   onchain_donations   every gift, exactly as its contract recorded it
--   donations           the same gift, once its charity and dollar value are
--                       known. The app's pages keep reading this table.
--
-- To follow a new contract, add a row to onchain_contracts. To read older
-- history, lower next_block: a gift already recorded is not recorded twice.
-- =============================================================================

CREATE TABLE public.onchain_contracts (
  chain_id        INTEGER NOT NULL,
  address         TEXT NOT NULL CHECK (address = lower(address)),
  version         TEXT NOT NULL CHECK (version IN ('v1', 'v3')),
  -- Gifts on a test network are recorded, but never reach public.donations.
  is_test         BOOLEAN NOT NULL,
  enabled         BOOLEAN NOT NULL DEFAULT true,
  next_block      BIGINT NOT NULL CHECK (next_block >= 0),
  added_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  run_started_at  TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_error      TEXT,
  PRIMARY KEY (chain_id, address)
);

CREATE TABLE public.onchain_donations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chain_id         INTEGER NOT NULL,
  contract_address TEXT NOT NULL,
  tx_hash          TEXT NOT NULL,
  log_index        INTEGER NOT NULL,
  block_number     BIGINT NOT NULL,
  donated_at       TIMESTAMPTZ NOT NULL,
  donation_ref     TEXT NOT NULL,
  cause_id         TEXT,
  donor_address    TEXT NOT NULL CHECK (donor_address = lower(donor_address)),
  charity_address  TEXT NOT NULL CHECK (charity_address = lower(charity_address)),
  token_address    TEXT NOT NULL CHECK (token_address = lower(token_address)),
  -- In the token's smallest unit. The gift is the two together.
  charity_units    NUMERIC(78, 0) NOT NULL,
  fee_units        NUMERIC(78, 0) NOT NULL,
  -- NULL when the token is not one the app offers
  token_symbol     TEXT,
  token_decimals   SMALLINT,
  -- Dollars per whole token when the gift was made
  usd_price        NUMERIC CHECK (usd_price > 0),
  donation_id      UUID UNIQUE REFERENCES public.donations(id) ON DELETE SET NULL,
  recorded_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (chain_id, tx_hash, log_index),
  FOREIGN KEY (chain_id, contract_address)
    REFERENCES public.onchain_contracts (chain_id, address)
);

CREATE INDEX onchain_donations_donor_idx ON public.onchain_donations (donor_address);

ALTER TABLE public.onchain_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onchain_donations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.onchain_contracts, public.onchain_donations FROM anon, authenticated;
GRANT ALL ON public.onchain_contracts, public.onchain_donations TO service_role;

-- Test deployments start at the block that created them. The first version's
-- contracts start on 2026-12-30, because free network access does not serve
-- their older history. They are to be retired, and are read until then so that
-- a gift sent to one is noticed.
INSERT INTO public.onchain_contracts (chain_id, address, version, is_test, next_block) VALUES
  (84532,    '0x309bae01f7a3937150fbf13b2fc23d13701d2dc7', 'v3', true,  77839966),
  (11155420, '0x309bae01f7a3937150fbf13b2fc23d13701d2dc7', 'v3', true,  53344421),
  (421614,   '0x309bae01f7a3937150fbf13b2fc23d13701d2dc7', 'v3', true,  342010983),
  (80002,    '0x309bae01f7a3937150fbf13b2fc23d13701d2dc7', 'v3', true,  56682222),
  (43113,    '0x309bae01f7a3937150fbf13b2fc23d13701d2dc7', 'v3', true,  63467576),
  (11155111, '0x234594f44f6039ee56249a7262372e9b3f46d072', 'v3', true,  12432162),
  (8453,     '0x712461a7dfc0bf480023bbcb492f97f7c9d40a54', 'v1', false, 76992122),
  (1,        '0x4b72749185af4d49bd239b8eb5d507ee235de926', 'v1', false, 26739406),
  (42161,    '0x4b72749185af4d49bd239b8eb5d507ee235de926', 'v1', false, 537890116),
  (137,      '0x4b72749185af4d49bd239b8eb5d507ee235de926', 'v1', false, 99922176),
  (43114,    '0x4b72749185af4d49bd239b8eb5d507ee235de926', 'v1', false, 104410534),
  (10,       '0xa399dca5133616c1eff8c0e9220c727d56c67b38', 'v1', false, 161495012);

-- -----------------------------------------------------------------------------
-- public.donations: `amount` and `amount_usd` are US dollars, as the reports
-- expect. The amount of the token goes in its own column.
-- -----------------------------------------------------------------------------
ALTER TABLE public.donations ADD COLUMN token_amount NUMERIC;
COMMENT ON COLUMN public.donations.token_amount IS
  'Whole tokens given, for a crypto gift. amount and amount_usd are US dollars.';

-- A crypto gift goes straight to the charity's own wallet. It counts as
-- received, and must never become a balance the charity can ask us to pay out.
CREATE OR REPLACE FUNCTION public.update_charity_balances()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_gift  public.donations := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  v_owed  NUMERIC := CASE WHEN v_gift.tx_hash IS NULL THEN v_gift.amount ELSE 0 END;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.charity_details AS cd
      (profile_id, name, description, category, total_received, available_balance)
    VALUES
      (v_gift.charity_id, 'New Charity', 'Charity description pending', 'Other',
       v_gift.amount, v_owed)
    ON CONFLICT (profile_id) DO UPDATE
      SET total_received = cd.total_received + v_gift.amount,
          available_balance = cd.available_balance + v_owed;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.charity_details cd
    SET total_received = GREATEST(0, cd.total_received - v_gift.amount),
        available_balance = GREATEST(0, cd.available_balance - v_owed)
    WHERE cd.profile_id = v_gift.charity_id;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Error in update_charity_balances: %', SQLERRM;
  RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- One reading run per contract at a time. A run that died is replaced after 15
-- minutes. Returns the first block to read, or NULL when there is nothing to do.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.start_onchain_index_run(p_chain_id INTEGER, p_address TEXT)
RETURNS BIGINT
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.onchain_contracts oc
  SET run_started_at = now()
  WHERE oc.chain_id = p_chain_id AND oc.address = p_address AND oc.enabled
    AND (oc.run_started_at IS NULL OR oc.run_started_at < now() - INTERVAL '15 minutes')
  RETURNING oc.next_block;
$$;

-- Saves the gifts a run found together with how far it read, so neither can be
-- saved without the other.
-- A run that was replaced may still finish late. Its gifts count, but it cannot
-- move the reading position back.
CREATE FUNCTION public.finish_onchain_index_run(
  p_chain_id INTEGER, p_address TEXT, p_next_block BIGINT, p_gifts JSONB, p_error TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_new INTEGER;
BEGIN
  INSERT INTO public.onchain_donations (
    chain_id, contract_address, tx_hash, log_index, block_number, donated_at,
    donation_ref, cause_id, donor_address, charity_address, token_address,
    charity_units, fee_units, token_symbol, token_decimals)
  SELECT p_chain_id, p_address, g.tx_hash, g.log_index, g.block_number, g.donated_at,
         g.donation_ref, g.cause_id, g.donor_address, g.charity_address, g.token_address,
         g.charity_units, g.fee_units, g.token_symbol, g.token_decimals
  FROM jsonb_to_recordset(p_gifts) AS g(
    tx_hash TEXT, log_index INTEGER, block_number BIGINT, donated_at TIMESTAMPTZ,
    donation_ref TEXT, cause_id TEXT, donor_address TEXT, charity_address TEXT,
    token_address TEXT, charity_units NUMERIC, fee_units NUMERIC,
    token_symbol TEXT, token_decimals SMALLINT)
  ON CONFLICT (chain_id, tx_hash, log_index) DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;

  UPDATE public.onchain_contracts oc
  SET next_block = GREATEST(oc.next_block, p_next_block),
      run_started_at = NULL,
      last_success_at = CASE WHEN p_error IS NULL THEN now() ELSE oc.last_success_at END,
      last_error = p_error
  WHERE oc.chain_id = p_chain_id AND oc.address = p_address;
  RETURN v_new;
END;
$$;

-- -----------------------------------------------------------------------------
-- Whose wallet is it? NULL when nobody's, or when two profiles claim it.
-- Both sources are written by the server after a check of the wallet.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.onchain_charity_profile(p_wallet TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN count(DISTINCT p.id) = 1 THEN (array_agg(p.id))[1] END
  FROM public.charity_profiles cp
  JOIN public.profiles p ON p.user_id = cp.claimed_by AND p.type = 'charity'
  WHERE lower(cp.wallet_address) = p_wallet
     -- A wallet it used before: the change that replaced it names both
     OR EXISTS (
       SELECT 1 FROM public.charity_wallet_designations_history h
       WHERE h.charity_profile_id = cp.id AND h.action = 'change_promoted'
         AND p_wallet IN (lower(h.previous_address), lower(h.new_address)));
$$;

CREATE FUNCTION public.onchain_donor_profile(p_wallet TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN count(DISTINCT p.id) = 1 THEN (array_agg(p.id))[1] END
  FROM public.user_identities ui
  JOIN public.profiles p ON p.user_id = ui.user_id AND p.type = 'donor'
  WHERE lower(ui.wallet_address) = p_wallet;
$$;

-- -----------------------------------------------------------------------------
-- Copies gifts to public.donations once the charity and the dollar value are
-- known, and names the donor once they link the wallet they gave from.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.publish_onchain_donations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gift  RECORD;
  v_id    UUID;
  v_count INTEGER := 0;
BEGIN
  FOR v_gift IN
    SELECT od.*, c.charity_id,
           (od.charity_units + od.fee_units) / power(10::NUMERIC, od.token_decimals) AS tokens
    FROM public.onchain_donations od
    JOIN public.onchain_contracts oc
      ON oc.chain_id = od.chain_id AND oc.address = od.contract_address AND NOT oc.is_test
    CROSS JOIN LATERAL (
      SELECT public.onchain_charity_profile(od.charity_address) AS charity_id) c
    WHERE od.donation_id IS NULL AND od.usd_price IS NOT NULL
      AND od.token_decimals IS NOT NULL AND c.charity_id IS NOT NULL
      AND od.charity_units + od.fee_units > 0
    ORDER BY od.donated_at
    FOR UPDATE OF od SKIP LOCKED
  LOOP
    INSERT INTO public.donations (
      donor_id, charity_id, amount, amount_usd, token_amount, token_symbol,
      chain_id, tx_hash, created_at)
    VALUES (
      public.onchain_donor_profile(v_gift.donor_address), v_gift.charity_id,
      v_gift.tokens * v_gift.usd_price, v_gift.tokens * v_gift.usd_price,
      v_gift.tokens, v_gift.token_symbol, v_gift.chain_id, v_gift.tx_hash,
      v_gift.donated_at)
    RETURNING id INTO v_id;
    UPDATE public.onchain_donations SET donation_id = v_id WHERE id = v_gift.id;
    v_count := v_count + 1;
  END LOOP;

  UPDATE public.donations d
  SET donor_id = m.donor_id
  FROM (
    SELECT od.donation_id, public.onchain_donor_profile(od.donor_address) AS donor_id
    FROM public.onchain_donations od
    JOIN public.donations d2 ON d2.id = od.donation_id AND d2.donor_id IS NULL
  ) m
  WHERE d.id = m.donation_id AND m.donor_id IS NOT NULL;
  RETURN v_count;
END;
$$;

-- -----------------------------------------------------------------------------
-- What needs a person
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.onchain_donation_alerts()
RETURNS TABLE (alert_type TEXT, severity TEXT, title TEXT, description TEXT,
               entity_id UUID, entity_type TEXT, created_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT 'onchain_index_stopped', 'high', 'Crypto Gifts Not Being Read',
         'Network ' || oc.chain_id || ', contract ' || oc.address || ': '
           || COALESCE(oc.last_error, 'no completed run'),
         NULL::UUID, 'onchain_contract', COALESCE(oc.last_success_at, oc.added_at)
  FROM public.onchain_contracts oc
  WHERE oc.enabled
    AND COALESCE(oc.last_success_at, oc.added_at) < now() - INTERVAL '6 hours'

  UNION ALL

  SELECT 'onchain_gift_not_shown', 'high', 'Crypto Gift Missing From Donation History',
         'Network ' || od.chain_id || ', transaction ' || od.tx_hash || ': '
           || CASE
                WHEN od.token_symbol IS NULL THEN 'token not known'
                WHEN od.usd_price IS NULL THEN 'no dollar price'
                ELSE 'no single charity uses wallet ' || od.charity_address
              END,
         od.id, 'onchain_donation', od.donated_at
  FROM public.onchain_donations od
  JOIN public.onchain_contracts oc
    ON oc.chain_id = od.chain_id AND oc.address = od.contract_address AND NOT oc.is_test
  WHERE od.donation_id IS NULL AND od.recorded_at < now() - INTERVAL '6 hours';
$$;

-- The admin alert list, unchanged except for its last block.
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

  -- Crypto gifts that need a person.
  RETURN QUERY
  SELECT oa.alert_type, oa.severity, oa.title, oa.description, oa.entity_id,
         oa.entity_type, oa.created_at, COUNT(*) OVER (PARTITION BY oa.alert_type)
  FROM public.onchain_donation_alerts() oa
  ORDER BY oa.created_at ASC;
END;
$$;

-- -----------------------------------------------------------------------------
-- Run every ten minutes, called like the other scheduled functions: secrets
-- come from the vault, and without them nothing is sent.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.invoke_index_onchain_donations()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_functions_url TEXT;
  v_cron_secret   TEXT;
BEGIN
  SELECT ds.decrypted_secret INTO v_functions_url
  FROM vault.decrypted_secrets ds WHERE ds.name = 'supabase_functions_url' LIMIT 1;
  SELECT ds.decrypted_secret INTO v_cron_secret
  FROM vault.decrypted_secrets ds WHERE ds.name = 'CRON_SHARED_SECRET' LIMIT 1;
  IF v_functions_url IS NULL OR v_cron_secret IS NULL THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_functions_url || '/index-onchain-donations',
    headers := jsonb_build_object(
      'Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body    := '{}'::jsonb
  );
END;
$$;

DO $$
DECLARE
  v_function TEXT;
BEGIN
  FOREACH v_function IN ARRAY ARRAY[
    'start_onchain_index_run(integer, text)',
    'finish_onchain_index_run(integer, text, bigint, jsonb, text)',
    'onchain_charity_profile(text)',
    'onchain_donor_profile(text)',
    'publish_onchain_donations()',
    'onchain_donation_alerts()',
    'invoke_index_onchain_donations()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', v_function);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', v_function);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'index-onchain-donations', '*/10 * * * *',
      'SELECT public.invoke_index_onchain_donations()'
    );
  END IF;
END;
$$;
