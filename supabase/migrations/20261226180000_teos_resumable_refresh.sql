-- MVP-CHR-01: load the IRS charity lists in small, resumable steps.
--
-- The first teos-refresh design (20261129000003/4) held both IRS files in one
-- edge function call and then updated 1.4 million charity_organizations rows
-- one by one. Edge functions stop at 256 MB of memory and 2 seconds of CPU, so
-- it could never finish.
--
-- How a run works now:
--   1. pg_cron calls teos_refresh_start() daily. It opens a row in
--      teos_refresh_log and schedules a worker job that ticks every minute.
--   2. While the run is in a download stage ('pub78', then 'revocations'), each
--      tick calls the teos-refresh edge function. The function streams the IRS
--      zip and hands the text over in chunks through teos_refresh_append(),
--      which parses it into a staging table and moves the run's byte offset in
--      the same transaction. A worker that is cut off resumes at that offset.
--   3. In the 'apply' stage the ticks copy the staging tables into the live
--      ones, one EIN prefix (00-99) at a time, writing only rows that changed.
--   4. The run closes and the worker job removes itself.
--
-- Until step 3 the live tables keep the previous list. If the IRS files have
-- not changed since the last good run, the run closes right after checking.
--
-- get_teos_status() now reads the two TEOS tables directly, so nothing has to
-- be copied onto charity_organizations.

-- ============================================================================
-- 1. Run state
-- ============================================================================

ALTER TABLE public.teos_refresh_log
  ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'pub78'
    CHECK (stage IN ('pub78', 'revocations', 'apply', 'done')),
  ADD COLUMN IF NOT EXISTS stage_offset BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lease_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pub78_version TEXT,
  ADD COLUMN IF NOT EXISTS revoc_version TEXT,
  ADD COLUMN IF NOT EXISTS lines_skipped INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.teos_refresh_log.stage IS 'Step the run is in: pub78 and revocations download, apply copies staging to the live tables';
COMMENT ON COLUMN public.teos_refresh_log.stage_offset IS 'Download stages: bytes of the unzipped file already staged. Apply stage: next EIN prefix (0-99)';
COMMENT ON COLUMN public.teos_refresh_log.lease_until IS 'While in the future, an edge function call is working on this run';
COMMENT ON COLUMN public.teos_refresh_log.pub78_version IS 'ETag / Last-Modified of the IRS Publication 78 file this run read';
COMMENT ON COLUMN public.teos_refresh_log.revoc_version IS 'ETag / Last-Modified of the IRS revocation file this run read';
COMMENT ON COLUMN public.teos_refresh_log.lines_skipped IS 'Lines of the IRS files that did not have the expected layout';

-- Only one run at a time.
CREATE UNIQUE INDEX IF NOT EXISTS idx_teos_refresh_log_one_running
  ON public.teos_refresh_log ((TRUE)) WHERE status = 'running';

-- Lookups are by ein, which the primary keys index. Nothing reads the other
-- indexes, and they add half again to the write-ahead log of a full load.
DROP INDEX IF EXISTS public.idx_teos_pub78_ein;
DROP INDEX IF EXISTS public.idx_teos_pub78_state;
DROP INDEX IF EXISTS public.idx_teos_pub78_updated;
DROP INDEX IF EXISTS public.idx_teos_revocations_ein;
DROP INDEX IF EXISTS public.idx_teos_revocations_date;
DROP INDEX IF EXISTS public.idx_teos_revocations_reinstatement;
DROP INDEX IF EXISTS public.idx_teos_revocations_updated;

-- ============================================================================
-- 2. Staging tables
-- ============================================================================
-- UNLOGGED: a database crash empties them. teos_refresh_apply() compares their
-- row counts with the run's totals first, so an emptied table fails the run
-- instead of wiping the live list.

CREATE UNLOGGED TABLE IF NOT EXISTS public.teos_pub78_staging (
  ein           TEXT NOT NULL,
  name          TEXT NOT NULL,
  city          TEXT,
  state         TEXT,
  country       TEXT,
  deductibility TEXT
);

