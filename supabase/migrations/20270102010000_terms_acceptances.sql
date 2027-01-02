-- =============================================================================
-- Which version of the Terms each person accepted
--
-- Card gifts keep it on the checkout session, which stays linked to the gift
-- after the donor's name and email are cleared. Accounts keep it in
-- terms_acceptances, one row for each version.
-- =============================================================================

-- The browser sends the version it showed. Only a version listed here can be
-- recorded. Older ones stay valid: a person who signed up by email agreed to the
-- version of that day, and it is recorded at the first sign-in.
CREATE TABLE IF NOT EXISTS public.terms_versions (
  version TEXT PRIMARY KEY
    CONSTRAINT terms_versions_version_check CHECK (length(version) BETWEEN 1 AND 40)
);

COMMENT ON TABLE public.terms_versions IS
  'Published versions of the Terms. Every TERMS_VERSION of the site needs a row, added by a migration.';

ALTER TABLE public.terms_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.terms_versions FROM anon, authenticated;
GRANT ALL ON public.terms_versions TO service_role;

INSERT INTO public.terms_versions (version) VALUES ('2026-12-31')
ON CONFLICT (version) DO NOTHING;

ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS terms_version     TEXT
    REFERENCES public.terms_versions(version),
  ADD COLUMN IF NOT EXISTS terms_locale      TEXT,
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;

COMMENT ON COLUMN public.checkout_sessions.terms_version IS
  'Version of the Terms the donor accepted before paying. NULL for sessions from before 2027-01.';

CREATE TABLE IF NOT EXISTS public.terms_acceptances (
  user_id       UUID        NOT NULL DEFAULT auth.uid()
    REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version TEXT        NOT NULL
    REFERENCES public.terms_versions(version),
  locale        TEXT        NOT NULL
    CONSTRAINT terms_acceptances_locale_check CHECK (length(locale) BETWEEN 1 AND 20),
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, terms_version)
);

COMMENT ON TABLE public.terms_acceptances IS
  'Terms accepted at sign-up, recorded at the first sign-in. Rows are never changed.';

ALTER TABLE public.terms_acceptances ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can record own terms acceptance" ON public.terms_acceptances
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can read own terms acceptances" ON public.terms_acceptances
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- recorded_at is left out, so the time is always the server's.
REVOKE ALL ON public.terms_acceptances FROM anon, authenticated;
GRANT SELECT ON public.terms_acceptances TO authenticated;
GRANT INSERT (user_id, terms_version, locale) ON public.terms_acceptances TO authenticated;
GRANT ALL ON public.terms_acceptances TO service_role;

-- As in 20261229020000, plus the accepted Terms.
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
    'terms_acceptances', (
      SELECT jsonb_agg(to_jsonb(ta) - 'user_id')
      FROM public.terms_acceptances ta WHERE ta.user_id = p_user_id),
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
