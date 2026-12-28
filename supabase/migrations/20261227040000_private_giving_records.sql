-- =============================================================================
-- Private giving records (receipt import, phase 1)
--
-- A donor's own record of gifts made outside Give Protocol. Every field of a
-- gift is encrypted in the donor's browser to a key that only the donor can
-- open, so the server stores ciphertext it cannot read. Receipts and files are
-- read in the browser and never stored.
--
-- These records are a private utility for the donor. They never feed
-- attestations, SBTs, reputation, public totals, admin views or Foundation
-- receipts, and no function other than the donor's own requests reads them.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- The donor's key pair
--
-- public_key: the HPKE (RFC 9180, DHKEM P-256) public key, base64url.
-- wrapped_private_key: the private key, encrypted in the browser with a key
--   derived from the donor's recovery code. The server cannot open it.
-- A password or wallet sign-in is never the decryption key, so a password reset
-- changes nothing here.
-- -----------------------------------------------------------------------------
CREATE TABLE public.donor_vaults (
  user_id                 UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  public_key              TEXT        NOT NULL
    CONSTRAINT donor_vaults_public_key_check
      CHECK (public_key ~ '^[A-Za-z0-9_-]{80,200}$'),
  key_version             INTEGER     NOT NULL DEFAULT 1
    CONSTRAINT donor_vaults_key_version_check CHECK (key_version >= 1),
  wrapped_private_key     JSONB       NOT NULL
    CONSTRAINT donor_vaults_wrapped_key_check
      CHECK (jsonb_typeof(wrapped_private_key) = 'object'
             AND pg_column_size(wrapped_private_key) < 4096),
  consent_version         TEXT        NOT NULL
    CONSTRAINT donor_vaults_consent_version_check CHECK (length(consent_version) BETWEEN 1 AND 40),
  consented_at            TIMESTAMPTZ NOT NULL,
  -- Language for the backup reminder email. Nothing about any gift.
  locale                  TEXT
    CONSTRAINT donor_vaults_locale_check
      CHECK (locale IS NULL OR locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  last_backup_at          TIMESTAMPTZ,
  backup_reminder_sent_at TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.donor_vaults IS
  'Key pair for a donor''s private giving records. The private key is wrapped with the donor''s recovery code in the browser; the server cannot open it.';

-- -----------------------------------------------------------------------------
-- The records
--
-- encrypted_payload holds every field of the gift (charity, EIN, amounts, date
-- and so on), sealed with HPKE to the vault's public key. Only the version
-- numbers and timestamps are readable. The id is chosen by the browser so that
-- restoring a backup twice matches the same rows instead of adding duplicates.
-- Never deleted on a timer.
-- -----------------------------------------------------------------------------
CREATE TABLE public.external_giving_records (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  schema_version    SMALLINT    NOT NULL
    CONSTRAINT external_giving_records_schema_check CHECK (schema_version >= 1),
  key_version       INTEGER     NOT NULL
    CONSTRAINT external_giving_records_key_version_check CHECK (key_version >= 1),
  encrypted_payload TEXT        NOT NULL
    CONSTRAINT external_giving_records_payload_check
      CHECK (length(encrypted_payload) BETWEEN 100 AND 65536
             AND encrypted_payload ~ '^[A-Za-z0-9_-]+$'),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_external_giving_records_user
  ON public.external_giving_records (user_id, created_at);

COMMENT ON TABLE public.external_giving_records IS
  'A donor''s private record of a gift made outside Give Protocol. Encrypted in the browser; never used for attestations, totals, admin views or receipts.';

-- updated_at follows every change
CREATE FUNCTION public.private_giving_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER donor_vaults_touch_updated_at
  BEFORE UPDATE ON public.donor_vaults
  FOR EACH ROW EXECUTE FUNCTION public.private_giving_touch_updated_at();

CREATE TRIGGER external_giving_records_touch_updated_at
  BEFORE UPDATE ON public.external_giving_records
  FOR EACH ROW EXECUTE FUNCTION public.private_giving_touch_updated_at();

-- -----------------------------------------------------------------------------
-- Access: each donor reads and writes only their own vault and records
-- -----------------------------------------------------------------------------
ALTER TABLE public.donor_vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_giving_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.donor_vaults FROM anon, authenticated;
REVOKE ALL ON public.external_giving_records FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.donor_vaults TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.external_giving_records TO authenticated;

CREATE POLICY "Donors read own vault"
  ON public.donor_vaults FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors create own vault"
  ON public.donor_vaults FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors update own vault"
  ON public.donor_vaults FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors delete own vault"
  ON public.donor_vaults FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors read own giving records"
  ON public.external_giving_records FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- A record must be sealed to the vault's current key, so a device still holding
-- an old key after a reset cannot add records nobody can open.
CREATE POLICY "Donors add own giving records"
  ON public.external_giving_records FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.donor_vaults v
      WHERE v.user_id = (SELECT auth.uid()) AND v.key_version = external_giving_records.key_version
    )
  );

CREATE POLICY "Donors edit own giving records"
  ON public.external_giving_records FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.donor_vaults v
      WHERE v.user_id = (SELECT auth.uid()) AND v.key_version = external_giving_records.key_version
    )
  );