CREATE UNLOGGED TABLE IF NOT EXISTS public.teos_revocations_staging (
  ein                     TEXT NOT NULL,
  name                    TEXT NOT NULL,
  city                    TEXT,
  state                   TEXT,
  zip                     TEXT,
  country                 TEXT,
  exemption_type          TEXT,
  revocation_date         DATE NOT NULL,
  revocation_posting_date DATE,
  reinstatement_date      DATE
);

CREATE INDEX IF NOT EXISTS idx_teos_pub78_staging_ein ON public.teos_pub78_staging (ein);
CREATE INDEX IF NOT EXISTS idx_teos_revocations_staging_ein ON public.teos_revocations_staging (ein);

ALTER TABLE public.teos_pub78_staging ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teos_revocations_staging ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teos_pub78_staging, public.teos_revocations_staging
  FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.teos_pub78_staging IS 'Work area of the TEOS refresh: Publication 78 rows of the run in progress';
COMMENT ON TABLE public.teos_revocations_staging IS 'Work area of the TEOS refresh: revocation rows of the run in progress';

-- ============================================================================
-- 3. Helpers
-- ============================================================================

-- The IRS data dictionary says MM/DD/YYYY; published files have also used
-- DD-MON-YYYY. Anything else is NULL.
CREATE OR REPLACE FUNCTION public.teos_parse_date(p_raw TEXT)
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN btrim(p_raw) ~ '^\d{1,2}/\d{1,2}/\d{4}$' THEN to_date(btrim(p_raw), 'MM/DD/YYYY')
    WHEN btrim(p_raw) ~ '^\d{1,2}-[A-Za-z]{3}-\d{4}$' THEN to_date(btrim(p_raw), 'DD-MON-YYYY')
    WHEN btrim(p_raw) ~ '^\d{4}-\d{2}-\d{2}$' THEN to_date(btrim(p_raw), 'YYYY-MM-DD')
  END;
$$;

