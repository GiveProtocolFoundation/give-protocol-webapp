-- Hide chosen charity listings from search and from their public page.
--
-- First use: the 14 made-up sample charities, which are still found by name and
-- by direct link in production. Nothing is deleted; removing a row from
-- hidden_charity_listings shows that listing again.
--
-- The tax ID is matched exactly as stored. '99-1230005' is a sample, while
-- '991230005' is a real organization in the IRS registry.

CREATE TABLE IF NOT EXISTS public.hidden_charity_listings (
  ein        TEXT PRIMARY KEY,
  reason     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.hidden_charity_listings IS
  'Listings left out of charity search and profile pages. ein is matched exactly as stored in charity_organizations and charity_profiles.';

-- No policies: only the service role and the functions below read it.
ALTER TABLE public.hidden_charity_listings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hidden_charity_listings FROM anon, authenticated;

INSERT INTO public.hidden_charity_listings (ein, reason) VALUES
  ('88-0001001', 'Sample charity: Green Earth Alliance'),
  ('88-0002001', 'Sample charity: Solar Aid Foundation'),
  ('99-1230001', 'Sample charity: Bright Futures Education Fund'),
  ('99-1230002', 'Sample charity: Healing Hearts Health Alliance'),
  ('99-1230003', 'Sample charity: Green Earth Conservation Network'),
  ('99-1230004', 'Sample charity: Families First Human Services'),
  ('99-1230005', 'Sample charity: Metropolitan Arts Council'),
  ('99-1230006', 'Sample charity: Food Banks United Network'),
  ('99-1230007', 'Sample charity: Youth Leaders Tomorrow Foundation'),
  ('99-1230008', 'Sample charity: Paws & Claws Animal Rescue'),
  ('99-1230009', 'Sample charity: Global Mission International'),
  ('99-1230010', 'Sample charity: Shelter & Hope Housing Initiative'),
  ('99-1230011', 'Sample charity: Neighborworks Community Development'),
  ('99-1230012', 'Sample charity: Mental Wellness Support Network')
ON CONFLICT (ein) DO NOTHING;

-- Unchanged except for the hidden_charity_listings condition in each query.
CREATE OR REPLACE FUNCTION public.search_charity_organizations(
  search_query    TEXT        DEFAULT NULL,
  filter_state    TEXT        DEFAULT NULL,
  filter_ntee     TEXT        DEFAULT NULL,
  filter_country  VARCHAR(2)  DEFAULT NULL,
  result_limit    INT         DEFAULT 20,
  result_offset   INT         DEFAULT 0
)
RETURNS TABLE (
  id                UUID,
  ein               TEXT,
  name              TEXT,
  city              TEXT,
  state             TEXT,
  zip               TEXT,
  ntee_cd           TEXT,
  deductibility     TEXT,
  is_on_platform    BOOLEAN,
  platform_charity_id TEXT,
  rank              REAL,
  country           VARCHAR(2),
  registry_source   VARCHAR(50)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET statement_timeout TO '30s'
AS $$
DECLARE
  clean_query  TEXT;
  is_ein_query BOOLEAN := FALSE;
  tsq          tsquery;
BEGIN
  clean_query := trim(coalesce(search_query, ''));

  IF length(clean_query) >= 2 THEN
    -- Detect EIN-style queries (digits and hyphens only)
    is_ein_query := clean_query ~ '^[0-9\-]+$';
    IF NOT is_ein_query THEN
      tsq := plainto_tsquery('english', clean_query);
    END IF;
  END IF;

  IF is_ein_query THEN
    -- ── EIN lookup: uses btree index on ein ──────────────────────────────
    RETURN QUERY
    SELECT
      co.id,
      co.ein, co.name, co.city, co.state, co.zip, co.ntee_cd,
      co.deductibility, co.is_on_platform,
      co.platform_charity_id::TEXT,
      0.0::REAL AS rank,
      co.country, co.registry_source
    FROM charity_organizations co
    WHERE
      co.ein ILIKE clean_query || '%'
      AND (filter_state   IS NULL OR co.state    = filter_state)
      AND (filter_ntee    IS NULL OR co.ntee_cd  LIKE filter_ntee || '%')
      AND (filter_country IS NULL OR co.country  = filter_country)
      AND co.ein <> ALL (ARRAY(SELECT h.ein FROM hidden_charity_listings h))
    ORDER BY co.is_on_platform DESC, co.name ASC
    LIMIT  result_limit
    OFFSET result_offset;

  ELSIF tsq IS NOT NULL THEN
    -- ── Full-text search via GIN index on search_vector ──────────────────
    RETURN QUERY
    SELECT
      co.id,
      co.ein, co.name, co.city, co.state, co.zip, co.ntee_cd,
      co.deductibility, co.is_on_platform,
      co.platform_charity_id::TEXT,
      ts_rank_cd(co.search_vector, tsq)::REAL AS rank,
      co.country, co.registry_source
    FROM charity_organizations co
    WHERE
      co.search_vector @@ tsq
      AND (filter_state   IS NULL OR co.state    = filter_state)
      AND (filter_ntee    IS NULL OR co.ntee_cd  LIKE filter_ntee || '%')
      AND (filter_country IS NULL OR co.country  = filter_country)
      AND co.ein <> ALL (ARRAY(SELECT h.ein FROM hidden_charity_listings h))
    ORDER BY co.is_on_platform DESC, rank DESC, co.name ASC
    LIMIT  result_limit
    OFFSET result_offset;

  ELSE
    -- ── Filter-only (no search term) ─────────────────────────────────────
    RETURN QUERY
    SELECT
      co.id,
      co.ein, co.name, co.city, co.state, co.zip, co.ntee_cd,
      co.deductibility, co.is_on_platform,
      co.platform_charity_id::TEXT,
      0.0::REAL AS rank,
      co.country, co.registry_source
    FROM charity_organizations co
    WHERE
      (filter_state   IS NULL OR co.state    = filter_state)
      AND (filter_ntee    IS NULL OR co.ntee_cd  LIKE filter_ntee || '%')
      AND (filter_country IS NULL OR co.country  = filter_country)
      AND co.ein <> ALL (ARRAY(SELECT h.ein FROM hidden_charity_listings h))
    ORDER BY co.is_on_platform DESC, co.name ASC
    LIMIT  result_limit
    OFFSET result_offset;
  END IF;
END;
$$;

-- Unchanged except that hidden rows are skipped, and that a new page takes the
-- registry's spelling of the tax ID.
CREATE OR REPLACE FUNCTION public.get_or_create_charity_profile(lookup_ein TEXT)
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
  WHERE cp.ein IN (v_ein, v_digits, v_hyphenated)
    AND NOT EXISTS (
      SELECT 1 FROM hidden_charity_listings h WHERE h.ein = cp.ein
    )
  LIMIT 1;

  IF NOT FOUND THEN
    -- Seed name/location from registry (handles all four EIN format combinations).
    SELECT co.ein, co.name, co.ntee_cd, co.city, co.state
    INTO v_org
    FROM charity_organizations co
    WHERE co.ein IN (v_ein, v_digits, v_hyphenated)
      AND NOT EXISTS (
        SELECT 1 FROM hidden_charity_listings h WHERE h.ein = co.ein
      )
    LIMIT 1;

    IF NOT FOUND THEN
      -- EIN not in registry — cannot create a profile for unknown organization.
      RETURN;
    END IF;

    -- Create new unclaimed profile.
    INSERT INTO charity_profiles (ein, name, ntee_code, location, status)
    VALUES (
      -- The registry's own spelling: a hidden page may hold the other one.
      v_org.ein,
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
