-- =============================================================================
-- Migration: OFAC candidate lookup
-- MVP-CHR-01, MVP-CHR-07: screen a charity without downloading the whole list.
--
-- Every screen used to read all of ofac_sdn_entries (about 20,000 rows, 1,000
-- per request) into the edge function, which took about 10 seconds. The
-- database now returns only the entries that could match, and the matcher in
-- _shared/ofac.ts still makes the decision.
--
-- The lookup must never miss an entry that the matcher would flag. The matcher
-- needs every meaningful word of the screened name to appear in one name of
-- the entry, so the lookup returns each entry whose names together contain all
-- of those words. It knows nothing about ignored words such as "Ltd": the edge
-- function leaves those out of the words it sends.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Words of every name of an entry
-- ─────────────────────────────────────────────────────────────────────────────
-- Same steps as normalizeName() in _shared/ofac.ts. The "C" collation keeps
-- the lowercase step and the a-z range independent of the database locale.
CREATE OR REPLACE FUNCTION public.ofac_name_tokens(p_name TEXT, p_alt_names TEXT[])
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT pg_catalog.array_remove(
    pg_catalog.string_to_array(
      pg_catalog.regexp_replace(
        pg_catalog.lower(
          pg_catalog.regexp_replace(
            pg_catalog.normalize(
              pg_catalog.concat_ws(
                ' ', p_name, pg_catalog.array_to_string(p_alt_names, ' ')
              ),
              'NFKD'
            ),
            '[\u0300-\u036f]', '', 'g'
          ) COLLATE "C"
        ),
        '[^a-z0-9]+', ' ', 'g'
      ),
      ' '
    ),
    ''
  );
$$;

COMMENT ON FUNCTION public.ofac_name_tokens(TEXT, TEXT[]) IS
  'Normalized words of an SDN entry''s name and alternate names. Must follow '
  'normalizeName() in supabase/functions/_shared/ofac.ts.';

REVOKE ALL ON FUNCTION public.ofac_name_tokens(TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ofac_name_tokens(TEXT, TEXT[]) TO service_role;

-- Generated, so the words can never be older than the names: the daily refresh
-- needs no change, and existing rows are filled in here.
ALTER TABLE public.ofac_sdn_entries
  ADD COLUMN IF NOT EXISTS name_tokens TEXT[]
  GENERATED ALWAYS AS (public.ofac_name_tokens(name, alt_names)) STORED;

CREATE INDEX IF NOT EXISTS idx_ofac_sdn_entries_name_tokens
  ON public.ofac_sdn_entries USING gin (name_tokens);

CREATE INDEX IF NOT EXISTS idx_ofac_sdn_entries_addresses
  ON public.ofac_sdn_entries USING gin (digital_currency_addresses jsonb_path_ops);

CREATE INDEX IF NOT EXISTS idx_ofac_sdn_entries_snapshot_at
  ON public.ofac_sdn_entries (snapshot_at);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Candidate lookup (edge functions only)
-- ─────────────────────────────────────────────────────────────────────────────
-- Returns one JSON object, so the API's 1,000-row limit can't cut the
-- candidates short. list_size lets the caller tell "no candidates" from "the
-- list is empty", which must not count as a pass.
CREATE OR REPLACE FUNCTION public.find_ofac_candidates(
  p_names JSONB,
  p_address_keys TEXT[]
)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH candidate_numbers AS (
    SELECT e.entity_number
    FROM pg_catalog.jsonb_array_elements(p_names) AS n(words)
    CROSS JOIN LATERAL (
      SELECT pg_catalog.array_agg(w.word) AS words
      FROM pg_catalog.jsonb_array_elements_text(n.words) AS w(word)
    ) AS screened
    JOIN public.ofac_sdn_entries e ON e.name_tokens @> screened.words
    UNION
    SELECT e.entity_number
    FROM pg_catalog.unnest(p_address_keys) AS a(address_key)
    JOIN public.ofac_sdn_entries e
      ON e.digital_currency_addresses @> pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('key', a.address_key)
      )
  )
  SELECT pg_catalog.jsonb_build_object(
    'list_size', (SELECT pg_catalog.count(*) FROM public.ofac_sdn_entries),
    'snapshot_at', (SELECT pg_catalog.max(s.snapshot_at) FROM public.ofac_sdn_entries s),
    'entries', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'entity_number', e.entity_number,
            'name', e.name,
            'entry_type', e.entry_type,
            'programs', e.programs,
            'remark', e.remark,
            'alt_names', e.alt_names,
            'digital_currency_addresses', e.digital_currency_addresses
          )
          -- The matcher reports the first match, so keep the old list order.
          ORDER BY e.entity_number
        )
        FROM public.ofac_sdn_entries e
        JOIN candidate_numbers c ON c.entity_number = e.entity_number
      ),
      '[]'::pg_catalog.jsonb
    )
  );
$$;

COMMENT ON FUNCTION public.find_ofac_candidates(JSONB, TEXT[]) IS
  'SDN entries that could match the screened names (an array of word arrays) '
  'or wallet address keys, with the size and date of the list. The matcher in '
  '_shared/ofac.ts decides. Service role only.';

REVOKE ALL ON FUNCTION public.find_ofac_candidates(JSONB, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_ofac_candidates(JSONB, TEXT[]) TO service_role;