CREATE OR REPLACE FUNCTION public.teos_refresh_close(p_run UUID, p_status TEXT, p_error TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE teos_refresh_log
     SET status = p_status,
         stage = CASE WHEN p_status = 'success' THEN 'done' ELSE stage END,
         finished_at = clock_timestamp(),
         lease_until = NULL,
         error_message = p_error
   WHERE id = p_run AND status = 'running';
  TRUNCATE teos_pub78_staging, teos_revocations_staging;
END;
$$;

-- ============================================================================
-- 4. Steps called by the edge function
-- ============================================================================

-- Takes the running download for this caller, or returns no row when there is
-- none or another call holds it.
CREATE OR REPLACE FUNCTION public.teos_refresh_claim()
RETURNS TABLE (
  run_id             UUID,
  run_stage          TEXT,
  run_offset         BIGINT,
  run_pub78_version  TEXT,
  run_revoc_version  TEXT,
  last_pub78_version TEXT,
  last_revoc_version TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH claimed AS (
    UPDATE teos_refresh_log l
       SET lease_until = NOW() + INTERVAL '150 seconds'
     WHERE l.status = 'running'
       AND l.stage IN ('pub78', 'revocations')
       AND (l.lease_until IS NULL OR l.lease_until < NOW())
    RETURNING l.*
  )
  SELECT c.id, c.stage, c.stage_offset, c.pub78_version, c.revoc_version,
         prev.pub78_version, prev.revoc_version
    FROM claimed c
    LEFT JOIN LATERAL (
      SELECT p.pub78_version, p.revoc_version
        FROM teos_refresh_log p
       WHERE p.status = 'success'
       ORDER BY p.started_at DESC
       LIMIT 1
    ) prev ON TRUE;
$$;

-- Starts (or restarts, when the IRS replaced a file mid-run) the download from
-- the first byte.
CREATE OR REPLACE FUNCTION public.teos_refresh_begin(
  p_run UUID, p_pub78_version TEXT, p_revoc_version TEXT
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE teos_refresh_log
     SET stage = 'pub78', stage_offset = 0, lines_skipped = 0,
         pub78_total = 0, revoc_total = 0,
         pub78_version = p_pub78_version, revoc_version = p_revoc_version
   WHERE id = p_run AND status = 'running';
  TRUNCATE teos_pub78_staging, teos_revocations_staging;
END;
$$;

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
  UPDATE teos_refresh_log
     SET pub78_version = p_pub78_version, revoc_version = p_revoc_version,
         pub78_total = (SELECT count(*) FROM teos_pub78_data),
         revoc_total = (SELECT count(*) FROM teos_revocations)
   WHERE id = p_run AND status = 'running';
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
  v_live   BIGINT;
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
    IF p_stage = 'pub78' THEN
      SELECT count(*) INTO v_live FROM teos_pub78_data;
    ELSE
      SELECT count(*) INTO v_live FROM teos_revocations;
    END IF;
    -- A changed layout or a cut-off file must not empty the live list.
    IF v_total = 0 OR v_total < v_live * 0.9 THEN
      PERFORM teos_refresh_close(p_run, 'failed',
        format('%s file has %s usable rows, the live list has %s; kept the live list',
               p_stage, v_total, v_live));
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

-- Lets the next tick continue. An error is kept on the run and tried again
-- until the run's time is up.
CREATE OR REPLACE FUNCTION public.teos_refresh_release(p_run UUID, p_error TEXT)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE teos_refresh_log
     SET lease_until = NULL, error_message = p_error
   WHERE id = p_run AND status = 'running';
$$;

-- ============================================================================
-- 5. Steps called by pg_cron
-- ============================================================================

-- Copies one EIN prefix after another from staging to the live tables for up
-- to p_seconds, writing only what changed.
CREATE OR REPLACE FUNCTION public.teos_refresh_apply(p_run UUID, p_seconds INTEGER)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run    teos_refresh_log%ROWTYPE;
  v_prefix INTEGER;
  v_from   TEXT;
  v_to     TEXT;
  v_pub78  INTEGER;
  v_revoc  INTEGER;
BEGIN
  SELECT * INTO v_run FROM teos_refresh_log
    WHERE id = p_run AND status = 'running' AND stage = 'apply' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF (SELECT count(*) FROM teos_pub78_staging) <> v_run.pub78_total
     OR (SELECT count(*) FROM teos_revocations_staging) <> v_run.revoc_total THEN
    PERFORM teos_refresh_close(p_run, 'failed', 'Staging tables lost rows; kept the live list');
    RETURN;
  END IF;

  v_prefix := v_run.stage_offset;
  WHILE v_prefix < 100 LOOP
    v_from := lpad(v_prefix::TEXT, 2, '0') || '0000000';
    v_to   := lpad(v_prefix::TEXT, 2, '0') || '9999999';

    INSERT INTO teos_pub78_data AS live
      (ein, name, city, state, country, deductibility, snapshot_id)
    SELECT DISTINCT ON (s.ein)
           s.ein, s.name, s.city, s.state, s.country, s.deductibility, p_run
      FROM teos_pub78_staging s
     WHERE s.ein BETWEEN v_from AND v_to
     ORDER BY s.ein, s.name, s.deductibility
    ON CONFLICT (ein) DO UPDATE
       SET name = EXCLUDED.name, city = EXCLUDED.city, state = EXCLUDED.state,
           country = EXCLUDED.country, deductibility = EXCLUDED.deductibility,
           snapshot_id = EXCLUDED.snapshot_id, updated_at = NOW()
     WHERE (live.name, live.city, live.state, live.country, live.deductibility)
           IS DISTINCT FROM
           (EXCLUDED.name, EXCLUDED.city, EXCLUDED.state, EXCLUDED.country, EXCLUDED.deductibility);
    GET DIAGNOSTICS v_pub78 = ROW_COUNT;

    DELETE FROM teos_pub78_data live
     WHERE live.ein BETWEEN v_from AND v_to
       AND NOT EXISTS (SELECT 1 FROM teos_pub78_staging s WHERE s.ein = live.ein);

    -- An organization can be revoked more than once: the latest one counts.
    INSERT INTO teos_revocations AS live
      (ein, name, city, state, zip, country, exemption_type,
       revocation_date, revocation_posting_date, reinstatement_date, snapshot_id)
    SELECT DISTINCT ON (s.ein)
           s.ein, s.name, s.city, s.state, s.zip, s.country, s.exemption_type,
           s.revocation_date, s.revocation_posting_date, s.reinstatement_date, p_run
      FROM teos_revocations_staging s
     WHERE s.ein BETWEEN v_from AND v_to
     ORDER BY s.ein, s.revocation_date DESC, s.reinstatement_date DESC NULLS LAST,
              s.revocation_posting_date DESC NULLS LAST, s.name
    ON CONFLICT (ein) DO UPDATE
       SET name = EXCLUDED.name, city = EXCLUDED.city, state = EXCLUDED.state,
           zip = EXCLUDED.zip, country = EXCLUDED.country,
           exemption_type = EXCLUDED.exemption_type,
           revocation_date = EXCLUDED.revocation_date,
           revocation_posting_date = EXCLUDED.revocation_posting_date,
           reinstatement_date = EXCLUDED.reinstatement_date,
           snapshot_id = EXCLUDED.snapshot_id, updated_at = NOW()
     WHERE (live.name, live.city, live.state, live.zip, live.country, live.exemption_type,
            live.revocation_date, live.revocation_posting_date, live.reinstatement_date)
           IS DISTINCT FROM
           (EXCLUDED.name, EXCLUDED.city, EXCLUDED.state, EXCLUDED.zip, EXCLUDED.country,
            EXCLUDED.exemption_type, EXCLUDED.revocation_date,
            EXCLUDED.revocation_posting_date, EXCLUDED.reinstatement_date);
    GET DIAGNOSTICS v_revoc = ROW_COUNT;

    DELETE FROM teos_revocations live
     WHERE live.ein BETWEEN v_from AND v_to
       AND NOT EXISTS (SELECT 1 FROM teos_revocations_staging s WHERE s.ein = live.ein);

    v_prefix := v_prefix + 1;
    -- Rows written, new and changed together.
    UPDATE teos_refresh_log
       SET stage_offset = v_prefix,
           pub78_updated = pub78_updated + v_pub78,
           revoc_updated = revoc_updated + v_revoc
     WHERE id = p_run;

    EXIT WHEN clock_timestamp() > NOW() + make_interval(secs => p_seconds);
  END LOOP;

  IF v_prefix >= 100 THEN
    PERFORM teos_refresh_close(p_run, 'success', NULL);
  END IF;
END;
$$;

-- One step of the running refresh. Removes the worker job when none is running.
CREATE OR REPLACE FUNCTION public.teos_refresh_tick()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run teos_refresh_log%ROWTYPE;
BEGIN
  SELECT * INTO v_run FROM teos_refresh_log WHERE status = 'running';

  IF FOUND AND v_run.started_at < NOW() - INTERVAL '3 hours' THEN
    PERFORM teos_refresh_close(v_run.id, 'failed',
      COALESCE(v_run.error_message, format('Not finished after 3 hours (stage %s)', v_run.stage)));
  ELSIF FOUND AND v_run.stage = 'apply' THEN
    -- 10 seconds of every minute: the first load writes about 800 MB of
    -- write-ahead log, and a slow pace lets the server clear it as it goes. At
    -- full speed it filled the disk of a small test project.
    PERFORM teos_refresh_apply(v_run.id, 10);
  ELSIF FOUND AND (v_run.lease_until IS NULL OR v_run.lease_until < NOW()) THEN
    PERFORM invoke_teos_refresh();
  END IF;

  IF NOT EXISTS (SELECT 1 FROM teos_refresh_log WHERE status = 'running') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'teos-refresh-worker';
  END IF;
END;
$$;

-- Opens a run, unless one is in progress, and starts the worker job.
CREATE OR REPLACE FUNCTION public.teos_refresh_start()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM teos_refresh_log WHERE status = 'running') THEN
    INSERT INTO teos_refresh_log (status) VALUES ('running');
  END IF;
  PERFORM cron.schedule('teos-refresh-worker', '* * * * *',
                        'SELECT public.teos_refresh_tick()');
END;
$$;

REVOKE ALL ON FUNCTION
  public.teos_parse_date(TEXT),
  public.teos_refresh_close(UUID, TEXT, TEXT),
  public.teos_refresh_claim(),
  public.teos_refresh_begin(UUID, TEXT, TEXT),
  public.teos_refresh_unchanged(UUID, TEXT, TEXT),
  public.teos_refresh_append(UUID, TEXT, BIGINT, BIGINT, TEXT, BOOLEAN),
  public.teos_refresh_release(UUID, TEXT),
  public.teos_refresh_apply(UUID, INTEGER),
  public.teos_refresh_tick(),
  public.teos_refresh_start()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.teos_refresh_claim(),
  public.teos_refresh_begin(UUID, TEXT, TEXT),
  public.teos_refresh_unchanged(UUID, TEXT, TEXT),
  public.teos_refresh_append(UUID, TEXT, BIGINT, BIGINT, TEXT, BOOLEAN),
  public.teos_refresh_release(UUID, TEXT),
  public.teos_refresh_start()
TO service_role;

-- ============================================================================
-- 6. Status lookup reads the TEOS tables directly
-- ============================================================================
-- Same columns and same status rules as before. is_in_pub78 now says whether
-- the organization is in Publication 78 even when it was once revoked, and
-- last_checked_at is the last run that finished.

CREATE OR REPLACE FUNCTION public.get_teos_status(p_ein TEXT)
RETURNS TABLE (
  ein                   TEXT,
  name                  TEXT,
  pub78_status          TEXT,
  deductibility         TEXT,
  revocation_date       DATE,
  reinstatement_date    DATE,
  last_checked_at       TIMESTAMPTZ,
  is_in_pub78           BOOLEAN,
  is_revoked            BOOLEAN,
  is_reinstated         BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    co.ein,
    co.name,
    CASE
      WHEN checked.finished_at IS NULL THEN NULL
      WHEN r.reinstatement_date IS NOT NULL THEN 'reinstated'
      WHEN r.ein IS NOT NULL THEN 'revoked'
      WHEN p.ein IS NOT NULL THEN 'eligible'
      ELSE 'not_found'
    END,
    p.deductibility,
    r.revocation_date,
    r.reinstatement_date,
    checked.finished_at,
    p.ein IS NOT NULL,
    r.ein IS NOT NULL AND r.reinstatement_date IS NULL,
    r.reinstatement_date IS NOT NULL
  FROM charity_organizations co
  LEFT JOIN teos_pub78_data p ON p.ein = co.ein
  LEFT JOIN teos_revocations r ON r.ein = co.ein
  LEFT JOIN LATERAL (
    SELECT l.finished_at FROM teos_refresh_log l
     WHERE l.status = 'success' ORDER BY l.started_at DESC LIMIT 1
  ) checked ON TRUE
  WHERE co.ein = p_ein AND co.country = 'US'
  LIMIT 1;
$$;

COMMENT ON COLUMN public.charity_organizations.teos_pub78_status IS 'Unused: get_teos_status() reads the TEOS tables directly';
COMMENT ON COLUMN public.charity_organizations.teos_deductibility IS 'Unused: get_teos_status() reads the TEOS tables directly';
COMMENT ON COLUMN public.charity_organizations.teos_revocation_date IS 'Unused: get_teos_status() reads the TEOS tables directly';
COMMENT ON COLUMN public.charity_organizations.teos_reinstatement_date IS 'Unused: get_teos_status() reads the TEOS tables directly';
COMMENT ON COLUMN public.charity_organizations.teos_last_checked_at IS 'Unused: get_teos_status() reads the TEOS tables directly';

-- ============================================================================
-- 7. Schedule, and load the list now instead of at the next 03:00 UTC
-- ============================================================================

SELECT cron.schedule('teos-refresh-daily', '0 3 * * *', 'SELECT public.teos_refresh_start()');
SELECT public.teos_refresh_start();
