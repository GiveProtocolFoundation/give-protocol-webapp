-- Guest card donations (no account) must still carry an Art. 9(2)(a) consent
-- record. Allow donation_consents.user_id to be NULL for guests and identify
-- them by the email on the donation instead.
ALTER TABLE public.donation_consents
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.donation_consents
  ADD COLUMN IF NOT EXISTS donor_email text;

ALTER TABLE public.donation_consents
  DROP CONSTRAINT IF EXISTS donation_consents_donor_identified;

ALTER TABLE public.donation_consents
  ADD CONSTRAINT donation_consents_donor_identified
  CHECK (user_id IS NOT NULL OR donor_email IS NOT NULL);
