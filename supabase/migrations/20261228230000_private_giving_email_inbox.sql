-- =============================================================================
-- Private giving records: email forwarding inbox (phase 2)
--
-- Adds each donor's private rotatable alias (@in.giveprotocol.net) and a
-- temporary encrypted inbox for raw emailed receipts. The Cloudflare Email
-- Worker looks up the alias, fetches the donor's HPKE public key, encrypts the
-- raw message in memory, and writes the ciphertext to the private
-- `receipt-inbox` storage bucket.
--
-- No sender, subject, body, or receipt content is stored in readable columns.
-- Unopened inbox emails expire after 90 days. Confirmed records live in
-- external_giving_records and are never deleted on a timer.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Donor's private rotatable receipt alias
-- -----------------------------------------------------------------------------
CREATE TABLE public.donor_receipt_aliases (
  user_id     UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  alias       TEXT        NOT NULL UNIQUE
    CONSTRAINT donor_receipt_aliases_alias_check
      CHECK (alias ~ '^[a-z0-9]{16,32}$'),
  enabled     BOOLEAN     NOT NULL DEFAULT true,
  daily_limit INTEGER     NOT NULL DEFAULT 25
    CONSTRAINT donor_receipt_aliases_daily_limit_check
      CHECK (daily_limit BETWEEN 1 AND 100),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.donor_receipt_aliases IS
  'Private rotatable email forwarding alias (<alias>@in.giveprotocol.net) for a donor''s encrypted receipt inbox.';

CREATE TRIGGER donor_receipt_aliases_touch_updated_at
  BEFORE UPDATE ON public.donor_receipt_aliases
  FOR EACH ROW EXECUTE FUNCTION public.private_giving_touch_updated_at();

ALTER TABLE public.donor_receipt_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.donor_receipt_aliases FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.donor_receipt_aliases TO authenticated;

CREATE POLICY "Donors read own receipt alias"
  ON public.donor_receipt_aliases FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors create own receipt alias"
  ON public.donor_receipt_aliases FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors update own receipt alias"
  ON public.donor_receipt_aliases FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors delete own receipt alias"
  ON public.donor_receipt_aliases FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- Temporary encrypted receipt inbox
-- -----------------------------------------------------------------------------
CREATE TABLE public.receipt_inbox (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path TEXT        NOT NULL UNIQUE
    CONSTRAINT receipt_inbox_path_check
      CHECK (length(storage_path) BETWEEN 10 AND 200),
  size_bytes   INTEGER     NOT NULL
    CONSTRAINT receipt_inbox_size_check
      CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '90 days')
);

CREATE INDEX idx_receipt_inbox_user_received
  ON public.receipt_inbox (user_id, received_at DESC);

CREATE INDEX idx_receipt_inbox_expires
  ON public.receipt_inbox (expires_at);

COMMENT ON TABLE public.receipt_inbox IS
  'Temporary metadata for encrypted raw emailed receipts stored in the private receipt-inbox bucket. Deleted on confirm/dismiss or after 90 days.';

ALTER TABLE public.receipt_inbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.receipt_inbox FROM anon, authenticated;
GRANT SELECT, DELETE ON public.receipt_inbox TO authenticated;
GRANT SELECT, DELETE ON public.receipt_inbox TO service_role;

CREATE POLICY "Donors read own receipt inbox"
  ON public.receipt_inbox FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Donors delete own receipt inbox"
  ON public.receipt_inbox FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- Private storage bucket for encrypted raw emailed receipts (10 MB max)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('receipt-inbox', 'receipt-inbox', false, 10485760)
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 10485760;

CREATE POLICY "Donors read own receipt inbox files"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipt-inbox'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

CREATE POLICY "Donors delete own receipt inbox files"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'receipt-inbox'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

