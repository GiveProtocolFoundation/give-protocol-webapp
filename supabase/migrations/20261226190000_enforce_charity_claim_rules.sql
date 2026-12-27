-- Enforce the charity claim rules in the database. [MVP-CHR-01]
--
-- Before: any signed-in account could call claim_charity_profile directly. That
-- skipped the sanctions screen, let donor accounts claim, and let one account
-- claim several organizations. Two simultaneous claims could overwrite each other.
--
-- After: only the charity-claim edge function (service role) can call it. It
-- passes the user it has authenticated as p_user_id. The function itself checks
-- the account type, and a unique index holds each account to one organization.

-- Also covers claim_charity_profile_by_signer_email and repair_claimed_by.
CREATE UNIQUE INDEX charity_profiles_claimed_by_key
  ON public.charity_profiles (claimed_by);
DROP INDEX IF EXISTS public.idx_charity_profiles_claimed_by;

DROP FUNCTION IF EXISTS public.claim_charity_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

-- Same validations and PII-free columns as 20261204000000 (GIV-1112).
CREATE FUNCTION public.claim_charity_profile(
  p_user_id               UUID,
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
  v_profile_id  UUID;
  v_profiles_id UUID;
BEGIN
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

  -- Admins review charity accounts only. The lock makes two claims by the same
  -- account run one after the other, so the second sees the first.
  SELECT p.id INTO v_profiles_id
  FROM profiles p
  WHERE p.user_id = p_user_id AND p.type = 'charity'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a charity account can claim an organization.';
  END IF;

  IF EXISTS (SELECT 1 FROM charity_profiles cp WHERE cp.claimed_by = p_user_id) THEN
    RAISE EXCEPTION 'This account has already claimed an organization.';
  END IF;

  -- Ensure the profile row exists
  SELECT cp.id INTO v_profile_id
  FROM charity_profiles cp
  WHERE cp.ein = trim(p_ein)
  LIMIT 1;

  IF NOT FOUND THEN
    -- Try to create via get_or_create_charity_profile
    BEGIN
      SELECT g.id INTO v_profile_id
      FROM get_or_create_charity_profile(p_ein) g
      LIMIT 1;
    EXCEPTION WHEN unique_violation THEN
      -- Someone else created the row at the same moment; now it can be read.
      SELECT g.id INTO v_profile_id
      FROM get_or_create_charity_profile(p_ein) g
      LIMIT 1;
    END;

    IF v_profile_id IS NULL THEN
      RAISE EXCEPTION 'No charity found with EIN %', p_ein;
    END IF;
  END IF;

  UPDATE charity_profiles cp SET
    status                  = 'claimed-pending',
    authorized_signer_name  = p_signer_name,
    authorized_signer_email = p_signer_email,
    authorized_signer_phone = p_signer_phone,
    public_contact_email    = COALESCE(p_public_contact_email, p_signer_email),
    second_contact_name     = btrim(p_second_contact_name),
    second_contact_email    = btrim(p_second_contact_email),
    claimed_by              = p_user_id,
    claimed_at              = NOW()
  WHERE cp.id = v_profile_id
    AND cp.status = 'unclaimed'
    AND cp.claimed_by IS NULL;

  -- The conditions are checked again after waiting for another claim on the
  -- same row, so a claim never replaces one that got there first.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Charity profile is already claimed';
  END IF;

  -- GIV-372: auto-create a pending verification row for admin review
  INSERT INTO charity_verifications (charity_id, status)
  SELECT v_profiles_id, 'pending'
  WHERE NOT EXISTS (
    SELECT 1 FROM charity_verifications cv WHERE cv.charity_id = v_profiles_id
  );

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

REVOKE ALL ON FUNCTION public.claim_charity_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_charity_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

COMMENT ON FUNCTION public.claim_charity_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) IS
  'Transitions a charity profile from unclaimed to claimed-pending for p_user_id, '
  'a charity account that holds no other organization, and records the signer plus '
  'a REQUIRED distinct second contact (GIV-1050). Returns a PII-free projection '
  '(GIV-1112). Service role only: called by the charity-claim edge function, which '
  'authenticates the user and runs the sanctions screen.';
