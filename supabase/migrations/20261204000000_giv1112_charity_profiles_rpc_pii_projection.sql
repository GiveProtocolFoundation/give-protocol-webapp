-- =============================================================================
-- Migration: Close charity_profiles PII exposure via SECURITY DEFINER RPCs
-- GIV-1112 (GIV-398 / GIV-1050 / GIV-1101 follow-up):
--
-- Migration 20261027000000 closed the direct-table SELECT path on
-- charity_profiles by revoking table-level SELECT and granting SELECT only on
-- explicit non-PII columns. However, three SECURITY DEFINER RPCs still returned
-- `SETOF charity_profiles` (full row), bypassing column-level grants:
--   1. get_or_create_charity_profile(TEXT) — executable by `anon`! Any
--      anonymous caller could enumerate EINs and read authorized_signer_* and
--      second_contact_* PII.
--   2. claim_charity_profile(TEXT x7) — executable by `authenticated`; returns
--      the full row including any pre-populated importer signer PII.
--   3. claim_charity_profile_by_signer_email() — executable by `authenticated`;
--      returns the full row instead of a non-PII projection.
--
-- Fix:
--   - Drop and recreate all three RPCs with an explicit PII-free
--     `RETURNS TABLE (...)` projection matching the exact non-PII column list
--     granted in 20261027000000 (excluding authorized_signer_*, second_contact_*,
--     and internal wallet designation signature/message columns).
--   - Keep owner-only signer PII access behind get_my_charity_profile_signer().
--   - Explicitly revoke PUBLIC EXECUTE on all three RPCs and keep `anon`
--     revoked from claim_* and get_my_charity_profile_signer.
--   - Assert table/column grants, RPC return types, output column names, and
--     EXECUTE privileges at migration time so any regression fails loudly.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. get_or_create_charity_profile(TEXT) — PII-free projection
--    Must DROP first because PostgreSQL cannot change a function's return type
--    from `SETOF charity_profiles` to `TABLE(...)` via CREATE OR REPLACE.
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.get_or_create_charity_profile(TEXT);