-- -----------------------------------------------------------------------------
-- Server-only alias resolver used by the Cloudflare Email Worker
-- Returns NULL identically for unknown, disabled, or vaultless aliases.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.resolve_receipt_alias(p_alias TEXT)
RETURNS TABLE (
  user_id     UUID,
  public_key  TEXT,
  key_version INTEGER,
  daily_limit INTEGER,
  today_count INTEGER,
  total_bytes BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    a.user_id,
    v.public_key,
    v.key_version,
    a.daily_limit,
    (
      SELECT count(*)::integer
      FROM public.receipt_inbox ri
      WHERE ri.user_id = a.user_id
        AND ri.received_at >= now() - INTERVAL '24 hours'
    ) AS today_count,
    (
      SELECT COALESCE(sum(ri.size_bytes), 0)::bigint
      FROM public.receipt_inbox ri
      WHERE ri.user_id = a.user_id
    ) AS total_bytes
  FROM public.donor_receipt_aliases a
  JOIN public.donor_vaults v ON v.user_id = a.user_id
  WHERE a.alias = lower(btrim(COALESCE(p_alias, '')))
    AND a.enabled = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_receipt_alias(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_receipt_alias(TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- Atomic server-only inbox quota check and row creation
-- Locks the donor's alias and vault rows so concurrent deliveries cannot exceed
-- daily_limit or p_max_account_bytes, or insert against a disabled/rotated
-- alias or stale vault key_version.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.create_receipt_inbox_item(
  p_alias             TEXT,
  p_id                UUID,
  p_key_version       INTEGER,
  p_storage_path      TEXT,
  p_size_bytes        INTEGER,
  p_max_account_bytes BIGINT DEFAULT 104857600
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id     UUID;
  v_enabled     BOOLEAN;
  v_daily_limit INTEGER;
  v_key_version INTEGER;
  v_today_count INTEGER;
  v_total_bytes BIGINT;
BEGIN
  SELECT a.user_id, a.enabled, a.daily_limit, v.key_version
  INTO v_user_id, v_enabled, v_daily_limit, v_key_version
  FROM public.donor_receipt_aliases a
  JOIN public.donor_vaults v ON v.user_id = a.user_id
  WHERE a.alias = lower(btrim(COALESCE(p_alias, '')))
  FOR NO KEY UPDATE OF a, v;

  IF NOT FOUND OR NOT v_enabled OR v_key_version <> p_key_version THEN
    RETURN 'unavailable';
  END IF;

  IF p_storage_path <> v_user_id::text || '/' || p_id::text || '.bin' THEN
    RAISE EXCEPTION 'Invalid inbox storage path' USING ERRCODE = '22023';
  END IF;

  SELECT
    count(*) FILTER (WHERE ri.received_at >= now() - INTERVAL '24 hours')::integer,
    COALESCE(sum(ri.size_bytes), 0)::bigint
  INTO v_today_count, v_total_bytes
  FROM public.receipt_inbox ri
  WHERE ri.user_id = v_user_id;

  IF v_today_count >= v_daily_limit
     OR v_total_bytes + p_size_bytes > p_max_account_bytes THEN
    RETURN 'quota';
  END IF;

  INSERT INTO public.receipt_inbox (id, user_id, storage_path, size_bytes)
  VALUES (p_id, v_user_id, p_storage_path, p_size_bytes);

  RETURN 'inserted';
END;
$$;

REVOKE ALL ON FUNCTION public.create_receipt_inbox_item(TEXT, UUID, INTEGER, TEXT, INTEGER, BIGINT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_receipt_inbox_item(TEXT, UUID, INTEGER, TEXT, INTEGER, BIGINT)
  TO service_role;

-- -----------------------------------------------------------------------------
-- Keep vault reset and full deletion consistent with the temporary inbox
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reset_private_giving_vault(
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
    RAISE EXCEPTION 'Vault key changed' USING ERRCODE = '40001';
  END IF;

  DELETE FROM public.external_giving_records r WHERE r.user_id = v_user_id;
  DELETE FROM public.receipt_inbox ri WHERE ri.user_id = v_user_id;
  RETURN v_key_version;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_private_giving_data()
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
  DELETE FROM public.receipt_inbox ri WHERE ri.user_id = v_user_id;
  DELETE FROM public.donor_receipt_aliases a WHERE a.user_id = v_user_id;
  DELETE FROM public.external_giving_records r WHERE r.user_id = v_user_id;
  DELETE FROM public.donor_vaults v WHERE v.user_id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reset_private_giving_vault(TEXT, JSONB, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_private_giving_vault(TEXT, JSONB, INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.delete_private_giving_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_private_giving_data() TO authenticated;

-- -----------------------------------------------------------------------------
-- Update "Download my data" export metadata (never includes email content)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.export_private_giving(p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM public.donor_vaults v WHERE v.user_id = p_user_id)
      AND NOT EXISTS (
      SELECT 1 FROM public.donor_receipt_aliases a WHERE a.user_id = p_user_id)
    THEN '{}'::jsonb
    ELSE jsonb_build_object('private_giving_records', jsonb_build_object(
      'note', 'Your private giving records and any unopened inbox emails are encrypted in your browser or to your public key, so Give Protocol cannot read them or include their contents here. To get your records, sign in and use Download backup on the Private giving records page.',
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
      'receipt_alias', (
        SELECT jsonb_build_object(
          'alias', a.alias,
          'enabled', a.enabled,
          'daily_limit', a.daily_limit,
          'created_at', a.created_at,
          'updated_at', a.updated_at)
        FROM public.donor_receipt_aliases a WHERE a.user_id = p_user_id),
      'receipt_inbox', (
        SELECT jsonb_agg(jsonb_build_object(
                 'id', ri.id,
                 'size_bytes', ri.size_bytes,
                 'received_at', ri.received_at,
                 'expires_at', ri.expires_at)
               ORDER BY ri.received_at DESC)
        FROM public.receipt_inbox ri WHERE ri.user_id = p_user_id),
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
