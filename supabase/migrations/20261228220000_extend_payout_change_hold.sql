-- Extend the 72-hour payout hold (PPA v3.1 sections 3.7 and 4.3). [MVP-CHR-07]
--
-- Before: only a change to an existing payout wallet waited 72 hours. A first
-- wallet went live on the first email click, nothing let a charity change its
-- authorized representative or second contact, and no job applied a change once
-- its hold ended.
--
-- After:
--   1. A first wallet waits out the same hold, in its own status, with crypto
--      gifts switched off until it ends.
--   2. charity_contact_changes holds changes to either contact for 72 hours,
--      starting when the new contact confirms their email address.
--   3. An hourly job applies whatever has finished its hold.

-- 1. First payout wallet ------------------------------------------------------

ALTER TABLE public.charity_profiles
  DROP CONSTRAINT IF EXISTS charity_profiles_wallet_designation_status_check;
ALTER TABLE public.charity_profiles
  ADD CONSTRAINT charity_profiles_wallet_designation_status_check
  CHECK (wallet_designation_status IN (
    'unset',
    'pending_signature_verification',
    'pending_email_confirmation',
    'pending_initial_cooldown',
    'active',
    'pending_change_cooldown'
  ));

COMMENT ON COLUMN public.charity_profiles.pending_wallet_address IS
  'A payout wallet that is not in use yet: waiting for the email confirmation '
  'or for its 72-hour hold to end.';
COMMENT ON COLUMN public.wallet_designation_confirmations.purpose IS
  'initial = first payout wallet; change = replacing the wallet in use. '
  'Confirming either one starts the 72-hour hold.';

-- 2. Contact changes ----------------------------------------------------------

CREATE TABLE public.charity_contact_changes (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  charity_profile_id UUID        NOT NULL REFERENCES public.charity_profiles(id) ON DELETE CASCADE,
  contact            TEXT        NOT NULL
    CHECK (contact IN ('authorized_representative', 'second_contact')),
  new_name           TEXT        NOT NULL,
  new_email          TEXT        NOT NULL,
  new_phone          TEXT,
  status             TEXT        NOT NULL DEFAULT 'pending_email_confirmation'
    CHECK (status IN ('pending_email_confirmation', 'hold', 'applied', 'cancelled', 'expired')),
  requested_by       UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  confirm_token_hash TEXT        NOT NULL UNIQUE,
  confirm_expires_at TIMESTAMPTZ NOT NULL,
  cancel_token_hash  TEXT        UNIQUE,
  hold_started_at    TIMESTAMPTZ,
  effective_at       TIMESTAMPTZ,
  resolved_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'hold'
         OR (hold_started_at IS NOT NULL
             AND effective_at >= hold_started_at + interval '72 hours'))
);

CREATE UNIQUE INDEX charity_contact_changes_one_open
  ON public.charity_contact_changes (charity_profile_id, contact)
  WHERE status IN ('pending_email_confirmation', 'hold');
CREATE INDEX charity_contact_changes_profile_created
  ON public.charity_contact_changes (charity_profile_id, created_at);

COMMENT ON TABLE public.charity_contact_changes IS
  'Requested changes to a charity''s authorized representative or second '
  'contact. Written only by the charity-contact-change and '
  'wallet-designation-promote-cooldown edge functions.';

ALTER TABLE public.charity_contact_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.charity_contact_changes FROM anon, authenticated;
GRANT ALL ON public.charity_contact_changes TO service_role;

-- At most five requests a day per charity, because each one emails an address
-- the caller chose. Locking the profile makes simultaneous requests queue, so
-- each count sees the rows before it.
CREATE FUNCTION public.limit_charity_contact_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.charity_profiles cp
  WHERE cp.id = NEW.charity_profile_id FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM public.charity_contact_changes cc
      WHERE cc.charity_profile_id = NEW.charity_profile_id
        AND cc.created_at > now() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'Too many contact change requests' USING ERRCODE = 'GP429';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.limit_charity_contact_changes() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER limit_charity_contact_changes
  BEFORE INSERT ON public.charity_contact_changes
  FOR EACH ROW EXECUTE FUNCTION public.limit_charity_contact_changes();