CREATE FUNCTION public.get_or_create_charity_profile(lookup_ein TEXT)
RETURNS TABLE (
  id                              UUID,
  ein                             TEXT,
  name                            TEXT,
  mission                         TEXT,
  location                        TEXT,
  website                         TEXT,
  logo_url                        TEXT,
  banner_image_url                TEXT,
  photo_1_url                     TEXT,
  photo_2_url                     TEXT,
  photo_urls                      TEXT[],
  ntee_code                       TEXT,
  founded                         TEXT,
  irs_status                      TEXT,
  employees                       INTEGER,
  status                          TEXT,
  nominations_count               INTEGER,
  interested_donors_count         INTEGER,
  public_contact_email            TEXT,
  public_contact_phone            TEXT,
  claimed_by                      UUID,
  claimed_at                      TIMESTAMPTZ,
  verified_at                     TIMESTAMPTZ,
  created_at                      TIMESTAMPTZ,
  updated_at                      TIMESTAMPTZ,
  wallet_address                  TEXT,
  wallet_type                     TEXT,
  wallet_kind                     TEXT,
  payment_processor               TEXT,
  wallet_designation_status       TEXT,
  wallet_designated_at            TIMESTAMPTZ,
  pending_wallet_address          TEXT,
  pending_wallet_kind             TEXT,
  pending_wallet_started_at       TIMESTAMPTZ,
  pending_wallet_effective_at     TIMESTAMPTZ,
  pending_wallet_reminder_24h_at  TIMESTAMPTZ,
  pending_wallet_reminder_48h_at  TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ein        TEXT;
  v_digits     TEXT;
  v_hyphenated TEXT;
  v_profile_id UUID;
  v_org        RECORD;
BEGIN
  v_ein := trim(COALESCE(lookup_ein, ''));

  IF v_ein = '' THEN
    RETURN;
  END IF;

  -- Precompute both normalised forms for reuse in WHERE clauses.
  -- v_digits:     strips all non-digit characters  (e.g. '991230001')
  -- v_hyphenated: standard US EIN format XX-XXXXXXX (e.g. '99-1230001')
  v_digits     := regexp_replace(v_ein, '[^0-9]', '', 'g');
  v_hyphenated := CASE
    WHEN v_digits ~ '^[0-9]{9}$'
      THEN substring(v_digits, 1, 2) || '-' || substring(v_digits, 3)
    ELSE v_ein
  END;

  -- Look up existing profile (check all three EIN representations).
  SELECT cp.id INTO v_profile_id
  FROM charity_profiles cp
  WHERE cp.ein = v_ein
     OR cp.ein = v_digits
     OR cp.ein = v_hyphenated
  LIMIT 1;

  IF NOT FOUND THEN
    -- Seed name/location from registry (handles all four EIN format combinations).
    SELECT co.name, co.ntee_cd, co.city, co.state
    INTO v_org
    FROM charity_organizations co
    WHERE co.ein = v_ein
       OR co.ein = v_digits
       OR co.ein = v_hyphenated
    LIMIT 1;

    IF NOT FOUND THEN
      -- EIN not in registry — cannot create a profile for unknown organization.
      RETURN;
    END IF;

    -- Create new unclaimed profile.
    INSERT INTO charity_profiles (ein, name, ntee_code, location, status)
    VALUES (
      v_ein,
      v_org.name,
      v_org.ntee_cd,
      CASE
        WHEN v_org.city IS NOT NULL AND v_org.state IS NOT NULL
          THEN v_org.city || ', ' || v_org.state
        ELSE NULL
      END,
      'unclaimed'
    )
    RETURNING charity_profiles.id INTO v_profile_id;
  END IF;

  -- Return explicit non-PII projection only (no authorized_signer_* or second_contact_*).
  RETURN QUERY
  SELECT
    cp.id,
    cp.ein,
    cp.name,
    cp.mission,
    cp.location,
    cp.website,
    cp.logo_url,
    cp.banner_image_url,
    cp.photo_1_url,
    cp.photo_2_url,
    cp.photo_urls,
    cp.ntee_code,
    cp.founded,
    cp.irs_status,
    cp.employees,
    cp.status,
    cp.nominations_count,
    cp.interested_donors_count,
    cp.public_contact_email,
    cp.public_contact_phone,
    cp.claimed_by,
    cp.claimed_at,
    cp.verified_at,
    cp.created_at,
    cp.updated_at,
    cp.wallet_address,
    cp.wallet_type,
    cp.wallet_kind,
    cp.payment_processor,
    cp.wallet_designation_status,
    cp.wallet_designated_at,
    cp.pending_wallet_address,
    cp.pending_wallet_kind,
    cp.pending_wallet_started_at,
    cp.pending_wallet_effective_at,
    cp.pending_wallet_reminder_24h_at,
    cp.pending_wallet_reminder_48h_at
  FROM charity_profiles cp
  WHERE cp.id = v_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_charity_profile(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_charity_profile(TEXT)
  TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_or_create_charity_profile(TEXT) IS
  'Fetches or creates an unclaimed charity_profiles row by EIN and returns a '
  'PII-free public projection (excludes authorized_signer_* and second_contact_* '
  'columns). Handles all EIN format combinations. SECURITY DEFINER to bypass '
  'RLS insert restriction. GIV-1112.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. claim_charity_profile(TEXT x7) — PII-free projection
--    Preserves all GIV-1050 second-contact validations and GIV-372 pending
--    charity_verifications row creation, while returning only non-PII columns.
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.claim_charity_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE FUNCTION public.claim_charity_profile(
  p_ein                   TEXT,
  p_signer_name           TEXT,
  p_signer_email          TEXT,
  p_signer_phone          TEXT,
  p_public_contact_email  TEXT,
  p_second_contact_name   TEXT,
  p_second_contact_email  TEXT
)
RETURNS TABLE (
  id                              UUID,
  ein                             TEXT,
  name                            TEXT,
  mission                         TEXT,
  location                        TEXT,
  website                         TEXT,
  logo_url                        TEXT,
  banner_image_url                TEXT,
  photo_1_url                     TEXT,
  photo_2_url                     TEXT,
  photo_urls                      TEXT[],
  ntee_code                       TEXT,
  founded                         TEXT,
  irs_status                      TEXT,
  employees                       INTEGER,
  status                          TEXT,
  nominations_count               INTEGER,
  interested_donors_count         INTEGER,
  public_contact_email            TEXT,
  public_contact_phone            TEXT,
  claimed_by                      UUID,
  claimed_at                      TIMESTAMPTZ,
  verified_at                     TIMESTAMPTZ,
  created_at                      TIMESTAMPTZ,
  updated_at                      TIMESTAMPTZ,
  wallet_address                  TEXT,
  wallet_type                     TEXT,
  wallet_kind                     TEXT,
  payment_processor               TEXT,
  wallet_designation_status       TEXT,
  wallet_designated_at            TIMESTAMPTZ,
  pending_wallet_address          TEXT,
  pending_wallet_kind             TEXT,
  pending_wallet_started_at       TIMESTAMPTZ,
  pending_wallet_effective_at     TIMESTAMPTZ,
  pending_wallet_reminder_24h_at  TIMESTAMPTZ,
  pending_wallet_reminder_48h_at  TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id     UUID;
  v_profile_id  UUID;
  v_status      TEXT;
  v_profiles_id UUID;
BEGIN
  v_user_id := auth.uid();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to claim a charity profile';
  END IF;

  -- Second contact is required (GIV-1050): enforced server-side so the
  -- requirement cannot be bypassed by calling the RPC directly.
  IF p_second_contact_name IS NULL OR btrim(p_second_contact_name) = '' THEN
    RAISE EXCEPTION 'Second contact name is required (GIV-1050)';
  END IF;
  IF p_second_contact_email IS NULL OR btrim(p_second_contact_email) = '' THEN
    RAISE EXCEPTION 'Second contact email is required (GIV-1050)';
  END IF;
  IF btrim(p_second_contact_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Second contact email is not a valid email address (GIV-1050)';
  END IF;
  IF lower(btrim(p_second_contact_email)) = lower(btrim(p_signer_email)) THEN
    RAISE EXCEPTION 'Second contact email must differ from the authorized signer email (GIV-1050)';
  END IF;

  -- Ensure the profile row exists
  SELECT cp.id, cp.status
  INTO v_profile_id, v_status
  FROM charity_profiles cp
  WHERE cp.ein = trim(p_ein)
  LIMIT 1;

  IF NOT FOUND THEN
    -- Try to create via get_or_create_charity_profile
    SELECT g.id, g.status
    INTO v_profile_id, v_status
    FROM get_or_create_charity_profile(p_ein) g
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No charity found with EIN %', p_ein;
    END IF;
  END IF;

  IF v_status <> 'unclaimed' THEN
    RAISE EXCEPTION 'Charity profile is already claimed (status: %)', v_status;
  END IF;

  UPDATE charity_profiles cp SET
    status                  = 'claimed-pending',
    authorized_signer_name  = p_signer_name,
    authorized_signer_email = p_signer_email,
    authorized_signer_phone = p_signer_phone,
    public_contact_email    = COALESCE(p_public_contact_email, p_signer_email),
    second_contact_name     = btrim(p_second_contact_name),
    second_contact_email    = btrim(p_second_contact_email),
    claimed_by              = v_user_id,
    claimed_at              = NOW()
  WHERE cp.id = v_profile_id;

  -- GIV-372: auto-create a pending verification row for admin review
  SELECT p.id INTO v_profiles_id
  FROM profiles p
  WHERE p.user_id = v_user_id AND p.type = 'charity'
  LIMIT 1;

  IF v_profiles_id IS NOT NULL THEN
    INSERT INTO charity_verifications (charity_id, status)
    SELECT v_profiles_id, 'pending'
    WHERE NOT EXISTS (
      SELECT 1 FROM charity_verifications cv WHERE cv.charity_id = v_profiles_id
    );
  END IF;

  -- Return explicit non-PII projection only (owner signer PII is served by get_my_charity_profile_signer).
  RETURN QUERY
  SELECT
    cp.id,
    cp.ein,
    cp.name,
    cp.mission,
    cp.location,
    cp.website,
    cp.logo_url,
    cp.banner_image_url,
    cp.photo_1_url,
    cp.photo_2_url,
    cp.photo_urls,
    cp.ntee_code,
    cp.founded,
    cp.irs_status,
    cp.employees,
    cp.status,
    cp.nominations_count,
    cp.interested_donors_count,
    cp.public_contact_email,
    cp.public_contact_phone,
    cp.claimed_by,
    cp.claimed_at,
    cp.verified_at,
    cp.created_at,
    cp.updated_at,
    cp.wallet_address,
    cp.wallet_type,
    cp.wallet_kind,
    cp.payment_processor,
    cp.wallet_designation_status,
    cp.wallet_designated_at,
    cp.pending_wallet_address,
    cp.pending_wallet_kind,
    cp.pending_wallet_started_at,
    cp.pending_wallet_effective_at,
    cp.pending_wallet_reminder_24h_at,
    cp.pending_wallet_reminder_48h_at
  FROM charity_profiles cp
  WHERE cp.id = v_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_charity_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_charity_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.claim_charity_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) IS
  'Transitions a charity profile from unclaimed → claimed-pending and records '
  'the authorized signer plus a REQUIRED distinct second contact (GIV-1050). '
  'Returns a PII-free public projection (excludes authorized_signer_* and '
  'second_contact_* columns; owner PII is served by get_my_charity_profile_signer). '
  'Requires an authenticated session. SECURITY DEFINER. GIV-1112.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. claim_charity_profile_by_signer_email() — PII-free projection
-- ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.claim_charity_profile_by_signer_email();

CREATE FUNCTION public.claim_charity_profile_by_signer_email()
RETURNS TABLE (
  id                              UUID,
  ein                             TEXT,
  name                            TEXT,
  mission                         TEXT,
  location                        TEXT,
  website                         TEXT,
  logo_url                        TEXT,
  banner_image_url                TEXT,
  photo_1_url                     TEXT,
  photo_2_url                     TEXT,
  photo_urls                      TEXT[],
  ntee_code                       TEXT,
  founded                         TEXT,
  irs_status                      TEXT,
  employees                       INTEGER,
  status                          TEXT,
  nominations_count               INTEGER,
  interested_donors_count         INTEGER,
  public_contact_email            TEXT,
  public_contact_phone            TEXT,
  claimed_by                      UUID,
  claimed_at                      TIMESTAMPTZ,
  verified_at                     TIMESTAMPTZ,
  created_at                      TIMESTAMPTZ,
  updated_at                      TIMESTAMPTZ,
  wallet_address                  TEXT,
  wallet_type                     TEXT,
  wallet_kind                     TEXT,
  payment_processor               TEXT,
  wallet_designation_status       TEXT,
  wallet_designated_at            TIMESTAMPTZ,
  pending_wallet_address          TEXT,
  pending_wallet_kind             TEXT,
  pending_wallet_started_at       TIMESTAMPTZ,
  pending_wallet_effective_at     TIMESTAMPTZ,
  pending_wallet_reminder_24h_at  TIMESTAMPTZ,
  pending_wallet_reminder_48h_at  TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id    UUID;
  v_email      TEXT;
  v_profile_id UUID;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Read the user's verified email from the JWT
  v_email := lower(trim(auth.email()));
  IF v_email IS NULL OR v_email = '' THEN
    RETURN;
  END IF;

  -- Find unclaimed profile matching the user's email
  SELECT cp.id INTO v_profile_id
  FROM charity_profiles cp
  WHERE lower(trim(cp.authorized_signer_email)) = v_email
    AND cp.claimed_by IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Self-repair: link user to their charity profile
  UPDATE charity_profiles cp
    SET claimed_by = v_user_id,
        claimed_at = COALESCE(cp.claimed_at, NOW())
  WHERE cp.id = v_profile_id
    AND cp.claimed_by IS NULL;

  -- Return explicit non-PII projection only.
  RETURN QUERY
  SELECT
    cp.id,
    cp.ein,
    cp.name,
    cp.mission,
    cp.location,
    cp.website,
    cp.logo_url,
    cp.banner_image_url,
    cp.photo_1_url,
    cp.photo_2_url,
    cp.photo_urls,
    cp.ntee_code,
    cp.founded,
    cp.irs_status,
    cp.employees,
    cp.status,
    cp.nominations_count,
    cp.interested_donors_count,
    cp.public_contact_email,
    cp.public_contact_phone,
    cp.claimed_by,
    cp.claimed_at,
    cp.verified_at,
    cp.created_at,
    cp.updated_at,
    cp.wallet_address,
    cp.wallet_type,
    cp.wallet_kind,
    cp.payment_processor,
    cp.wallet_designation_status,
    cp.wallet_designated_at,
    cp.pending_wallet_address,
    cp.pending_wallet_kind,
    cp.pending_wallet_started_at,
    cp.pending_wallet_effective_at,
    cp.pending_wallet_reminder_24h_at,
    cp.pending_wallet_reminder_48h_at
  FROM charity_profiles cp
  WHERE cp.id = v_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_charity_profile_by_signer_email() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_charity_profile_by_signer_email()
  TO authenticated, service_role;

COMMENT ON FUNCTION public.claim_charity_profile_by_signer_email() IS
  'Self-repair RPC: claims an unclaimed charity profile where '
  'authorized_signer_email matches the calling user''s auth.email() and returns '
  'a PII-free public projection. SECURITY DEFINER. GIV-1112.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Migration-time assertions (GIV-1112)
--    Fail loudly in any environment if:
--      a) anon/authenticated/PUBLIC can read signer or second-contact PII
--         directly from charity_profiles;
--      b) any SECURITY DEFINER function returning full charity_profiles rows
--         remains executable by anon, authenticated, or PUBLIC;
--      c) any of the three RPCs projects authorized_signer_* or second_contact_*
--         output columns;
--      d) EXECUTE grants or GIV-1050 overload invariants are violated.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_pii_col   TEXT;
  v_role      TEXT;
  v_offenders TEXT;
  v_count     INT;
