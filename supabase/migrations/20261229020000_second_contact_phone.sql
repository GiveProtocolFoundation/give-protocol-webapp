-- Phone number of the second contact, so security notices can also go out by
-- text. Notices by email and phone replace the postal letter. [MVP-CHR-07]
--
-- Like the other contact columns it is not granted to anon or authenticated:
-- the charity reads it through get_my_charity_contacts().

-- Representative numbers already on file were given for verification only, so
-- they are not texted: authorized_signer_text_consent_at is set only when the
-- number came through the contact form, which asks for consent to texts. The
-- request records that consent, so a request made before the form asked for it
-- is applied without one, and its number is not kept for the second contact.

ALTER TABLE public.charity_profiles
  ADD COLUMN second_contact_phone TEXT,
  ADD COLUMN authorized_signer_text_consent_at TIMESTAMPTZ;

ALTER TABLE public.charity_contact_changes
  ADD COLUMN text_consent_at TIMESTAMPTZ;

COMMENT ON COLUMN public.charity_contact_changes.text_consent_at IS
  'When new_phone was given with consent to security texts. NULL = no consent.';
COMMENT ON COLUMN public.charity_profiles.second_contact_phone IS
  'Phone of the second contact, for security notices by text. PII: no anon/authenticated SELECT.';
COMMENT ON COLUMN public.charity_profiles.authorized_signer_text_consent_at IS
  'When the representative''s phone was given with consent to security texts. NULL = do not text it.';

