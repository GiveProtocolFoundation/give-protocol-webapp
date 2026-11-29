-- GIV-1047: Schedule teos-refresh cron job (daily at 03:00 UTC)
--
-- Registers a daily pg_cron job that POSTs to the teos-refresh Edge Function,
-- authenticating with the shared x-cron-secret header (CRON_SHARED_SECRET).
--
-- Secrets are read from Supabase Vault (production) with GUC fallback (local
-- dev), matching the invoke_ofac_refresh() / admin-alert-digest pattern:
--   - 'supabase_functions_url'
--   - 'CRON_SHARED_SECRET'
--
-- The teos-refresh function also accepts Authorization: Bearer
-- <SERVICE_ROLE_KEY> for manual/admin runs.
--
-- pg_cron fires -> invoke_teos_refresh() -> net.http_post -> teos-refresh edge fn

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ============================================================================
-- 1. Invoker function — reads secrets from vault, calls Edge Function
-- ============================================================================

CREATE OR REPLACE FUNCTION public.invoke_teos_refresh()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_functions_url TEXT;
  v_cron_secret   TEXT;
BEGIN
  -- Try vault first (production), fall back to GUC (local dev / staging)
  BEGIN
    SELECT decrypted_secret INTO v_functions_url
      FROM vault.decrypted_secrets
      WHERE name = 'supabase_functions_url'
      LIMIT 1;
    SELECT decrypted_secret INTO v_cron_secret
      FROM vault.decrypted_secrets
      WHERE name = 'CRON_SHARED_SECRET'
      LIMIT 1;

    IF v_functions_url IS NULL THEN
      v_functions_url := current_setting('app.supabase_functions_url', TRUE);
    END IF;
    IF v_cron_secret IS NULL THEN
      v_cron_secret := current_setting('app.cron_shared_secret', TRUE);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN;
  END;

  IF v_functions_url IS NULL OR v_cron_secret IS NULL THEN
    RAISE WARNING 'invoke_teos_refresh: missing vault/GUC secrets — skipping';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_functions_url || '/teos-refresh',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'x-cron-secret', v_cron_secret
    ),
    body    := '{}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_teos_refresh() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_teos_refresh() TO service_role;

COMMENT ON FUNCTION public.invoke_teos_refresh() IS
  'Calls the teos-refresh Edge Function via pg_net with the shared '
  'x-cron-secret header. Scheduled daily by pg_cron. Reads secrets from '
  'Vault (production) or GUC (local dev). GIV-1047.';


-- ============================================================================
-- 2. Schedule the cron job (idempotent)
-- ============================================================================

-- Remove existing schedule if present (idempotent re-run)
DO $$
BEGIN
  PERFORM cron.unschedule('teos-refresh-daily')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'teos-refresh-daily');
EXCEPTION WHEN OTHERS THEN
  -- pg_cron may not have the job yet; that's fine
  NULL;
END;
$$;

-- Schedule: daily at 03:00 UTC (after OFAC refresh at ~02:00, before business hours)
SELECT cron.schedule(
  'teos-refresh-daily',
  '0 3 * * *',
  $$SELECT public.invoke_teos_refresh()$$
);