BEGIN
  -- (a) Direct table and PII column SELECT grants
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
    IF has_table_privilege(v_role, 'public.charity_profiles', 'SELECT') THEN
      RAISE EXCEPTION 'GIV-1112: role % still holds table-level SELECT on charity_profiles', v_role;
    END IF;

    FOREACH v_pii_col IN ARRAY ARRAY[
      'authorized_signer_name',
      'authorized_signer_title',
      'authorized_signer_email',
      'authorized_signer_phone',
      'second_contact_name',
      'second_contact_email',
      'second_contact_verified_at'
    ] LOOP
      IF has_column_privilege(v_role, 'public.charity_profiles', v_pii_col, 'SELECT') THEN
        RAISE EXCEPTION 'GIV-1112: role % can SELECT PII column charity_profiles.%', v_role, v_pii_col;
      END IF;
    END LOOP;
  END LOOP;

  -- (b) No SECURITY DEFINER RPC returning full charity_profiles rows is callable by anon/authenticated/PUBLIC
  SELECT string_agg(p.oid::regprocedure::text, ', ')
  INTO v_offenders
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

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION 'GIV-1112: SECURITY DEFINER RPC(s) returning full charity_profiles rows remain executable by anon/authenticated/PUBLIC: %', v_offenders;
  END IF;

  -- (c) None of the charity_profiles projection RPCs may expose PII OUT/TABLE columns
  SELECT string_agg(p.proname || '.' || arg_name, ', ')
  INTO v_offenders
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

  IF v_offenders IS NOT NULL THEN
    RAISE EXCEPTION 'GIV-1112: charity_profiles RPC projection exposes PII output column(s): %', v_offenders;
  END IF;

  -- (d) Function EXECUTE grant invariants
  IF has_function_privilege('public', 'public.get_or_create_charity_profile(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'GIV-1112: PUBLIC must not hold EXECUTE on get_or_create_charity_profile(text)';
  END IF;
  IF NOT has_function_privilege('anon', 'public.get_or_create_charity_profile(text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.get_or_create_charity_profile(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'GIV-1112: anon/authenticated must hold EXECUTE on safe projection get_or_create_charity_profile(text)';
  END IF;

  IF has_function_privilege('public', 'public.claim_charity_profile(text, text, text, text, text, text, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.claim_charity_profile(text, text, text, text, text, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'GIV-1112: PUBLIC/anon must not hold EXECUTE on claim_charity_profile';
  END IF;

  IF has_function_privilege('public', 'public.claim_charity_profile_by_signer_email()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.claim_charity_profile_by_signer_email()', 'EXECUTE') THEN
    RAISE EXCEPTION 'GIV-1112: PUBLIC/anon must not hold EXECUTE on claim_charity_profile_by_signer_email';
  END IF;

  IF has_function_privilege('public', 'public.get_my_charity_profile_signer()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_my_charity_profile_signer()', 'EXECUTE') THEN
    RAISE EXCEPTION 'GIV-1112: PUBLIC/anon must not hold EXECUTE on get_my_charity_profile_signer';
  END IF;

  -- Preserve GIV-1050 overload invariant: exactly one 7-arg claim_charity_profile with no defaults
  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'claim_charity_profile'
    AND n.nspname = 'public'
    AND p.pronargs = 7
    AND p.proargdefaults IS NULL;

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'GIV-1112: expected exactly one 7-arg non-defaulted claim_charity_profile overload, found %', v_count;
  END IF;
END $$;
