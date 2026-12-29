-- Phone number of the second contact, so security notices can also go out by
-- text. Notices by email and phone replace the postal letter. [MVP-CHR-07]
--
-- Like the other contact columns it is not granted to anon or authenticated:
-- the charity reads it through get_my_charity_contacts().

-- Representative numbers already on file were given for verification only, so
-- they are not texted: authorized_signer_text_consent_at is set only when the
-- number came through the contact form, which asks for consent to texts. Every
-- second_contact_phone comes from that form.

ALTER TABLE public.charity_profiles
  ADD COLUMN second_contact_phone TEXT,
  ADD COLUMN authorized_signer_text_consent_at TIMESTAMPTZ;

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
        authorized_signer_text_consent_at =
          CASE WHEN v_change.new_phone IS NOT NULL THEN v_change.created_at END
    WHERE cp.id = v_profile.id;
  ELSE
    UPDATE public.charity_profiles cp
    SET second_contact_name        = v_change.new_name,
        second_contact_email       = v_change.new_email,
        second_contact_phone       = v_change.new_phone,
        second_contact_verified_at = v_change.hold_started_at
    WHERE cp.id = v_profile.id;
  END IF;

  UPDATE public.charity_contact_changes cc
  SET status = 'applied', resolved_at = now() WHERE cc.id = p_change_id;
  RETURN 'applied';
END;
$$;
