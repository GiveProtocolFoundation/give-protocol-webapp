-- =============================================================================
-- TEOS refresh checks (migrations 20261226210000, 20261227030000)
--
-- One transaction, rolled back; nothing persists. Run as the database owner on
-- a non-production project with no refresh running and empty teos_* tables.
-- Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _teos_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _teos_results VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' END);
$$;

-- Load two files in one go, as the edge function and the worker job would.
-- Returns the closed run.
CREATE FUNCTION pg_temp.load(p_pub78 text, p_revoc text)
RETURNS public.teos_refresh_log LANGUAGE plpgsql AS $$
DECLARE
  v_run uuid;
  v_log public.teos_refresh_log;
BEGIN
  PERFORM public.teos_refresh_start();
  SELECT run_id INTO v_run FROM public.teos_refresh_claim();
  PERFORM public.teos_refresh_begin(v_run, 'a', 'b');
  PERFORM public.teos_refresh_append(v_run, 'pub78', 0, 100, p_pub78, TRUE);
  PERFORM public.teos_refresh_append(v_run, 'revocations', 0, 100, p_revoc, TRUE);
  PERFORM public.teos_refresh_tick();
  SELECT * INTO v_log FROM public.teos_refresh_log WHERE id = v_run;
  -- NOW() is fixed inside this transaction; keep the runs in order.
  UPDATE public.teos_refresh_log SET started_at = started_at - INTERVAL '1 day';
  RETURN v_log;
END;
$$;

INSERT INTO public.charity_organizations (ein, name, country) VALUES
  ('990000001', 'Kept', 'US'), ('990000002', 'Revoked twice', 'US'), ('990000009', 'Unknown', 'US');

SELECT pg_temp.check_that('no status before the first load',
  (SELECT pub78_status IS NULL FROM public.get_teos_status('990000001')));

SELECT pg_temp.check_that('first load closes as success and counts bad lines',
  (SELECT l.status = 'success' AND l.pub78_total = 3 AND l.revoc_total = 2 AND l.lines_skipped = 2
     FROM pg_temp.load(
       E'\r\n990000001|Kept|Boston|MA|United States|PC\r\n990000003|Leaves|Boston|MA|United States|PF\r\n'
       || E'990000004|Renamed|Boston|MA|United States|EO,LODGE\r\nnot a record\r\n\r\n',
       E'990000002|Twice||1 Main St|Boston|MA|02101|US|03|15-MAY-2010|01-JUN-2011|15-MAY-2010\r\n'
       || E'990000002|Twice||1 Main St|Boston|MA|02101|US|03|15-MAY-2020|01-JUN-2021|\r\n'
       || E'990000005|No date||1 Main St|Boston|MA|02101|US|03|||\r\n') l));

SELECT pg_temp.check_that('columns land where they belong',
  (SELECT city = 'Boston' AND zip = '02101' AND country = 'US' AND exemption_type = '03'
      AND revocation_posting_date = DATE '2021-06-01'
     FROM public.teos_revocations WHERE ein = '990000002'));
SELECT pg_temp.check_that('the latest revocation counts',
  (SELECT pub78_status = 'revoked' AND is_revoked AND revocation_date = DATE '2020-05-15'
     FROM public.get_teos_status('990000002')));
SELECT pg_temp.check_that('eligible and not_found',
  (SELECT pub78_status = 'eligible' AND is_in_pub78 AND deductibility = 'PC' FROM public.get_teos_status('990000001'))
  AND (SELECT pub78_status = 'not_found' FROM public.get_teos_status('990000009')));
SELECT pg_temp.check_that('the worker job removes itself',
  NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'teos-refresh-worker'));

SELECT pg_temp.check_that('second load writes only the changes',
  (SELECT l.status = 'success' AND l.pub78_updated = 2 AND l.revoc_updated = 0
     FROM pg_temp.load(
       E'990000001|Kept|Boston|MA|United States|PC\n990000004|New name|Boston|MA|United States|EO,LODGE\n'
       || E'990000006|Joins|Boston|MA|United States|PC\n',
       E'990000002|Twice||1 Main St|Boston|MA|02101|US|03|15-MAY-2010|01-JUN-2011|15-MAY-2010\n'
       || E'990000002|Twice||1 Main St|Boston|MA|02101|US|03|15-MAY-2020|01-JUN-2021|\n') l));
