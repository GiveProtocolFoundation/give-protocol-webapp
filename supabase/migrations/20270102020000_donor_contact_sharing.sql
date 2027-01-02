-- =============================================================================
-- Donors choose whether the charity learns their name and email address
--
-- The choice is kept on the checkout session, which stays linked to the gift.
-- A charity account no longer reads fiat_donations itself. It calls
-- charity_card_gifts(), which leaves out who gave unless the donor agreed.
-- That function also finds gifts that carry the id of the charity's public page
-- (charity_profiles), which the old policy never matched.
-- =============================================================================

ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS contact_shared_at TIMESTAMPTZ;

COMMENT ON COLUMN public.checkout_sessions.contact_shared_at IS
  'When the donor agreed to share name and email with the charity. NULL: not shared. Set to NULL when the donor withdraws.';

DROP POLICY IF EXISTS "Users can read relevant fiat donations" ON public.fiat_donations;
CREATE POLICY "Users can read relevant fiat donations" ON public.fiat_donations
  FOR SELECT TO authenticated
  USING (
    donor_id IN (
      SELECT p.id FROM public.profiles p
      WHERE p.user_id = (SELECT auth.uid()) AND p.type = 'donor')
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = (SELECT auth.uid()) AND p.type = 'admin')
  );

CREATE OR REPLACE FUNCTION public.charity_card_gifts()
RETURNS TABLE (
  id                  UUID,
  amount_cents        NUMERIC,
  currency            TEXT,
  settled_gross_minor BIGINT,
  settlement_currency TEXT,
  created_at          TIMESTAMPTZ,
  payment_method      TEXT,
  status              TEXT,
  disbursement_status TEXT,
  donor_name          TEXT,
  donor_email         TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT fd.id, fd.amount_cents, fd.currency, fd.settled_gross_minor,
         fd.settlement_currency, fd.created_at, fd.payment_method, fd.status,
         fd.disbursement_status,
         CASE WHEN cs.contact_shared_at IS NOT NULL
              THEN NULLIF(fd.donor_name, '[deleted]') END,
         CASE WHEN cs.contact_shared_at IS NOT NULL
              THEN NULLIF(fd.donor_email, '[deleted]') END
  FROM public.fiat_donations fd
  LEFT JOIN public.checkout_sessions cs ON cs.id = fd.checkout_session_id
  -- As in fiat_charity_account_id: the account itself, or its verified page.
  WHERE fd.charity_id IN (
    SELECT p.id FROM public.profiles p
    WHERE p.user_id = (SELECT auth.uid()) AND p.type = 'charity'
    UNION ALL
    SELECT cp.id
    FROM public.charity_profiles cp
    JOIN public.profiles p ON p.user_id = cp.claimed_by AND p.type = 'charity'
    WHERE cp.claimed_by = (SELECT auth.uid()) AND cp.status = 'verified'
  )
  ORDER BY fd.created_at DESC;
$$;

COMMENT ON FUNCTION public.charity_card_gifts() IS
  'Card gifts recommended for the signed-in charity. Name and email only where the donor agreed to share them.';

REVOKE ALL ON FUNCTION public.charity_card_gifts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.charity_card_gifts() TO authenticated, service_role;

-- As in 20261225060100, plus the donor's choice.
CREATE OR REPLACE FUNCTION public.export_card_giving(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_donor UUID;
  v_email TEXT;
BEGIN
  SELECT p.id INTO v_donor FROM public.profiles p WHERE p.user_id = p_user_id;
  SELECT lower(u.email) INTO v_email
  FROM auth.users u
  WHERE u.id = p_user_id AND u.email_confirmed_at IS NOT NULL;

  RETURN jsonb_build_object(
    'fiat_donations', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'donor_name', fd.donor_name,
        'donor_email', fd.donor_email,
        'donor_address', fd.donor_address,
        'charity_id', fd.charity_id,
        'cause_name', fd.cause_name,
        'fund_name', fd.fund_name,
        'amount_cents', fd.amount_cents,
        'refunded_cents', fd.refunded_minor,
        'currency', fd.currency,
        'fee_covered', fd.fee_covered,
        'payment_method', fd.payment_method,
        'card_type', fd.card_type,
        'card_last_four', fd.card_last_four,
        'transaction_id', fd.transaction_id,
        'monthly_gift_id', fd.subscription_id,
        'contact_shared_with_charity_at', (
          SELECT cs.contact_shared_at FROM public.checkout_sessions cs
          WHERE cs.id = fd.checkout_session_id),
        'status', fd.status,
        'created_at', fd.created_at
      ) ORDER BY fd.created_at), '[]'::jsonb)
      FROM public.fiat_donations fd
      WHERE fd.donor_id = v_donor
         OR (fd.donor_id IS NULL AND lower(fd.donor_email) = v_email)
    ),
    'monthly_gifts', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', fs.id,
        'donor_name', fs.donor_name,
        'donor_email', fs.donor_email,
        'donor_address', fs.donor_address,
        'giving_type', fs.giving_type,
        'charity_id', fs.charity_id,
        'cause_id', fs.cause_id,
        'fund_id', fs.fund_id,
        'amount_cents', fs.total_minor,
        'fee_cover_cents', fs.fee_cover_minor,
        'currency', fs.currency,
        'payment_method', fs.payment_method,
        'card_type', fs.card_type,
        'card_last_four', fs.card_last_four,
        'saved_payment_method_id', fs.vault_id,
        'terms_version', fs.terms_version,
        'terms_locale', fs.terms_locale,
        'terms_agreed_at', fs.terms_agreed_at,
        'status', fs.status,
        'status_reason', fs.status_reason,
        'next_charge_at', CASE WHEN fs.status = 'active' THEN fs.next_charge_at END,
        'created_at', fs.created_at,
        'cancelled_at', fs.cancelled_at
      ) ORDER BY fs.created_at), '[]'::jsonb)
      FROM public.fiat_subscriptions fs
      WHERE fs.donor_id = v_donor
         OR (fs.donor_id IS NULL AND lower(fs.donor_email) = v_email)
    ),
    'fiat_donation_consents', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'charity_id', dc.charity_id,
        'donation_ref', dc.donation_ref,
        'consent_text_version', dc.consent_text_version,
        'locale', dc.locale,
        'consented_at', dc.consented_at
      ) ORDER BY dc.consented_at), '[]'::jsonb)
      FROM public.donation_consents dc
      WHERE dc.donation_type = 'fiat'
        AND (dc.user_id = p_user_id
             OR (dc.user_id IS NULL AND lower(dc.donor_email) = v_email))
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.export_card_giving(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.export_card_giving(UUID) TO service_role;
