-- =============================================================================
-- Account erasure that works on the real schema, and runs every night
--
-- execute_gdpr_erasure named columns and a table that do not exist
-- (volunteer_applications.phone and .message, volunteer_verifications.volunteer_id,
-- charity_nominations), so every request failed. Even without that, the account
-- could not be deleted: other tables still pointed to it. The nightly job was
-- never scheduled either.
--
-- erase_account replaces it. It does everything in one transaction, so a failure
-- leaves the account whole and the next run tries again.
-- =============================================================================

-- A crypto gift is a financial record and stays, without its donor.
ALTER TABLE public.donations ALTER COLUMN donor_id DROP NOT NULL;

-- Requests are made and cancelled through the privacy-erasure function, which
-- sets the 30-day wait. Writing the table directly could skip that wait.
DROP POLICY IF EXISTS "Users can insert own erasure requests" ON public.erasure_requests;
DROP POLICY IF EXISTS "Users can cancel own erasure requests" ON public.erasure_requests;
REVOKE ALL ON public.erasure_requests FROM anon, authenticated;
GRANT SELECT ON public.erasure_requests TO authenticated;

DROP FUNCTION IF EXISTS public.execute_gdpr_erasure(UUID, TEXT);

-- -----------------------------------------------------------------------------
-- Delete the account behind a request whose 30-day wait is over
--
-- erase_card_giving must run first: it needs the account to find the gifts.
-- Accounts that act for a charity, and admins, are refused. Their records carry
-- the charity's books and wallets, so a person must hand those over first.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.erase_account(p_request_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_request public.erasure_requests%ROWTYPE;
  v_profile UUID;
  v_type    TEXT;
  v_address TEXT;
  v_email   TEXT;
  v_refs    JSONB;
  v_column  TEXT;