SELECT pg_temp.check_that('an organization that left the list is removed',
  (SELECT array_agg(ein ORDER BY ein) = ARRAY['990000001', '990000004', '990000006'] FROM public.teos_pub78_data));

SELECT pg_temp.check_that('a much shorter file fails the run and keeps the list',
  (SELECT l.status = 'failed' AND l.error_message LIKE 'pub78 file has 1 usable rows%'
     FROM pg_temp.load(E'990000001|Kept|Boston|MA|United States|PC\n', '') l)
  AND (SELECT count(*) = 3 FROM public.teos_pub78_data));

-- Unchanged files
SELECT public.teos_refresh_start();
SELECT public.teos_refresh_unchanged(run_id, 'a', 'b') FROM public.teos_refresh_claim();
SELECT pg_temp.check_that('an unchanged run succeeds with the totals of the last good run',
  (SELECT l.status = 'success' AND l.pub78_total = 3 AND l.revoc_total = 2 AND l.pub78_version = 'a'
     FROM public.teos_refresh_log l ORDER BY l.started_at DESC LIMIT 1));
UPDATE public.teos_refresh_log SET started_at = started_at - INTERVAL '1 day';

-- Lease and offset
SELECT public.teos_refresh_start();
CREATE TEMP TABLE _claim ON COMMIT DROP AS SELECT * FROM public.teos_refresh_claim();
SELECT pg_temp.check_that('a claimed run cannot be claimed again',
  (SELECT count(*) = 1 FROM _claim) AND NOT EXISTS (SELECT 1 FROM public.teos_refresh_claim()));
SELECT pg_temp.check_that('a chunk for another offset is refused',
  (SELECT NOT public.teos_refresh_append(run_id, 'pub78', 5, 10, E'990000001|Kept|||US|PC\n', FALSE) FROM _claim));

-- Emptied staging tables
SELECT public.teos_refresh_append(run_id, 'pub78', 0, 9,
  (SELECT string_agg(format('%s|N|||US|PC', ein), E'\n') FROM public.teos_pub78_data), TRUE) FROM _claim;
SELECT public.teos_refresh_append(run_id, 'revocations', 0, 9,
  E'990000002|Twice||1 Main St|Boston|MA|02101|US|03|15-MAY-2010|01-JUN-2011|15-MAY-2010\n'
       || E'990000002|Twice||1 Main St|Boston|MA|02101|US|03|15-MAY-2020|01-JUN-2021|\n', TRUE) FROM _claim;
TRUNCATE public.teos_pub78_staging;
SELECT public.teos_refresh_tick();
SELECT pg_temp.check_that('lost staging rows fail the run and keep the list',
  (SELECT l.status = 'failed' AND l.error_message LIKE 'Staging tables lost rows%'
     FROM public.teos_refresh_log l JOIN _claim c ON c.run_id = l.id)
  AND (SELECT count(*) = 3 FROM public.teos_pub78_data));

SELECT public.teos_refresh_start();
UPDATE public.teos_refresh_log SET started_at = NOW() - INTERVAL '4 hours' WHERE status = 'running';
SELECT public.teos_refresh_tick();
SELECT pg_temp.check_that('a run that never finishes is closed after 3 hours',
  NOT EXISTS (SELECT 1 FROM public.teos_refresh_log WHERE status = 'running'));

SELECT pg_temp.check_that('visitors cannot run the refresh or read the staging tables',
  NOT has_function_privilege('anon', 'public.teos_refresh_start()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated',
    'public.teos_refresh_append(uuid, text, bigint, bigint, text, boolean)', 'EXECUTE')
  AND NOT has_table_privilege('anon', 'public.teos_pub78_staging', 'SELECT'));

SELECT test, result FROM _teos_results;

ROLLBACK;
