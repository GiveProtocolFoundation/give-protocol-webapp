-- =============================================================================
-- GIV-1112 verification & regression script
--
-- Run AFTER migration 20261204000000_giv1112_charity_profiles_rpc_pii_projection.sql
-- (or paste the migration between BEGIN and the first statement for a dry run).
-- Everything runs in one transaction and is rolled back; nothing persists.
--
-- Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _giv1112_results (test text, result text) ON COMMIT DROP;
GRANT ALL ON _giv1112_results TO anon, authenticated;

-- Seed a temporary unclaimed charity_profiles row with pre-populated signer &
-- second-contact PII to exercise the live anon/authenticated RPC call paths.
INSERT INTO public.charity_profiles (
  ein,
  name,
  status,
  authorized_signer_name,
  authorized_signer_title,
  authorized_signer_email,
  authorized_signer_phone,
  second_contact_name,
  second_contact_email,
  second_contact_verified_at
) VALUES (
  '99-9991112',
  'GIV-1112 Regression Charity',
  'unclaimed',
  'Alice Secret Signer',
  'Executive Director',
  'alice.signer@giv1112.invalid',
  '+1-555-0199',
  'Bob Second Contact',
  'bob.second@giv1112.invalid',
  NOW()
);

-- T1-T5: anon call path -------------------------------------------------------
SET LOCAL ROLE anon;

DO $t$
DECLARE
  v_row      JSONB;
  v_pii_keys TEXT[];
  v_val      TEXT;
BEGIN
  -- T1: anon calling get_or_create_charity_profile returns public fields and ZERO PII keys
  SELECT to_jsonb(r) INTO v_row
  FROM public.get_or_create_charity_profile('99-9991112') r
  LIMIT 1;

  IF v_row IS NULL THEN
    INSERT INTO _giv1112_results VALUES ('T1 anon get_or_create_charity_profile projection', 'FAIL: returned no row');
  ELSE
    SELECT array_agg(k) INTO v_pii_keys
    FROM jsonb_object_keys(v_row) AS k
    WHERE k ~ '^(authorized_signer_|second_contact_)';

    IF v_pii_keys IS NOT NULL THEN
      INSERT INTO _giv1112_results VALUES (
        'T1 anon get_or_create_charity_profile projection',
        'FAIL: leaked PII keys ' || array_to_string(v_pii_keys, ', ')
      );
    ELSIF v_row->>'ein' = '99-9991112' AND v_row->>'name' = 'GIV-1112 Regression Charity' THEN
      INSERT INTO _giv1112_results VALUES (
        'T1 anon get_or_create_charity_profile projection',
        'PASS: public projection returned with 0 PII keys'
      );
    ELSE
      INSERT INTO _giv1112_results VALUES (
        'T1 anon get_or_create_charity_profile projection',
        'FAIL: unexpected row payload'
      );
    END IF;
  END IF;

  -- T2: anon direct SELECT on signer / second-contact columns is denied
  BEGIN
    EXECUTE 'SELECT authorized_signer_email FROM public.charity_profiles WHERE ein = ''99-9991112''' INTO v_val;
    INSERT INTO _giv1112_results VALUES ('T2 anon direct SELECT authorized_signer_email', 'FAIL: allowed');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO _giv1112_results VALUES ('T2 anon direct SELECT authorized_signer_email', 'PASS: ' || sqlerrm);
  END;

  BEGIN
    EXECUTE 'SELECT second_contact_email FROM public.charity_profiles WHERE ein = ''99-9991112''' INTO v_val;
    INSERT INTO _giv1112_results VALUES ('T3 anon direct SELECT second_contact_email', 'FAIL: allowed');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO _giv1112_results VALUES ('T3 anon direct SELECT second_contact_email', 'PASS: ' || sqlerrm);
  END;

  -- T4: anon cannot execute claim_charity_profile or claim_charity_profile_by_signer_email
  BEGIN
    PERFORM * FROM public.claim_charity_profile(
      gen_random_uuid(), '99-9991112', 'A', 'a@b.invalid', NULL, NULL, 'B', 'b@b.invalid'
    );
    INSERT INTO _giv1112_results VALUES ('T4 anon execute claim_charity_profile', 'FAIL: allowed');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO _giv1112_results VALUES ('T4 anon execute claim_charity_profile', 'PASS: ' || sqlerrm);
  END;

  BEGIN
    PERFORM * FROM public.claim_charity_profile_by_signer_email();
    INSERT INTO _giv1112_results VALUES ('T5 anon execute claim_charity_profile_by_signer_email', 'FAIL: allowed');
  EXCEPTION WHEN insufficient_privilege THEN
    INSERT INTO _giv1112_results VALUES ('T5 anon execute claim_charity_profile_by_signer_email', 'PASS: ' || sqlerrm);
  END;
END;
$t$;

RESET ROLE;

-- T6-T9: Privilege & catalog verification (suitable for prod evidence) --------
INSERT INTO _giv1112_results
SELECT
  'T6 no table-level SELECT on charity_profiles for anon/authenticated/PUBLIC',
  CASE
    WHEN has_table_privilege('anon', 'public.charity_profiles', 'SELECT')
      OR has_table_privilege('authenticated', 'public.charity_profiles', 'SELECT')
      OR has_table_privilege('public', 'public.charity_profiles', 'SELECT')
    THEN 'FAIL: table-level SELECT granted'
    ELSE 'PASS: revoked'
  END;

INSERT INTO _giv1112_results
SELECT
  'T7 no PII column SELECT on charity_profiles for anon/authenticated/PUBLIC',
  CASE
    WHEN EXISTS (
      SELECT 1
      FROM unnest(ARRAY['anon', 'authenticated', 'public']) AS r(role_name)
      CROSS JOIN unnest(ARRAY[
        'authorized_signer_name',
        'authorized_signer_title',
        'authorized_signer_email',
        'authorized_signer_phone',
        'second_contact_name',
        'second_contact_email',
        'second_contact_verified_at'
      ]) AS c(col_name)
      WHERE has_column_privilege(r.role_name, 'public.charity_profiles', c.col_name, 'SELECT')
    )
    THEN 'FAIL: PII column SELECT still granted'
    ELSE 'PASS: all 7 PII columns revoked'
  END;

INSERT INTO _giv1112_results
SELECT
  'T8 no SECURITY DEFINER RPC returns SETOF charity_profiles to anon/authenticated/PUBLIC',
  CASE
    WHEN count(*) = 0 THEN 'PASS: none'
    ELSE 'FAIL: ' || string_agg(p.oid::regprocedure::text, ', ')
  END
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND p.prorettype = 'public.charity_profiles'::regtype
  AND (
    has_function_privilege('anon', p.oid, 'EXECUTE')
    OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
    OR has_function_privilege('public', p.oid, 'EXECUTE')
  );

INSERT INTO _giv1112_results
SELECT
  'T9 projection RPCs expose zero authorized_signer_*/second_contact_* OUT columns',
  CASE
    WHEN count(*) = 0 THEN 'PASS: none'
    ELSE 'FAIL: ' || string_agg(p.proname || '.' || a.arg_name, ', ')
  END
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL unnest(p.proargnames, p.proargmodes) AS a(arg_name, arg_mode)
WHERE n.nspname = 'public'
  AND p.proname IN (
    'get_or_create_charity_profile',
    'claim_charity_profile',
    'claim_charity_profile_by_signer_email'
  )
  AND a.arg_mode IN ('o', 't')
  AND a.arg_name ~ '^(authorized_signer_|second_contact_)';

SELECT test, result FROM _giv1112_results ORDER BY test;

ROLLBACK;