BEGIN
  SELECT * INTO v_request
  FROM public.erasure_requests er WHERE er.id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Erasure request not found';
  END IF;
  IF v_request.status NOT IN ('pending', 'processing')
     OR v_request.scheduled_deletion_date > now() THEN
    RAISE EXCEPTION 'Erasure request is not due';
  END IF;

  SELECT p.id, p.type INTO v_profile, v_type
  FROM public.profiles p WHERE p.user_id = v_request.user_id;

  IF v_type IN ('charity', 'admin')
     OR EXISTS (SELECT 1 FROM public.charity_profiles cp
                WHERE cp.claimed_by = v_request.user_id)
     OR EXISTS (SELECT 1 FROM public.charity_authorized_reps car
                WHERE car.rep_user_id = v_request.user_id) THEN
    RAISE EXCEPTION 'Charity and admin accounts must be erased by hand';
  END IF;

  -- Records without an account match only a confirmed address; otherwise anyone
  -- could erase the records of an address they do not own.
  SELECT lower(u.email),
         CASE WHEN u.email_confirmed_at IS NOT NULL THEN lower(u.email) END
  INTO v_address, v_email
  FROM auth.users u WHERE u.id = v_request.user_id;

  -- What is on a blockchain cannot be deleted, so keep a note of what it was.
  WITH refs AS (
    INSERT INTO public.sbt_audit_log
      (deleted_user_id, table_name, source_row_id, blockchain_tx_hash, token_id, token_type)
    SELECT v_request.user_id, 'self_reported_hours', srh.id,
           srh.blockchain_tx_hash, srh.sbt_token_id, 'SBT'
    FROM public.self_reported_hours srh
    WHERE srh.volunteer_id = v_request.user_id AND srh.blockchain_tx_hash IS NOT NULL
    RETURNING table_name, source_row_id, blockchain_tx_hash, token_id, token_type
  )
  SELECT jsonb_agg(jsonb_build_object(
    'table', refs.table_name, 'row_id', refs.source_row_id,
    'tx_hash', refs.blockchain_tx_hash, 'token_id', refs.token_id,
    'token_type', refs.token_type))
  INTO v_refs FROM refs;

  -- Kept without the person: applications, verifications, crypto gifts
  -- (The forms have written either the user id or the profile id as applicant.)
  -- The encrypted copies are missing from some databases, production included.
  FOR v_column IN
    SELECT c.column_name FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'volunteer_applications'
      AND c.column_name IN ('full_name_encrypted', 'email_encrypted', 'email_hmac', 'phone_encrypted')
  LOOP
    EXECUTE format(
      'UPDATE public.volunteer_applications SET %I = NULL
       WHERE applicant_id IN ($1, $2) OR (applicant_id IS NULL AND lower(email) = $3)', v_column)
    USING v_request.user_id, v_profile, v_email;
  END LOOP;

  UPDATE public.volunteer_applications va
  SET applicant_id = NULL, full_name = '[deleted]', email = '[deleted]',
      phone_number = NULL, date_of_birth = NULL, age_range = NULL,
      location = NULL, timezone = NULL, availability = '{}'::jsonb,
      experience = NULL, skills = NULL, certifications = NULL, interests = NULL,
      reference_contacts = NULL, work_samples = NULL
  WHERE va.applicant_id IN (v_request.user_id, v_profile)
     OR (va.applicant_id IS NULL AND lower(va.email) = v_email);

  UPDATE public.volunteer_verifications vv
  SET applicant_id = NULL WHERE vv.applicant_id = v_profile;

  UPDATE public.donations d SET donor_id = NULL WHERE d.donor_id = v_profile;

  UPDATE public.charity_requests cr
  SET user_id = NULL, contact_email = NULL
  WHERE cr.user_id = v_request.user_id OR lower(cr.contact_email) = v_email;

  -- Deleting the account does not reliably remove these
  DELETE FROM public.volunteer_hours vh WHERE vh.volunteer_id = v_profile;
  DELETE FROM public.volunteer_profiles vp WHERE vp.user_id = v_request.user_id;
  DELETE FROM public.wallet_aliases wa WHERE wa.user_id = v_request.user_id;
  DELETE FROM public.removal_requests rr WHERE rr.user_id = v_request.user_id;
  DELETE FROM public.waitlist w WHERE lower(w.email) = v_email;
  DELETE FROM public.passkey_challenges pc WHERE lower(pc.email) = v_email;
  DELETE FROM auth.audit_log_entries ale
  WHERE ale.payload ->> 'actor_id' = v_request.user_id::TEXT;

  -- Cascades to skills, endorsements and donor details. A trigger copies
  -- the deleted profile to audit_logs, so the audit rows are cleared after it.
  DELETE FROM public.profiles p WHERE p.id = v_profile;

  UPDATE public.audit_logs al
  SET user_id = NULL, old_data = NULL, new_data = NULL,
      ip_address = NULL, user_agent = NULL
  WHERE al.user_id = v_request.user_id
     OR (al.table_name = 'profiles' AND al.record_id = v_profile);

  INSERT INTO public.deletion_audit_log
    (user_id, email_hash, requested_at, processed_at, steps_completed,
     blockchain_refs, request_source)
  VALUES
    (v_request.user_id,
     encode(sha256(convert_to(COALESCE(v_address, ''), 'UTF8')), 'hex'),
     v_request.requested_at, now(),
     ARRAY['erase_card_giving', 'anonymize_volunteer_records',
           'anonymize_crypto_gifts', 'delete_profile', 'clear_audit_logs',
           'delete_auth_user'],
     v_refs, 'user_self_service');

  -- Cascades to sign-ins, passkeys, preferences, identities, self-reported
  -- hours, exports and the request itself.
  DELETE FROM auth.users u WHERE u.id = v_request.user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.erase_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_account(UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- Run the job every night
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.invoke_gdpr_erasure()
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
    url     := v_functions_url || '/gdpr-erasure-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body    := '{}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_gdpr_erasure() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_gdpr_erasure() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'gdpr-erasure-nightly', '0 2 * * *', 'SELECT public.invoke_gdpr_erasure()'
    );
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- The admin status card said "scheduled" when no job existed. Say so instead.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_gdpr_cron_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_scheduled BOOLEAN := false;
  v_schedule TEXT := '0 2 * * *';
  v_is_active BOOLEAN := false;
  v_last_run JSONB := NULL;
  v_recent_runs JSONB := '[]'::jsonb;
  v_pending_count INTEGER := 0;
  v_total_erased INTEGER := 0;
  v_last_audit_log TIMESTAMPTZ := NULL;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required' USING ERRCODE = '42501';
  END IF;

  -- 1. Inspect pg_cron configuration if available
  BEGIN
    SELECT active, schedule INTO v_is_active, v_schedule
    FROM cron.job
    WHERE jobname = 'gdpr-erasure-nightly'
    LIMIT 1;

    IF FOUND THEN
      v_is_scheduled := true;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- The cron schema is missing or closed to us
    v_is_scheduled := false;
  END;

  -- 2. Pending erasure requests count
  BEGIN
    SELECT COUNT(*) INTO v_pending_count
    FROM public.erasure_requests
    WHERE status = 'pending' AND scheduled_deletion_date <= NOW();
  EXCEPTION WHEN OTHERS THEN
    v_pending_count := 0;
  END;

  -- 3. Total processed erasures and latest audit log timestamp
  BEGIN
    SELECT COUNT(*), MAX(processed_at) INTO v_total_erased, v_last_audit_log
    FROM public.deletion_audit_log;
  EXCEPTION WHEN OTHERS THEN
    v_total_erased := 0;
    v_last_audit_log := NULL;
  END;

  -- 4. Check cron_job_runs for latest execution
  SELECT jsonb_build_object(
    'id', id,
    'jobName', job_name,
    'status', status,
    'startedAt', started_at,
    'completedAt', completed_at,
    'itemsProcessed', items_processed,
    'details', details,
    'errorMessage', error_message
  ) INTO v_last_run
  FROM public.cron_job_runs
  WHERE job_name = 'gdpr-erasure-nightly'
  ORDER BY started_at DESC
  LIMIT 1;

  -- Fallback to cron.job_run_details if cron_job_runs is empty
  IF v_last_run IS NULL THEN
    BEGIN
      SELECT jsonb_build_object(
        'jobName', 'gdpr-erasure-nightly',
        'status', CASE WHEN jrd.status = 'succeeded' THEN 'succeeded' ELSE 'failed' END,
        'startedAt', jrd.start_time,
        'completedAt', jrd.end_time,
        'itemsProcessed', 0,
        'errorMessage', jrd.return_message
      ) INTO v_last_run
      FROM cron.job_run_details jrd
      JOIN cron.job j ON j.jobid = jrd.jobid
      WHERE j.jobname = 'gdpr-erasure-nightly'
      ORDER BY jrd.start_time DESC
      LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  -- Fallback to deletion_audit_log if runs exist there
  IF v_last_run IS NULL AND v_last_audit_log IS NOT NULL THEN
    v_last_run := jsonb_build_object(
      'jobName', 'gdpr-erasure-nightly',
      'status', 'succeeded',
      'startedAt', v_last_audit_log,
      'completedAt', v_last_audit_log,
      'itemsProcessed', 1,
      'details', jsonb_build_object('source', 'deletion_audit_log')
    );
  END IF;

  -- 5. Recent runs history (last 10)
  SELECT COALESCE(jsonb_agg(r), '[]'::jsonb) INTO v_recent_runs
  FROM (
    SELECT
      id,
      job_name AS "jobName",
      status,
      started_at AS "startedAt",
      completed_at AS "completedAt",
      items_processed AS "itemsProcessed",
      details,
      error_message AS "errorMessage"
    FROM public.cron_job_runs
    WHERE job_name = 'gdpr-erasure-nightly'
    ORDER BY started_at DESC
    LIMIT 10
  ) r;

  RETURN jsonb_build_object(
    'jobName', 'gdpr-erasure-nightly',
    'isScheduled', v_is_scheduled,
    'isActive', COALESCE(v_is_active, false),
    'schedule', COALESCE(v_schedule, '0 2 * * *'),
    'lastRun', v_last_run,
    'recentRuns', v_recent_runs,
    'pendingErasuresCount', COALESCE(v_pending_count, 0),
    'totalErasuresProcessed', COALESCE(v_total_erased, 0),
    'lastErasureAt', v_last_audit_log,
    'checkedAt', NOW()
  );
END;
$$;
