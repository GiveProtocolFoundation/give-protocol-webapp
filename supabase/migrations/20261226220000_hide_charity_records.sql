-- A profile page also reads the registry record through this function, so the
-- direct link of a hidden listing still opened a page built from that record.
-- Unchanged except for the hidden_charity_listings condition.
CREATE OR REPLACE FUNCTION public.get_charity_record_by_ein(lookup_ein TEXT)
RETURNS TABLE (
  ein              TEXT,
  name             TEXT,
  ico              TEXT,
  street           TEXT,
  city             TEXT,
  state            TEXT,
  zip              TEXT,
  group_exemption  TEXT,
  subsection       TEXT,
  affiliation      TEXT,
  classification   TEXT,
  ruling           TEXT,
  deductibility    TEXT,
  foundation       TEXT,
  activity         TEXT,
  organization     TEXT,
  status           TEXT,
  ntee_cd          TEXT,
  sort_name        TEXT,
  is_on_platform   BOOLEAN,
  country          TEXT,
  registry_source  TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_normalized TEXT;
BEGIN
  -- Strip hyphens/non-digits for US EINs; keep original for international IDs
  v_normalized := regexp_replace(COALESCE(lookup_ein, ''), '-', '', 'g');

  RETURN QUERY
  SELECT
    co.ein,
    co.name,
    co.ico,
    co.street,
    co.city,
    co.state,
    co.zip,
    co.group_exemption,
    co.subsection,
    co.affiliation,
    co.classification,
    co.ruling,
    co.deductibility,
    co.foundation,
    co.activity,
    co.organization,
    co.status,
    co.ntee_cd,
    co.sort_name,
    co.is_on_platform,
    co.country::TEXT,
    co.registry_source::TEXT
  FROM charity_organizations co
  WHERE co.ein IN (v_normalized, lookup_ein)
    AND NOT EXISTS (
      SELECT 1 FROM hidden_charity_listings h WHERE h.ein = co.ein
    )
  LIMIT 1;
END;
$$;
