-- =============================================================================
-- GP-79 / GP-48 verification script
--
-- Run AFTER migration 20261130000000 (and 20261130000001 for the PPA 2.2
-- checks), or paste the migrations above this block inside the same
-- transaction for a dry run. Everything runs in one transaction and is
-- rolled back; nothing persists.
--
-- Replace the two placeholders before running:
--   :donor_user_id  an active donor's auth.users.id
--   :admin_user_id  an active admin's auth.users.id
-- Every row of the final SELECT should read PASS.
--
-- To dry-run the migration itself, paste it between BEGIN and the first
-- statement below; the closing ROLLBACK undoes it.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _gp79_results (test text, result text) ON COMMIT DROP;
GRANT ALL ON _gp79_results TO authenticated;

-- T1-T4: own-row writes as a donor -------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':donor_user_id', 'role', 'authenticated')::text, true);

DO $t$
BEGIN
  BEGIN
    UPDATE public.profiles SET type = 'admin' WHERE user_id = auth.uid();
    INSERT INTO _gp79_results VALUES ('T1 donor sets own profiles.type = admin', 'FAIL: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T1 donor sets own profiles.type = admin', 'PASS: ' || sqlerrm);
  END;

  BEGIN
    UPDATE public.profiles SET user_status = 'active' WHERE user_id = auth.uid();
    INSERT INTO _gp79_results VALUES ('T2 donor writes own user_status', 'FAIL: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T2 donor writes own user_status', 'PASS: ' || sqlerrm);
  END;

  BEGIN
    UPDATE public.profiles SET meta = coalesce(meta, '{}'::jsonb) WHERE user_id = auth.uid();
    INSERT INTO _gp79_results VALUES ('T3 donor updates own meta',
      CASE WHEN FOUND THEN 'PASS: allowed' ELSE 'FAIL: no row updated' END);
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T3 donor updates own meta', 'FAIL: ' || sqlerrm);
  END;

  BEGIN
    INSERT INTO public.profiles (user_id, type) VALUES (gen_random_uuid(), 'admin');
    INSERT INTO _gp79_results VALUES ('T4 insert a profile with type admin', 'FAIL: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T4 insert a profile with type admin', 'PASS: ' || sqlerrm);
  END;

  BEGIN
    DELETE FROM public.profiles WHERE user_id = auth.uid();
    INSERT INTO _gp79_results VALUES ('T5 donor deletes own profile',
      CASE WHEN FOUND THEN 'FAIL: deleted' ELSE 'PASS: no row deleted' END);
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T5 donor deletes own profile', 'PASS: ' || sqlerrm);
  END;
END;
$t$;

-- T6: donor carrying a forged user_metadata admin claim -----------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':donor_user_id', 'role', 'authenticated',
                    'user_metadata', json_build_object('type', 'admin'))::text, true);

DO $t$
DECLARE n integer;
BEGIN
  INSERT INTO _gp79_results VALUES ('T6a is_admin_user() with forged claim',
    CASE WHEN public.is_admin_user() THEN 'FAIL: true' ELSE 'PASS: false' END);

  BEGIN
    PERFORM public.get_admin_dashboard_stats();
    INSERT INTO _gp79_results VALUES ('T6b admin RPC with forged claim', 'FAIL: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T6b admin RPC with forged claim', 'PASS: ' || sqlerrm);
  END;

  SELECT count(*) INTO n FROM public.charity_verifications;
  INSERT INTO _gp79_results VALUES ('T6c read charity_verifications with forged claim',
    CASE WHEN n = 0 THEN 'PASS: 0 rows visible' ELSE 'FAIL: ' || n || ' rows visible' END);

  UPDATE public.charity_verifications SET review_notes = review_notes;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO _gp79_results VALUES ('T6d update charity_verifications with forged claim',
    CASE WHEN n = 0 THEN 'PASS: 0 rows updated' ELSE 'FAIL: ' || n || ' rows updated' END);
EXCEPTION WHEN others THEN
  INSERT INTO _gp79_results VALUES ('T6 block', 'PASS (denied): ' || sqlerrm);
END;
$t$;

-- T7: the real admin keeps admin ----------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':admin_user_id', 'role', 'authenticated')::text, true);

DO $t$
BEGIN
  INSERT INTO _gp79_results VALUES ('T7a is_admin_user() for real admin',
    CASE WHEN public.is_admin_user() THEN 'PASS: true' ELSE 'FAIL: false' END);
  BEGIN
    PERFORM public.get_admin_dashboard_stats();
    INSERT INTO _gp79_results VALUES ('T7b admin RPC for real admin', 'PASS: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T7b admin RPC for real admin', 'FAIL: ' || sqlerrm);
  END;
END;
$t$;

RESET ROLE;

-- T8: sign-up with type admin creates a donor ----------------------------------
DO $t$
DECLARE v_id uuid := gen_random_uuid(); v_type text;
BEGIN
  INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data)
  VALUES (v_id, 'gp79-check-' || v_id || '@example.invalid', 'authenticated',
          'authenticated', '{"type":"admin"}'::jsonb);
  SELECT type INTO v_type FROM public.profiles WHERE user_id = v_id;
  INSERT INTO _gp79_results VALUES ('T8 sign-up metadata type=admin',
    CASE WHEN v_type = 'donor' THEN 'PASS: profile type donor'
         ELSE 'FAIL: profile type ' || coalesce(v_type, 'NULL') END);
END;
$t$;

-- T9: no function or policy still trusts user_metadata.type --------------------
INSERT INTO _gp79_results
SELECT 'T9 functions reading user_metadata.type',
       CASE WHEN count(*) = 0 THEN 'PASS: none'
            ELSE 'FAIL: ' || string_agg(p.oid::regprocedure::text, ', ') END
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosrc ~* $re$'user_metadata'\s*(::\s*text\s*)?\)?\s*->>\s*'type'$re$;

INSERT INTO _gp79_results
SELECT 'T9 policies reading user_metadata.type',
       CASE WHEN count(*) = 0 THEN 'PASS: none'
            ELSE 'FAIL: ' || string_agg(schemaname || '.' || tablename || ':' || policyname, ', ') END
FROM pg_policies
WHERE coalesce(qual, '') || coalesce(with_check, '') ~* $re$'user_metadata'(::text)?\)?\s*->>\s*'type'$re$;

-- T10: the guard trigger holds even if a later change re-grants UPDATE --------
GRANT UPDATE ON public.profiles TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':donor_user_id', 'role', 'authenticated')::text, true);

DO $t$
BEGIN
  BEGIN
    UPDATE public.profiles SET type = 'admin' WHERE user_id = auth.uid();
    INSERT INTO _gp79_results VALUES ('T10 type change after a table-wide re-grant', 'FAIL: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _gp79_results VALUES ('T10 type change after a table-wide re-grant', 'PASS: ' || sqlerrm);
  END;
END;
$t$;

RESET ROLE;

SELECT test, result FROM _gp79_results ORDER BY test;

ROLLBACK;
