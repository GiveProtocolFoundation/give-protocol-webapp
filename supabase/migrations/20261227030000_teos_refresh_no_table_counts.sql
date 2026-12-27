-- TEOS refresh: read row totals from the last good run instead of counting the
-- live tables.
--
-- The API stops a statement after 8 seconds. Counting 2.7 million rows that are
-- not in memory can take longer: the first daily run in production
-- (2026-12-27) was cancelled twice in teos_refresh_unchanged before it
-- succeeded. teos_refresh_append made the same count at the end of each file.
-- Both functions are otherwise unchanged from 20261226210000.

-- Closes a run whose files are the ones the last good run loaded.
CREATE OR REPLACE FUNCTION public.teos_refresh_unchanged(
  p_run UUID, p_pub78_version TEXT, p_revoc_version TEXT
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE teos_refresh_log l
     SET pub78_version = p_pub78_version, revoc_version = p_revoc_version,
         pub78_total = prev.pub78_total, revoc_total = prev.revoc_total
    FROM (SELECT p.pub78_total, p.revoc_total
            FROM teos_refresh_log p
           WHERE p.status = 'success'
           ORDER BY p.started_at DESC
           LIMIT 1) AS prev
   WHERE l.id = p_run AND l.status = 'running';
  PERFORM teos_refresh_close(p_run, 'success', NULL);
END;
$$;

-- Stages the whole lines in p_chunk, which start at byte p_offset of the
-- unzipped file and end at p_next_offset. Returns FALSE, writing nothing, when
-- the run is no longer at p_offset; the caller must then stop.
CREATE OR REPLACE FUNCTION public.teos_refresh_append(
  p_run UUID, p_stage TEXT, p_offset BIGINT, p_next_offset BIGINT,
  p_chunk TEXT, p_is_last BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lines  INTEGER;
  v_rows   INTEGER;
  v_total  INTEGER;
  v_last   INTEGER;
BEGIN
  PERFORM 1 FROM teos_refresh_log
    WHERE id = p_run AND status = 'running'
      AND stage = p_stage AND stage_offset = p_offset
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  SELECT count(*) INTO v_lines
    FROM string_to_table(p_chunk, E'\n') AS line
   WHERE btrim(line, E' \r') <> '';

  IF p_stage = 'pub78' THEN
    INSERT INTO teos_pub78_staging (ein, name, city, state, country, deductibility)
    SELECT btrim(f[1]), btrim(f[2]), NULLIF(btrim(f[3]), ''), NULLIF(btrim(f[4]), ''),
           NULLIF(btrim(f[5]), ''), NULLIF(btrim(f[6]), '')
      FROM (SELECT string_to_array(rtrim(line, E'\r'), '|') AS f
              FROM string_to_table(p_chunk, E'\n') AS line) AS parsed
     WHERE cardinality(f) = 6 AND btrim(f[1]) ~ '^\d{9}$';
  ELSE
    -- EIN|Name|Doing business as|Address|City|State|ZIP|Country|Subsection|
    -- Revocation date|Posting date|Reinstatement date
    INSERT INTO teos_revocations_staging (
      ein, name, city, state, zip, country, exemption_type,
      revocation_date, revocation_posting_date, reinstatement_date)
    SELECT btrim(f[1]), btrim(f[2]), NULLIF(btrim(f[5]), ''), NULLIF(btrim(f[6]), ''),
           NULLIF(btrim(f[7]), ''), NULLIF(btrim(f[8]), ''), NULLIF(btrim(f[9]), ''),
           teos_parse_date(f[10]), teos_parse_date(f[11]), teos_parse_date(f[12])
      FROM (SELECT string_to_array(rtrim(line, E'\r'), '|') AS f
              FROM string_to_table(p_chunk, E'\n') AS line) AS parsed
     WHERE cardinality(f) = 12 AND btrim(f[1]) ~ '^\d{9}$'
       AND teos_parse_date(f[10]) IS NOT NULL;
  END IF;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  UPDATE teos_refresh_log
     SET stage_offset  = p_next_offset,
         lease_until   = NOW() + INTERVAL '150 seconds',
         error_message = NULL,
         lines_skipped = lines_skipped + v_lines - v_rows,
         pub78_total   = pub78_total + CASE WHEN p_stage = 'pub78' THEN v_rows ELSE 0 END,
         revoc_total   = revoc_total + CASE WHEN p_stage = 'revocations' THEN v_rows ELSE 0 END
   WHERE id = p_run
  RETURNING CASE WHEN p_stage = 'pub78' THEN pub78_total ELSE revoc_total END INTO v_total;

  IF p_is_last THEN
    SELECT CASE WHEN p_stage = 'pub78' THEN p.pub78_total ELSE p.revoc_total END INTO v_last
      FROM teos_refresh_log p
     WHERE p.status = 'success'
     ORDER BY p.started_at DESC
     LIMIT 1;
    -- A changed layout or a cut-off file must not empty the live list.
    IF v_total = 0 OR v_total < COALESCE(v_last, 0) * 0.9 THEN
      PERFORM teos_refresh_close(p_run, 'failed',
        format('%s file has %s usable rows, the last load had %s; kept the live list',
               p_stage, v_total, v_last));
      RETURN TRUE;
    END IF;
    UPDATE teos_refresh_log
       SET stage = CASE WHEN p_stage = 'pub78' THEN 'revocations' ELSE 'apply' END,
           stage_offset = 0
     WHERE id = p_run;
  END IF;

  RETURN TRUE;
END;
$$;