CREATE POLICY "Donors delete own giving records"
  ON public.external_giving_records FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- New key after the recovery code is lost
--
-- Replaces the key and deletes the records sealed to the old one, which nobody
-- can open any more, in one transaction. The donor then restores a backup.
-- Runs as the caller, so the policies above still apply.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.reset_private_giving_vault(
  p_public_key            TEXT,
  p_wrapped_private_key   JSONB,
  p_expected_key_version  INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id     UUID := auth.uid();
  v_key_version INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;

  UPDATE public.donor_vaults v
  SET public_key = p_public_key,
      wrapped_private_key = p_wrapped_private_key,
      key_version = v.key_version + 1
  WHERE v.user_id = v_user_id AND v.key_version = p_expected_key_version
  RETURNING v.key_version INTO v_key_version;
  IF NOT FOUND THEN
    -- Another device changed the key meanwhile
    RAISE EXCEPTION 'Vault key changed' USING ERRCODE = '40001';
  END IF;

  DELETE FROM public.external_giving_records r WHERE r.user_id = v_user_id;
  RETURN v_key_version;
END;
$$;

-- -----------------------------------------------------------------------------
-- Stop using the feature: delete every record and the key, in one transaction
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.delete_private_giving_data()
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  DELETE FROM public.external_giving_records r WHERE r.user_id = v_user_id;
  DELETE FROM public.donor_vaults v WHERE v.user_id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reset_private_giving_vault(TEXT, JSONB, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_private_giving_vault(TEXT, JSONB, INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.delete_private_giving_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_private_giving_data() TO authenticated;

-- -----------------------------------------------------------------------------
-- Published charity registry lookup (multi-country)
--
-- The browser calls this without the donor's sign-in token, with the country
-- and the tax ID or name in the request body, so the lookup cannot be tied to
-- an account. The answer is a dated fact about the published list (IRS Pub 78
-- for US; CRA, Charity Commission, SAT, etc. in charity_organizations for other
-- countries), not a statement that a gift is deductible. teos-refresh is
-- unchanged.
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_teos_pub78_name_trgm
  ON public.teos_pub78_data USING gin (name gin_trgm_ops);

-- pg_catalog comes first so no object in public can shadow a built-in inside
-- this SECURITY DEFINER function; extensions is listed because pg_trgm lives
-- in public on some projects and in extensions on others. SECURITY DEFINER
-- matches search_charity_organizations so public lookups work on
-- charity_organizations while returning only public registry columns.
CREATE FUNCTION public.lookup_charity_registry(
  p_country TEXT,
  p_tax_id  TEXT DEFAULT NULL,
  p_name    TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_country       TEXT := upper(btrim(COALESCE(p_country, '')));
  v_tax_id_raw    TEXT := btrim(COALESCE(p_tax_id, ''));
  v_tax_id_norm   TEXT := regexp_replace(upper(v_tax_id_raw), '[\s-]+', '', 'g');
  v_name          TEXT := btrim(COALESCE(p_name, ''));
  -- The name with LIKE wildcards escaped, so input matches literally
  v_name_like     TEXT := replace(replace(replace(btrim(COALESCE(p_name, '')),
                            '\', '\\'), '%', '\%'), '_', '\_');
  v_available     BOOLEAN := FALSE;
  v_registry_name TEXT;
  v_list_date     DATE;
  v_matches       JSONB;
BEGIN
  IF v_country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Give a two-letter ISO country code'
      USING ERRCODE = '22023';
  END IF;

  IF v_country = 'US' THEN
    v_registry_name := 'IRS';
    v_available := TRUE;

    SELECT max(l.finished_at)::date INTO v_list_date
    FROM public.teos_refresh_log l
    WHERE l.status IN ('success', 'partial');

    IF length(regexp_replace(v_tax_id_raw, '[^0-9]', '', 'g')) = 9 THEN
      SELECT jsonb_agg(jsonb_build_object(
               'tax_id', t.ein, 'name', t.name, 'city', t.city, 'state', t.state,
               'listed_as_of', t.updated_at::date))
      INTO v_matches
      FROM public.teos_pub78_data t
      WHERE t.ein = regexp_replace(v_tax_id_raw, '[^0-9]', '', 'g');
    ELSIF length(v_name) BETWEEN 3 AND 200 THEN
      SELECT jsonb_agg(jsonb_build_object(
               'tax_id', m.ein, 'name', m.name, 'city', m.city, 'state', m.state,
               'listed_as_of', m.updated_at::date)
             ORDER BY m.score DESC, m.name)
      INTO v_matches
      FROM (
        SELECT t.ein, t.name, t.city, t.state, t.updated_at,
               similarity(t.name, v_name) AS score
        FROM public.teos_pub78_data t
        WHERE t.name % v_name
        ORDER BY score DESC, t.name
        LIMIT 5
      ) m;
    ELSE
      RAISE EXCEPTION 'Give a nine-digit tax ID or a name of 3 to 200 characters'
        USING ERRCODE = '22023';
    END IF;

    RETURN jsonb_build_object(
      'found', v_matches IS NOT NULL,
      'registry_available', v_available,
      'registry_name', v_registry_name,
      'country', v_country,
      'list_date', v_list_date,
      'matches', COALESCE(v_matches, '[]'::jsonb)
    );
  END IF;

  -- Non-US: look up published registries loaded in charity_organizations
  SELECT EXISTS (
    SELECT 1 FROM public.charity_organizations co
    WHERE co.country = v_country
    LIMIT 1
  ) INTO v_available;

  v_registry_name := CASE v_country
    WHEN 'CA' THEN 'CRA'
    WHEN 'GB' THEN 'Charity Commission'
    WHEN 'MX' THEN 'SAT'
    ELSE NULL
  END;

  IF NOT v_available THEN
    RETURN jsonb_build_object(
      'found', FALSE,
      'registry_available', FALSE,
      'registry_name', v_registry_name,
      'country', v_country,
      'list_date', NULL,
      'matches', '[]'::jsonb
    );
  END IF;

  IF v_registry_name IS NULL THEN
    SELECT co.registry_source::TEXT INTO v_registry_name
    FROM public.charity_organizations co
    WHERE co.country = v_country
    LIMIT 1;
  END IF;

  SELECT max(COALESCE(co.data_vintage, co.last_synced_at::date)) INTO v_list_date
  FROM public.charity_organizations co
  WHERE co.country = v_country;

  IF length(v_tax_id_norm) >= 2 THEN
    SELECT jsonb_agg(jsonb_build_object(
             'tax_id', m.ein, 'name', m.name, 'city', m.city, 'state', m.state,
             'listed_as_of', m.listed_as_of)
           ORDER BY m.name)
    INTO v_matches
    FROM (
      SELECT co.ein, co.name, co.city, co.state,
             COALESCE(co.data_vintage, co.last_synced_at::date) AS listed_as_of
      FROM public.charity_organizations co
      WHERE co.country = v_country
        AND regexp_replace(upper(co.ein), '[\s-]+', '', 'g') = v_tax_id_norm
      ORDER BY co.name
      LIMIT 5
    ) m;
  ELSIF length(v_name) BETWEEN 3 AND 200 THEN
    SELECT jsonb_agg(jsonb_build_object(
             'tax_id', m.ein, 'name', m.name, 'city', m.city, 'state', m.state,
             'listed_as_of', m.listed_as_of)
           ORDER BY m.name)
    INTO v_matches
    FROM (
      SELECT co.ein, co.name, co.city, co.state,
             COALESCE(co.data_vintage, co.last_synced_at::date) AS listed_as_of
      FROM public.charity_organizations co
      WHERE co.country = v_country
        AND (
          co.search_vector @@ plainto_tsquery('english', v_name)
          OR co.name ILIKE '%' || v_name_like || '%'
        )
      ORDER BY co.name
      LIMIT 5
    ) m;
  ELSE
    RAISE EXCEPTION 'Give a tax ID or a name of 3 to 200 characters'
      USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'found', v_matches IS NOT NULL,
    'registry_available', TRUE,
    'registry_name', v_registry_name,
    'country', v_country,
    'list_date', v_list_date,
    'matches', COALESCE(v_matches, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_charity_registry(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_charity_registry(TEXT, TEXT, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- Backup reminders
--
-- A daily job emails donors who have records but no recent backup: once after
-- their first records, and every January after the tax year closes. The email
-- carries no record content. Wallet-only accounts get the in-app banner only.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.private_giving_reminder_candidates(p_limit INTEGER DEFAULT 500)
RETURNS TABLE (user_id UUID, locale TEXT, kind TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH stats AS (
    SELECT v.user_id, v.locale, v.last_backup_at, v.backup_reminder_sent_at,
           min(r.created_at) AS first_record_at
    FROM public.donor_vaults v
    JOIN public.external_giving_records r ON r.user_id = v.user_id
    GROUP BY v.user_id, v.locale, v.last_backup_at, v.backup_reminder_sent_at
  ), year_start AS (
    SELECT date_trunc('year', now()) AS ts
  )
  SELECT s.user_id, s.locale,
         CASE WHEN s.last_backup_at IS NULL AND s.backup_reminder_sent_at IS NULL
              THEN 'first' ELSE 'yearly' END AS kind
  FROM stats s, year_start y
  WHERE
    -- Some days after the first records, never backed up, never reminded
    (s.last_backup_at IS NULL AND s.backup_reminder_sent_at IS NULL
       AND s.first_record_at < now() - INTERVAL '3 days')
    OR
    -- In January, for records from before this year, not backed up since
    (extract(month FROM now()) = 1
       AND s.first_record_at < y.ts
       AND (s.last_backup_at IS NULL OR s.last_backup_at < y.ts)
       AND (s.backup_reminder_sent_at IS NULL OR s.backup_reminder_sent_at < y.ts))
  ORDER BY s.user_id
  LIMIT p_limit;
$$;

REVOKE ALL ON FUNCTION public.private_giving_reminder_candidates(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.private_giving_reminder_candidates(INTEGER) TO service_role;

CREATE FUNCTION public.invoke_private_giving_backup_reminder()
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
    url     := v_functions_url || '/private-giving-backup-reminder',
    headers := jsonb_build_object(
      'Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body    := '{}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_private_giving_backup_reminder() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_private_giving_backup_reminder() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'private-giving-backup-reminder', '0 15 * * *',
      'SELECT public.invoke_private_giving_backup_reminder()'
    );
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- "Download my data"
--
-- The server cannot decrypt the records, so the export lists what it holds
-- about them and points to the backup download, which the browser makes.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.export_private_giving(p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM public.donor_vaults v WHERE v.user_id = p_user_id)
    THEN '{}'::jsonb
    ELSE jsonb_build_object('private_giving_records', jsonb_build_object(
      'note', 'Your private giving records are encrypted in your browser with a key that only you hold, so Give Protocol cannot read them or include their contents here. To get their contents, sign in and use Download backup on the Private giving records page.',
      'vault', (
        SELECT jsonb_build_object(
          'key_version', v.key_version,
          'consent_version', v.consent_version,
          'consented_at', v.consented_at,
          'locale', v.locale,
          'last_backup_at', v.last_backup_at,
          'backup_reminder_sent_at', v.backup_reminder_sent_at,
          'created_at', v.created_at,
          'updated_at', v.updated_at)
        FROM public.donor_vaults v WHERE v.user_id = p_user_id),
      'records', (
        SELECT jsonb_agg(jsonb_build_object(
                 'id', r.id,
                 'schema_version', r.schema_version,
                 'key_version', r.key_version,
                 'encrypted_size_bytes', length(r.encrypted_payload),
                 'created_at', r.created_at,
                 'updated_at', r.updated_at)
               ORDER BY r.created_at)
        FROM public.external_giving_records r WHERE r.user_id = p_user_id)
    ))
  END;
$$;

REVOKE ALL ON FUNCTION public.export_private_giving(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.export_private_giving(UUID) TO service_role;

-- export_account, as in 20261226010100, with the private giving section added.
CREATE OR REPLACE FUNCTION public.export_account(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile UUID;
  v_email   TEXT;
  v_account JSONB;
BEGIN
  SELECT p.id INTO v_profile FROM public.profiles p WHERE p.user_id = p_user_id;

  -- Records made without the account count only for a confirmed address;
  -- otherwise anyone could read the records of an address they do not own.
  SELECT CASE WHEN u.email_confirmed_at IS NOT NULL THEN lower(u.email) END,
         jsonb_build_object(
           'email', u.email,
           'phone', u.phone,
           'created_at', u.created_at,
           'last_sign_in_at', u.last_sign_in_at,
           'details', u.raw_user_meta_data)
  INTO v_email, v_account
  FROM auth.users u WHERE u.id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found';
  END IF;

  RETURN jsonb_build_object(
    'export_generated_at', now(),
    'account', v_account,
    'profile', (
      SELECT to_jsonb(p) FROM public.profiles p WHERE p.id = v_profile),
    'donor_profile', (
      SELECT to_jsonb(dp) FROM public.donor_profiles dp WHERE dp.profile_id = v_profile),
    'volunteer_profile', (
      SELECT to_jsonb(vp) FROM public.volunteer_profiles vp WHERE vp.user_id = p_user_id),
    'preferences', (
      SELECT jsonb_agg(to_jsonb(up)) FROM public.user_preferences up WHERE up.user_id = p_user_id),
    'sign_in_identities', (
      SELECT jsonb_agg(to_jsonb(ui)) FROM public.user_identities ui WHERE ui.user_id = p_user_id),
    'passkeys', (
      SELECT jsonb_agg(to_jsonb(pk) - 'credential_id' - 'public_key' - 'counter')
      FROM public.user_passkeys pk WHERE pk.user_id = p_user_id),
    'wallet_aliases', (
      SELECT jsonb_agg(to_jsonb(wa)) FROM public.wallet_aliases wa WHERE wa.user_id = p_user_id),
    'skills', (
      SELECT jsonb_agg(jsonb_build_object('skill', s.name, 'level', us.proficiency_level))
      FROM public.user_skills us
      LEFT JOIN public.skills s ON s.id = us.skill_id
      WHERE us.user_id = v_profile),
    'endorsements_received', (
      SELECT jsonb_agg(jsonb_build_object('skill', s.name, 'created_at', se.created_at))
      FROM public.skill_endorsements se
      LEFT JOIN public.skills s ON s.id = se.skill_id
      WHERE se.recipient_id = v_profile),
    'volunteer_applications', (
      SELECT jsonb_agg(to_jsonb(va)) FROM public.volunteer_applications va
      WHERE va.applicant_id IN (p_user_id, v_profile)
         OR (va.applicant_id IS NULL AND lower(va.email) = v_email)),
    'volunteer_hours', (
      SELECT jsonb_agg(to_jsonb(vh) - 'approved_by') FROM public.volunteer_hours vh
      WHERE vh.volunteer_id = v_profile),
    'self_reported_hours', (
      SELECT jsonb_agg(to_jsonb(srh) - 'validated_by') FROM public.self_reported_hours srh
      WHERE srh.volunteer_id = p_user_id),
    'volunteer_verifications', (
      SELECT jsonb_agg(to_jsonb(vv)) FROM public.volunteer_verifications vv
      WHERE vv.applicant_id = v_profile),
    'crypto_donations', (
      SELECT jsonb_agg(to_jsonb(d)) FROM public.donations d WHERE d.donor_id = v_profile),
    'crypto_donation_consents', (
      SELECT jsonb_agg(to_jsonb(dc)) FROM public.donation_consents dc
      WHERE dc.user_id = p_user_id AND dc.donation_type = 'crypto'),
    'charity_requests', (
      SELECT jsonb_agg(to_jsonb(cr)) FROM public.charity_requests cr
      WHERE cr.user_id = p_user_id OR lower(cr.contact_email) = v_email),
    'removal_requests', (
      SELECT jsonb_agg(to_jsonb(rr)) FROM public.removal_requests rr WHERE rr.user_id = p_user_id),
    'waitlist', (
      SELECT jsonb_agg(to_jsonb(w)) FROM public.waitlist w WHERE lower(w.email) = v_email),
    'deletion_requests', (
      SELECT jsonb_agg(to_jsonb(er) - 'error_message') FROM public.erasure_requests er
      WHERE er.user_id = p_user_id),
    'charity_representative', (
      SELECT jsonb_agg(jsonb_build_object(
        'charity_ein', cp.ein,
        'charity_name', cp.name,
        'status', cp.status,
        'authorized_signer_name', cp.authorized_signer_name,
        'authorized_signer_title', cp.authorized_signer_title,
        'authorized_signer_email', cp.authorized_signer_email,
        'authorized_signer_phone', cp.authorized_signer_phone))
      FROM public.charity_profiles cp WHERE cp.claimed_by = p_user_id),
    'charity_wallets', (
      SELECT jsonb_agg(to_jsonb(cw) - 'risk_acknowledgment_user_id')
      FROM public.charity_wallets cw
      JOIN public.charity_profiles cp ON cp.id = cw.charity_profile_id
      WHERE cp.claimed_by = p_user_id),
    'charity_agreements', (
      SELECT jsonb_agg(to_jsonb(ca)) FROM public.cfia_acceptances ca WHERE ca.user_id = p_user_id)
  ) || public.export_card_giving(p_user_id)
    || public.export_private_giving(p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.export_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.export_account(UUID) TO service_role;
