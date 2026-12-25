-- =============================================================================
-- Account export and erasure checks (migrations 20261226010000 and 010100)
--
-- One transaction, rolled back; nothing persists. Run as the database owner on a
-- non-production project whose tables match production. Every row of the final
-- SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _ae_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _ae_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

-- An account with its profile, and a request that came due `p_age` ago.
CREATE FUNCTION pg_temp.add_account(p_email text, p_type text DEFAULT 'donor',
  p_age interval DEFAULT '1 day', p_confirmed boolean DEFAULT true)
RETURNS TABLE (user_id uuid, profile_id uuid, request_id uuid) LANGUAGE plpgsql AS $$
#variable_conflict use_column
BEGIN
  user_id := gen_random_uuid();
  INSERT INTO auth.users (id, instance_id, aud, role, email, email_confirmed_at)
  VALUES (user_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, CASE WHEN p_confirmed THEN now() END);
  INSERT INTO public.profiles AS p (user_id, type) VALUES (add_account.user_id, p_type) ON CONFLICT DO NOTHING;
  UPDATE public.profiles p SET type = p_type, name = 'Name of ' || p_email WHERE p.user_id = add_account.user_id
  RETURNING p.id INTO profile_id;
  INSERT INTO public.erasure_requests (user_id, status, scheduled_deletion_date)
  VALUES (add_account.user_id, 'pending', now() - p_age) RETURNING id INTO request_id;
  RETURN NEXT;
END;
$$;

-- The message a call fails with, or NULL when it works.
CREATE FUNCTION pg_temp.erase_error(p_request uuid)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.erase_account(p_request);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END;
$$;

DO $t$
DECLARE
  a record;
  other record;
  charity record;
  v_hours uuid;
  v_error text;
  v_left text;
  v_export jsonb;