-- As in 20261228220000, plus the second contact's phone.
CREATE OR REPLACE FUNCTION public.get_my_charity_contacts()
RETURNS TABLE (
  contact       TEXT,
  name          TEXT,
  email         TEXT,
  phone         TEXT,
  change_status TEXT,
  new_name      TEXT,
  new_email     TEXT,
  effective_at  TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.contact, c.name, c.email, c.phone,
         cc.status, cc.new_name, cc.new_email, cc.effective_at
  FROM public.charity_profiles cp
  CROSS JOIN LATERAL (VALUES
    (1, 'authorized_representative', cp.authorized_signer_name::TEXT,
     cp.authorized_signer_email::TEXT, cp.authorized_signer_phone::TEXT),
    (2, 'second_contact', cp.second_contact_name::TEXT,
     cp.second_contact_email::TEXT, cp.second_contact_phone)
  ) AS c(sort, contact, name, email, phone)
  LEFT JOIN public.charity_contact_changes cc
    ON cc.charity_profile_id = cp.id
   AND cc.contact = c.contact
   AND (cc.status = 'hold'
        OR (cc.status = 'pending_email_confirmation' AND cc.confirm_expires_at > now()))
  WHERE cp.claimed_by = (SELECT auth.uid())
  ORDER BY c.sort;
$$;

-- As in 20261228220000, plus the second contact's phone and the consent.
CREATE OR REPLACE FUNCTION public.apply_charity_contact_change(p_change_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_change  public.charity_contact_changes%ROWTYPE;
  v_profile public.charity_profiles%ROWTYPE;
  v_other   TEXT;
BEGIN
  SELECT * INTO v_change
  FROM public.charity_contact_changes cc WHERE cc.id = p_change_id FOR UPDATE;
  IF NOT FOUND OR v_change.status <> 'hold' OR v_change.effective_at > now() THEN
    RETURN 'not_due';
  END IF;

  SELECT * INTO v_profile
  FROM public.charity_profiles cp WHERE cp.id = v_change.charity_profile_id FOR UPDATE;

  v_other := CASE v_change.contact
    WHEN 'authorized_representative' THEN v_profile.second_contact_email
    ELSE v_profile.authorized_signer_email
  END;
  IF v_change.requested_by IS NULL
     OR v_profile.claimed_by IS DISTINCT FROM v_change.requested_by
     OR lower(btrim(v_other)) = lower(btrim(v_change.new_email)) THEN
    UPDATE public.charity_contact_changes cc
    SET status = 'expired', resolved_at = now() WHERE cc.id = p_change_id;
    RETURN 'expired';
  END IF;

  IF v_change.contact = 'authorized_representative' THEN
    UPDATE public.charity_profiles cp
    SET authorized_signer_name  = v_change.new_name,
        authorized_signer_email = v_change.new_email,
        authorized_signer_phone = v_change.new_phone,
        authorized_signer_text_consent_at = v_change.text_consent_at
    WHERE cp.id = v_profile.id;
  ELSE
    UPDATE public.charity_profiles cp
    SET second_contact_name        = v_change.new_name,
        second_contact_email       = v_change.new_email,
        second_contact_phone       =
          CASE WHEN v_change.text_consent_at IS NOT NULL THEN v_change.new_phone END,
        second_contact_verified_at = v_change.hold_started_at
    WHERE cp.id = v_profile.id;
  END IF;

  UPDATE public.charity_contact_changes cc
  SET status = 'applied', resolved_at = now() WHERE cc.id = p_change_id;
  RETURN 'applied';
END;
$$;

-- As in 20261227040000, plus the representative's consent to texts. The second
-- contact is another person, so their details stay out of this account's file.
CREATE OR REPLACE FUNCTION public.export_account(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile UUID;
  v_email   TEXT;
  v_account JSONB;
BEGIN
  SELECT p.id INTO v_profile FROM public.profiles p WHERE p.user_id = p_user_id;

  -- Records made without the account count only for a confirmed address;
  -- otherwise anyone could read the records of an address they do not own.
  SELECT CASE WHEN u.email_confirmed_at IS NOT NULL THEN lower(u.email) END,
         jsonb_build_object(
           'email', u.email,
           'phone', u.phone,
           'created_at', u.created_at,
           'last_sign_in_at', u.last_sign_in_at,
           'details', u.raw_user_meta_data)
  INTO v_email, v_account
  FROM auth.users u WHERE u.id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found';
  END IF;

  RETURN jsonb_build_object(
    'export_generated_at', now(),
    'account', v_account,
    'profile', (
      SELECT to_jsonb(p) FROM public.profiles p WHERE p.id = v_profile),
    'donor_profile', (
      SELECT to_jsonb(dp) FROM public.donor_profiles dp WHERE dp.profile_id = v_profile),
    'volunteer_profile', (
      SELECT to_jsonb(vp) FROM public.volunteer_profiles vp WHERE vp.user_id = p_user_id),
    'preferences', (
      SELECT jsonb_agg(to_jsonb(up)) FROM public.user_preferences up WHERE up.user_id = p_user_id),
    'sign_in_identities', (
      SELECT jsonb_agg(to_jsonb(ui)) FROM public.user_identities ui WHERE ui.user_id = p_user_id),
    'passkeys', (
      SELECT jsonb_agg(to_jsonb(pk) - 'credential_id' - 'public_key' - 'counter')
      FROM public.user_passkeys pk WHERE pk.user_id = p_user_id),
    'wallet_aliases', (
      SELECT jsonb_agg(to_jsonb(wa)) FROM public.wallet_aliases wa WHERE wa.user_id = p_user_id),
    'skills', (
      SELECT jsonb_agg(jsonb_build_object('skill', s.name, 'level', us.proficiency_level))
      FROM public.user_skills us
      LEFT JOIN public.skills s ON s.id = us.skill_id
      WHERE us.user_id = v_profile),
    'endorsements_received', (
      SELECT jsonb_agg(jsonb_build_object('skill', s.name, 'created_at', se.created_at))
      FROM public.skill_endorsements se
      LEFT JOIN public.skills s ON s.id = se.skill_id
      WHERE se.recipient_id = v_profile),
    'volunteer_applications', (
      SELECT jsonb_agg(to_jsonb(va)) FROM public.volunteer_applications va
      WHERE va.applicant_id IN (p_user_id, v_profile)
         OR (va.applicant_id IS NULL AND lower(va.email) = v_email)),
    'volunteer_hours', (
      SELECT jsonb_agg(to_jsonb(vh) - 'approved_by') FROM public.volunteer_hours vh
      WHERE vh.volunteer_id = v_profile),
    'self_reported_hours', (
      SELECT jsonb_agg(to_jsonb(srh) - 'validated_by') FROM public.self_reported_hours srh
      WHERE srh.volunteer_id = p_user_id),
    'volunteer_verifications', (
      SELECT jsonb_agg(to_jsonb(vv)) FROM public.volunteer_verifications vv
      WHERE vv.applicant_id = v_profile),
    'crypto_donations', (
      SELECT jsonb_agg(to_jsonb(d)) FROM public.donations d WHERE d.donor_id = v_profile),
    'crypto_donation_consents', (
      SELECT jsonb_agg(to_jsonb(dc)) FROM public.donation_consents dc
      WHERE dc.user_id = p_user_id AND dc.donation_type = 'crypto'),
    'charity_requests', (
      SELECT jsonb_agg(to_jsonb(cr)) FROM public.charity_requests cr
      WHERE cr.user_id = p_user_id OR lower(cr.contact_email) = v_email),
    'removal_requests', (
      SELECT jsonb_agg(to_jsonb(rr)) FROM public.removal_requests rr WHERE rr.user_id = p_user_id),
    'waitlist', (
      SELECT jsonb_agg(to_jsonb(w)) FROM public.waitlist w WHERE lower(w.email) = v_email),
    'deletion_requests', (
      SELECT jsonb_agg(to_jsonb(er) - 'error_message') FROM public.erasure_requests er
      WHERE er.user_id = p_user_id),
    'charity_representative', (
      SELECT jsonb_agg(jsonb_build_object(
        'charity_ein', cp.ein,
        'charity_name', cp.name,
        'status', cp.status,
        'authorized_signer_name', cp.authorized_signer_name,
        'authorized_signer_title', cp.authorized_signer_title,
        'authorized_signer_email', cp.authorized_signer_email,
        'authorized_signer_phone', cp.authorized_signer_phone,
        'authorized_signer_text_consent_at', cp.authorized_signer_text_consent_at))
      FROM public.charity_profiles cp WHERE cp.claimed_by = p_user_id),
    'charity_wallets', (
      SELECT jsonb_agg(to_jsonb(cw) - 'risk_acknowledgment_user_id')
      FROM public.charity_wallets cw
      JOIN public.charity_profiles cp ON cp.id = cw.charity_profile_id
      WHERE cp.claimed_by = p_user_id),
    'charity_agreements', (
      SELECT jsonb_agg(to_jsonb(ca)) FROM public.cfia_acceptances ca WHERE ca.user_id = p_user_id)
  ) || public.export_card_giving(p_user_id)
    || public.export_private_giving(p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.export_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.export_account(UUID) TO service_role;
