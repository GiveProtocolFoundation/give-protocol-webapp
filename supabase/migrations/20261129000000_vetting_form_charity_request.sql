-- =============================================================================
-- Migration: Create a pending charity_requests row for vetting-form signups
--
-- The "skip search" CharityVettingForm signs up charities that are NOT in the
-- IRS registry, so no charity_profiles row can be get-or-created for them and
-- their account is left unlinked. Without any pending record, the charity
-- portal renders "Logo & banner upload is not available yet" (unlinked) rather
-- than the honest "under review" state.
--
-- This extends the existing auth.users signup trigger so that a vetting-form
-- signup (metadata: type=charity + taxId, but no ein) also inserts a
-- charity_requests row keyed by taxId. The portal's OrganizationProfileTab
-- already treats a charity_requests row as "claim under review".
-- =============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tax_id TEXT;
BEGIN
  INSERT INTO public.profiles (user_id, type)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'type', 'donor')
  )
  ON CONFLICT DO NOTHING;

  -- Vetting-form charity signup: has a taxId (local/registration ID) but no
  -- IRS `ein`. The IRS-claim form stores `ein`, so the `ein IS NULL` guard
  -- keeps this from double-creating requests for registry charities.
  IF COALESCE(NEW.raw_user_meta_data->>'type', '') = 'charity'
     AND NEW.raw_user_meta_data->>'taxId' IS NOT NULL
     AND btrim(NEW.raw_user_meta_data->>'taxId') <> ''
     AND NEW.raw_user_meta_data->>'ein' IS NULL THEN

    v_tax_id := regexp_replace(
      btrim(NEW.raw_user_meta_data->>'taxId'),
      '-',
      '',
      'g'
    );

    INSERT INTO public.charity_requests (ein, user_id)
    VALUES (v_tax_id, NEW.id)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- Trigger functions must not be callable as RPCs by clients (GIV-647 pattern).
REVOKE ALL ON FUNCTION public.handle_new_user_profile() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.handle_new_user_profile IS
  'Signup hook: creates the profiles row and, for vetting-form charity '
  'signups (type=charity + taxId, no ein), a pending charity_requests row so '
  'the portal can show "under review" instead of "unlinked". SECURITY DEFINER.';