BEGIN
  SELECT * INTO a FROM pg_temp.add_account('ada@example.invalid');
  SELECT * INTO other FROM pg_temp.add_account('other@example.invalid', 'donor', '-1 day');
  SELECT * INTO charity FROM pg_temp.add_account('charity@example.invalid', 'charity');

  -- Everything a donor and volunteer can leave behind
  INSERT INTO public.volunteer_applications (applicant_id, full_name, email, phone_number,
    date_of_birth, availability, commitment_type, experience, reference_contacts, location)
  VALUES (a.user_id, 'Ada Erased', 'ada@example.invalid', '555-0100', '1990-01-01',
      '{"days":["mon"]}', 'one-time', 'Ada was here', '[{"name":"Bob"}]', 'Paris'),
    (a.profile_id, 'Ada Erased', 'ada@example.invalid', '555-0100', NULL, '{}', 'one-time', NULL, NULL, NULL),
    (NULL, 'Ada Erased', 'Ada@example.invalid', '555-0100', NULL, '{}', 'one-time', NULL, NULL, NULL),
    (other.user_id, 'Other', 'other@example.invalid', '555-0199', NULL, '{}', 'one-time', NULL, NULL, NULL);
  INSERT INTO public.volunteer_verifications (applicant_id, verification_hash)
  VALUES (a.profile_id, '0xverified');
  INSERT INTO public.self_reported_hours (volunteer_id, activity_date, hours, activity_type,
    description, organization_name, validation_status, blockchain_tx_hash, sbt_token_id)
  VALUES (a.user_id, current_date - 10, 2, 'other',
    'Helped out at the shelter for two hours, serving food and cleaning up afterwards.',
    'Shelter', 'unvalidated', '0xhours', 7)
  RETURNING id INTO v_hours;
  INSERT INTO public.volunteer_hours (volunteer_id, charity_id, hours, description, date_performed, status)
  VALUES (a.profile_id, charity.profile_id, 3, 'Ada was here', current_date - 9, 'approved');
  INSERT INTO public.volunteer_profiles (user_id, full_name) VALUES (a.user_id, 'Ada Erased');
  INSERT INTO public.donations (donor_id, charity_id, amount, tx_hash)
  VALUES (a.profile_id, charity.profile_id, 25, '0xgift');
  INSERT INTO public.fiat_donations (donor_id, amount_cents, currency, status, disbursement_status,
    processor, transaction_id, donor_email, donor_name)
  VALUES (a.profile_id, 1000, 'USD', 'completed', 'pending', 'paypal', 'AE-1', 'ada@example.invalid', 'Ada Erased');
  INSERT INTO public.donation_consents (user_id, donation_type, consent_text_version, locale, donor_email)
  VALUES (a.user_id, 'fiat', 'v1', 'en', 'ada@example.invalid');
  INSERT INTO public.wallet_aliases (user_id, wallet_address, alias) VALUES (a.user_id, '0xada', 'ada');
  INSERT INTO public.charity_requests (ein, user_id, contact_email) VALUES ('000000001', a.user_id, 'ada@example.invalid');
  INSERT INTO public.removal_requests (user_id, reason) VALUES (a.user_id, 'Ada was here');
  INSERT INTO public.waitlist (email, signed_up_at) VALUES ('ada@example.invalid', now());
  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, ip_address)
  VALUES (a.user_id, 'UPDATE', 'other', gen_random_uuid(), '192.0.2.1');
  INSERT INTO auth.audit_log_entries (instance_id, id, payload, created_at, ip_address)
  VALUES ('00000000-0000-0000-0000-000000000000', gen_random_uuid(),
    jsonb_build_object('actor_id', a.user_id, 'actor_username', 'ada@example.invalid')::json, now(), '');

  v_export := public.export_account(a.user_id);
  SELECT string_agg(key, ', ' ORDER BY key) INTO v_left
  FROM jsonb_each(v_export) WHERE value IN ('null'::jsonb, '[]'::jsonb);
  PERFORM pg_temp.check_that('the export holds every record made above',
    v_left = 'charity_agreements, charity_representative, charity_wallets, crypto_donation_consents, '
      'donor_profile, endorsements_received, monthly_gifts, passkeys, preferences, skills', v_left);
  PERFORM pg_temp.check_that('the export includes every application',
    jsonb_array_length(v_export -> 'volunteer_applications') = 3);
  PERFORM pg_temp.check_that('the export holds nobody else',
    v_export::text NOT LIKE '%' || other.user_id || '%' AND v_export::text NOT LIKE '%other@example%');

  PERFORM public.erase_card_giving(a.user_id);
  v_error := pg_temp.erase_error(a.request_id);
  PERFORM pg_temp.check_that('a due donor account is erased', v_error IS NULL, v_error);

  -- Search every table, not only the ones we know about
  CREATE TEMP TABLE _left (t text) ON COMMIT DROP;
  FOR v_left IN
    SELECT format('INSERT INTO _left SELECT %L FROM %s x WHERE x::text ~* %L LIMIT 1', c.oid::regclass,
      c.oid::regclass, format('\mada@example|ada erased|ada was here|0xada|555-0100|%s|%s', a.user_id, a.profile_id))
    FROM pg_class c
    WHERE c.relkind = 'r' AND c.relnamespace IN ('public'::regnamespace, 'auth'::regnamespace)
  LOOP
    EXECUTE v_left;
  END LOOP;
  SELECT string_agg(t, ', ' ORDER BY t) INTO v_left FROM _left;
  PERFORM pg_temp.check_that('only the erasure records still name the account',
    v_left = 'audit_logs, deletion_audit_log, sbt_audit_log', v_left);
  PERFORM pg_temp.check_that('audit rows keep only the profile id', NOT EXISTS (
    SELECT 1 FROM public.audit_logs al WHERE al.record_id = a.profile_id
      AND (al.user_id IS NOT NULL OR al.old_data IS NOT NULL OR al.new_data IS NOT NULL)));

  PERFORM pg_temp.check_that('the crypto gift stays without its donor', EXISTS (
    SELECT 1 FROM public.donations WHERE tx_hash = '0xgift' AND donor_id IS NULL AND amount = 25));
  PERFORM pg_temp.check_that('the card gift stays without its donor', EXISTS (
    SELECT 1 FROM public.fiat_donations WHERE transaction_id = 'AE-1' AND donor_id IS NULL
      AND donor_name = '[deleted]' AND amount_cents = 1000));
  PERFORM pg_temp.check_that('all applications stay without the person', (
    SELECT count(*) = 3 FROM public.volunteer_applications
    WHERE email = '[deleted]' AND applicant_id IS NULL AND reference_contacts IS NULL));
  PERFORM pg_temp.check_that('the verification stays', EXISTS (
    SELECT 1 FROM public.volunteer_verifications WHERE verification_hash = '0xverified' AND applicant_id IS NULL));
  PERFORM pg_temp.check_that('the hours are gone', NOT EXISTS (
    SELECT 1 FROM public.self_reported_hours WHERE id = v_hours));
  PERFORM pg_temp.check_that('the blockchain reference is noted', EXISTS (
    SELECT 1 FROM public.deletion_audit_log WHERE user_id = a.user_id
      AND email_hash = encode(sha256('ada@example.invalid'::bytea), 'hex')
      AND blockchain_refs -> 0 ->> 'tx_hash' = '0xhours'));
  PERFORM pg_temp.check_that('other people are untouched', EXISTS (
    SELECT 1 FROM public.volunteer_applications WHERE applicant_id = other.user_id AND full_name = 'Other'));

  v_error := pg_temp.erase_error(other.request_id);
  PERFORM pg_temp.check_that('a request that is still waiting is refused', v_error LIKE '%not due%', v_error);
  UPDATE public.erasure_requests SET status = 'cancelled', scheduled_deletion_date = now() - interval '1 day'
  WHERE id = other.request_id;
  v_error := pg_temp.erase_error(other.request_id);
  PERFORM pg_temp.check_that('a cancelled request is refused', v_error LIKE '%not due%', v_error);
  v_error := pg_temp.erase_error(charity.request_id);
  PERFORM pg_temp.check_that('a charity account is refused', v_error LIKE '%by hand%'
    AND EXISTS (SELECT 1 FROM auth.users WHERE id = charity.user_id), v_error);

  -- Someone who signed up with an address they do not own
  INSERT INTO public.waitlist (email, signed_up_at) VALUES ('victim@example.invalid', now());
  SELECT * INTO a FROM pg_temp.add_account('victim@example.invalid', 'donor', '1 day', false);
  PERFORM pg_temp.check_that('an unconfirmed address exports nobody else''s records',
    public.export_account(a.user_id) -> 'waitlist' = 'null'::jsonb);
  v_error := pg_temp.erase_error(a.request_id);
  PERFORM pg_temp.check_that('an unconfirmed address erases nobody else''s records', v_error IS NULL
    AND EXISTS (SELECT 1 FROM public.waitlist WHERE email = 'victim@example.invalid'), v_error);

  PERFORM pg_temp.check_that('visitors cannot erase or export accounts',
    NOT has_function_privilege('authenticated', 'public.erase_account(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.erase_account(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.export_account(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.export_account(uuid)', 'EXECUTE'));
  PERFORM pg_temp.check_that('people can read but not write requests',
    has_table_privilege('authenticated', 'public.erasure_requests', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.erasure_requests', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.erasure_requests', 'UPDATE')
    AND has_table_privilege('authenticated', 'public.export_requests', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.export_requests', 'INSERT'));
END;
$t$;

SELECT * FROM _ae_results;

ROLLBACK;
