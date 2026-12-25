-- =============================================================================
-- PayPal migration, PR 4.2 (B): card gifts in data export and erasure
--
-- Gifts, monthly gifts, consents and checkout records of a donor, including
-- gifts they made as a guest with the same confirmed email address.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Everything we store about a person's card giving, for the data export
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.export_card_giving(p_user_id UUID)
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

-- -----------------------------------------------------------------------------
-- Erases a donor's personal data from card giving
--
-- Amounts, dates and payment references stay for the accounts. Monthly gifts
-- are cancelled first, which also queues the saved payment methods for deletion
-- at PayPal. gdpr-erasure-cron calls this with the user id. For a guest without
-- an account, support calls it with NULL and the email address, after checking
-- that the request comes from its owner.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.erase_card_giving(
  p_user_id UUID,
  p_email   TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_donor UUID;
  v_email TEXT;
BEGIN
  IF p_user_id IS NULL THEN
    v_email := lower(NULLIF(trim(p_email), ''));
  ELSE
    -- fiat_donations.donor_id holds profiles.id, not the user id. Guest gifts
    -- count only when the address is confirmed; otherwise anyone could erase the
    -- gifts of an address they do not own.
    SELECT p.id INTO v_donor FROM public.profiles p WHERE p.user_id = p_user_id;
    SELECT lower(u.email) INTO v_email
    FROM auth.users u
    WHERE u.id = p_user_id AND u.email_confirmed_at IS NOT NULL;
  END IF;

  PERFORM public.cancel_monthly_gift(fs.id, 'donor_erased')
  FROM public.fiat_subscriptions fs
  WHERE fs.donor_id = v_donor
     OR (fs.donor_id IS NULL AND lower(fs.donor_email) = v_email);

  UPDATE public.fiat_subscriptions fs
  SET donor_id = NULL, donor_email = '[deleted]', donor_name = '[deleted]',
      donor_address = NULL, vault_customer_id = NULL,
      card_type = NULL, card_last_four = NULL, updated_at = now()
  WHERE fs.donor_id = v_donor
     OR (fs.donor_id IS NULL AND lower(fs.donor_email) = v_email);

  UPDATE public.fiat_donations fd
  SET donor_id = NULL, donor_email = '[deleted]', donor_name = '[deleted]',
      donor_address = NULL
  WHERE fd.donor_id = v_donor
     OR (fd.donor_id IS NULL AND lower(fd.donor_email) = v_email);

  -- Also removes the link that would stop the account from being deleted.
  UPDATE public.donation_consents dc
  SET user_id = NULL, donor_email = '[deleted]'
  WHERE dc.user_id = p_user_id
     OR (dc.user_id IS NULL AND lower(dc.donor_email) = v_email);

  -- A payment under way still needs its donor; the daily purge clears it.
  UPDATE public.checkout_sessions cs
  SET donor_id = NULL, donor_email = NULL, donor_name = NULL, donor_address = NULL
  WHERE (cs.donor_id = v_donor
         OR (cs.donor_id IS NULL AND lower(cs.donor_email) = v_email))
    AND (cs.state NOT IN ('capturing', 'captured', 'pending')
         OR cs.created_at < now() - INTERVAL '30 days');

  DELETE FROM public.checkout_handoffs ch WHERE ch.donor_id = v_donor;
END;
$$;

REVOKE ALL ON FUNCTION public.export_card_giving(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.export_card_giving(UUID) TO service_role;
REVOKE ALL ON FUNCTION public.erase_card_giving(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_card_giving(UUID, TEXT) TO service_role;