-- What the signed-in charity sees: both contacts and any open change.
CREATE FUNCTION public.get_my_charity_contacts()
RETURNS TABLE (
  contact       TEXT,
  name          TEXT,
  email         TEXT,
  phone         TEXT,
  change_status TEXT,
  new_name      TEXT,
  new_email     TEXT,
  effective_at  TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.contact, c.name, c.email, c.phone,
         cc.status, cc.new_name, cc.new_email, cc.effective_at
  FROM public.charity_profiles cp
  CROSS JOIN LATERAL (VALUES
    (1, 'authorized_representative', cp.authorized_signer_name::TEXT,
     cp.authorized_signer_email::TEXT, cp.authorized_signer_phone::TEXT),
    (2, 'second_contact', cp.second_contact_name::TEXT,
     cp.second_contact_email::TEXT, NULL::TEXT)
  ) AS c(sort, contact, name, email, phone)
  LEFT JOIN public.charity_contact_changes cc
    ON cc.charity_profile_id = cp.id
   AND cc.contact = c.contact
   AND (cc.status = 'hold'
        OR (cc.status = 'pending_email_confirmation' AND cc.confirm_expires_at > now()))
  WHERE cp.claimed_by = (SELECT auth.uid())
  ORDER BY c.sort;
$$;

REVOKE ALL ON FUNCTION public.get_my_charity_contacts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_charity_contacts() TO authenticated, service_role;

-- Applies one change whose hold has ended. A change does not outlive the
-- account that asked for it, and the two contacts must stay different people.
CREATE FUNCTION public.apply_charity_contact_change(p_change_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_change  public.charity_contact_changes%ROWTYPE;
  v_profile public.charity_profiles%ROWTYPE;
  v_other   TEXT;
BEGIN
  SELECT * INTO v_change
  FROM public.charity_contact_changes cc WHERE cc.id = p_change_id FOR UPDATE;
  IF NOT FOUND OR v_change.status <> 'hold' OR v_change.effective_at > now() THEN
    RETURN 'not_due';
  END IF;

  SELECT * INTO v_profile
  FROM public.charity_profiles cp WHERE cp.id = v_change.charity_profile_id FOR UPDATE;

  v_other := CASE v_change.contact
    WHEN 'authorized_representative' THEN v_profile.second_contact_email
    ELSE v_profile.authorized_signer_email
  END;
  IF v_change.requested_by IS NULL
     OR v_profile.claimed_by IS DISTINCT FROM v_change.requested_by
     OR lower(btrim(v_other)) = lower(btrim(v_change.new_email)) THEN
    UPDATE public.charity_contact_changes cc
    SET status = 'expired', resolved_at = now() WHERE cc.id = p_change_id;
    RETURN 'expired';
  END IF;

  IF v_change.contact = 'authorized_representative' THEN
    UPDATE public.charity_profiles cp
    SET authorized_signer_name  = v_change.new_name,
        authorized_signer_email = v_change.new_email,
        authorized_signer_phone = v_change.new_phone
    WHERE cp.id = v_profile.id;
  ELSE
    UPDATE public.charity_profiles cp
    SET second_contact_name        = v_change.new_name,
        second_contact_email       = v_change.new_email,
        second_contact_verified_at = v_change.hold_started_at
    WHERE cp.id = v_profile.id;
  END IF;

  UPDATE public.charity_contact_changes cc
  SET status = 'applied', resolved_at = now() WHERE cc.id = p_change_id;
  RETURN 'applied';
END;
$$;

REVOKE ALL ON FUNCTION public.apply_charity_contact_change(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_charity_contact_change(UUID) TO service_role;

-- 3. Hourly job ---------------------------------------------------------------

-- wallet-designation-promote-cooldown applies wallets and contacts whose hold
-- has ended and sends the wallet reminders; wallet-designation-recheck looks
-- for the signatures a Safe was still collecting.
CREATE FUNCTION public.invoke_payout_hold_jobs()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_functions_url TEXT;
  v_cron_secret   TEXT;
  v_function      TEXT;
BEGIN
  SELECT ds.decrypted_secret INTO v_functions_url
  FROM vault.decrypted_secrets ds WHERE ds.name = 'supabase_functions_url' LIMIT 1;
  SELECT ds.decrypted_secret INTO v_cron_secret
  FROM vault.decrypted_secrets ds WHERE ds.name = 'CRON_SHARED_SECRET' LIMIT 1;
  IF v_functions_url IS NULL OR v_cron_secret IS NULL THEN
    RETURN;
  END IF;

  FOREACH v_function IN ARRAY ARRAY[
    'wallet-designation-promote-cooldown', 'wallet-designation-recheck']
  LOOP
    PERFORM net.http_post(
      url     := v_functions_url || '/' || v_function,
      headers := jsonb_build_object(
        'Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
      body    := '{}'::jsonb
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_payout_hold_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_payout_hold_jobs() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'payout-hold-jobs-hourly', '40 * * * *',
      'SELECT public.invoke_payout_hold_jobs()'
    );
  END IF;
END;
$$;
