-- =============================================================================
-- Capture production schema that no migration in this repository describes
--
-- Context: production (lhbyfidtlhojnrewpstp) was populated partly by
-- give-protocol-backend's migrations, which were never recorded here, and
-- partly by dashboard edits and dynamic SQL. The table-level drift check
-- (GIV-971/972) passes, but functions, triggers and RLS policies drifted in
-- both directions. Correction to 20260908010000_giv972: its header says
-- functions, triggers and policies on the backfilled tables "are already
-- managed by earlier migrations in this repository"; for the objects below
-- that was not true.
--
-- Method: definitions in sections 1, 3 and 4 are copied verbatim from the
-- production catalog (pg_get_functiondef, pg_get_triggerdef, pg_policies) on
-- 2026-12-08, after the GP-79 follow-up (20261209021631). Nothing is
-- rewritten or "fixed" in passing; behavioural changes are limited to
-- section 2, which restores objects this repository already intended.
--
-- On production every statement in sections 1, 3, 4 and 5 is a no-op in
-- effect (same definition replaced, or a DROP IF EXISTS of something absent).
-- On a fresh database, replaying all migrations now yields the production
-- set of functions, triggers and policies, which scripts/ci/extract-objects.mjs
-- checks daily.
--
--   1. 11 functions present in prod, absent from the repo (backend era)
--   2.  3 functions + 4 triggers present in the repo, absent from prod: restored
--   3. 16 triggers present in prod, absent from the repo
--   4. 52 policies present in prod, absent from the repo (incl. the
--      ppa22_* policies GP-79 created through EXECUTE format())
--   5. 44 policies present in the repo, absent from prod: dropped
--
-- Follow-ups deliberately NOT done here (recorded in the PR):
--   * the custodial withdrawal/balance objects (withdrawal_requests triggers,
--     update_charity_balances, validate_withdrawal_amount, increment_balance,
--     check_charity_profile) look superseded by direct-to-wallet giving;
--     withdrawal_requests and donations hold 0 rows. Keep or drop is a
--     product decision.
--   * several captured policies test profiles.type = 'admin' directly rather
--     than is_admin_user(), so they ignore user_status. Harmless while every
--     admin is active; worth aligning with GP-79.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Functions present in production, absent from the repository
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.check_charity_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = NEW.charity_id AND type = 'charity'
  ) THEN
    RAISE EXCEPTION 'Only charity profiles can request withdrawals';
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Error in check_charity_profile: %', SQLERRM;
END;
$function$;
REVOKE ALL ON FUNCTION public.check_charity_profile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_charity_profile() TO service_role;

CREATE OR REPLACE FUNCTION public.get_charity_donations(donor_id uuid)
 RETURNS TABLE(id uuid, amount numeric, created_at timestamp with time zone, charity_name text, charity_description text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT 
    d.id,
    d.amount,
    d.created_at,
    cd.name,
    cd.description
  FROM donations d
  JOIN charity_details cd ON cd.profile_id = d.charity_id
  WHERE d.donor_id = donor_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_charity_donations(donor_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_charity_donations(donor_id uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_total_volunteer_hours(user_id uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  total_hours numeric;
BEGIN
  SELECT COALESCE(SUM(hours), 0)
  INTO total_hours
  FROM public.volunteer_hours
  WHERE volunteer_id = user_id
  AND status = 'approved';

  RETURN total_hours;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Error in get_total_volunteer_hours: %', SQLERRM;
  RETURN 0;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_total_volunteer_hours(user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_total_volunteer_hours(user_id uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_user_endorsements_count(user_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  endorsement_count integer;
BEGIN
  SELECT COUNT(*)
  INTO endorsement_count
  FROM public.skill_endorsements
  WHERE recipient_id = user_id;

  RETURN COALESCE(endorsement_count, 0);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Error in get_user_endorsements_count: %', SQLERRM;
  RETURN 0;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_user_endorsements_count(user_id uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_endorsements_count(user_id uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_wallet_alias(address text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  alias_name text;
BEGIN
  SELECT alias INTO alias_name
  FROM wallet_aliases
  WHERE wallet_address = address
  LIMIT 1;

  RETURN alias_name;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_wallet_alias(address text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_wallet_alias(address text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.increment_balance(row_id uuid, amount numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  current_balance numeric;
  new_balance numeric;
BEGIN
  -- Get current balance
  SELECT available_balance INTO current_balance
  FROM charity_details
  WHERE profile_id = row_id;
  
  -- Calculate new balance
  new_balance := current_balance + amount;
  
  -- Ensure balance doesn't go negative
  IF new_balance < 0 THEN
    RAISE EXCEPTION 'Balance cannot be negative';
  END IF;
  
  -- Update the balance
  UPDATE charity_details
  SET available_balance = new_balance
  WHERE profile_id = row_id;
  
  -- Return new balance
  RETURN new_balance;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Error incrementing balance: %', SQLERRM;
END;
$function$;
REVOKE ALL ON FUNCTION public.increment_balance(row_id uuid, amount numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_balance(row_id uuid, amount numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.log_admin_action()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO audit_logs (
    user_id,
    action,
    table_name,
    record_id,
    old_data,
    new_data,
    ip_address,
    user_agent
  ) VALUES (
    auth.uid(),
    TG_OP,
    TG_TABLE_NAME,
    CASE
      WHEN TG_OP = 'DELETE' THEN OLD.id
      ELSE NEW.id
    END,
    CASE
      WHEN TG_OP = 'INSERT' THEN NULL
      ELSE row_to_json(OLD)
    END,
    CASE
      WHEN TG_OP = 'DELETE' THEN NULL
      ELSE row_to_json(NEW)
    END,
    NULL, -- IP address would be set by the application
    NULL  -- User agent would be set by the application
  );
  
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Error logging admin action: %', SQLERRM;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.log_admin_action() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_admin_action() TO service_role;

CREATE OR REPLACE FUNCTION public.update_charity_balances()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Check if charity_details record exists
    IF NOT EXISTS (
      SELECT 1 FROM public.charity_details WHERE profile_id = NEW.charity_id
    ) THEN
      -- Create charity_details record if it doesn't exist
      INSERT INTO public.charity_details (
        profile_id, 
        name, 
        description, 
        category, 
        total_received, 
        available_balance
      )
      VALUES (
        NEW.charity_id,
        'New Charity', -- Default name
        'Charity description pending', -- Default description
        'Other', -- Default category
        NEW.amount, -- Initial total_received
        NEW.amount  -- Initial available_balance
      );
    ELSE
      -- Update existing charity_details record
      UPDATE public.charity_details
      SET 
        total_received = total_received + NEW.amount,
        available_balance = available_balance + NEW.amount
      WHERE profile_id = NEW.charity_id;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.charity_details
    SET 
      total_received = GREATEST(0, total_received - OLD.amount),
      available_balance = GREATEST(0, available_balance - OLD.amount)
    WHERE profile_id = OLD.charity_id;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Error in update_charity_balances: %', SQLERRM;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.update_charity_balances() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_charity_balances() TO service_role;

CREATE OR REPLACE FUNCTION public.update_user_preferences_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Error in update_user_preferences_updated_at: %', SQLERRM;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.update_user_preferences_updated_at() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_user_preferences_updated_at() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.validate_withdrawal_amount()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  available NUMERIC;
BEGIN
  SELECT available_balance INTO available
  FROM public.charity_details 
  WHERE profile_id = NEW.charity_id;

  IF available IS NULL THEN
    RAISE EXCEPTION 'Charity details not found for charity_id %', NEW.charity_id;
  END IF;

  IF NEW.amount > available THEN
    RAISE EXCEPTION 'Withdrawal amount (%) exceeds available balance (%)', NEW.amount, available;
  END IF;
  
  -- IMPORTANT: We're removing this line to fix the bug
  -- The balance should only be updated after the blockchain transaction is confirmed
  -- UPDATE public.charity_details
  -- SET available_balance = available_balance - NEW.amount
  -- WHERE profile_id = NEW.charity_id;
  
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Error in validate_withdrawal_amount: %', SQLERRM;
END;
$function$;
REVOKE ALL ON FUNCTION public.validate_withdrawal_amount() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_withdrawal_amount() TO service_role;

CREATE OR REPLACE FUNCTION public.verify_volunteer_hash(hash_to_verify text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
BEGIN
  -- Validate input
  IF hash_to_verify IS NULL OR hash_to_verify = '' THEN
    RETURN json_build_object('exists', false, 'error', 'Invalid hash')::jsonb;
  END IF;

  SELECT json_build_object(
    'exists', true,
    'verification', row_to_json(v),
    'applicant', row_to_json(a),
    'opportunity', row_to_json(o),
    'charity', row_to_json(c)
  )::jsonb INTO result
  FROM public.volunteer_verifications v
  LEFT JOIN public.profiles a ON v.applicant_id = a.id
  LEFT JOIN public.volunteer_opportunities o ON v.opportunity_id = o.id
  LEFT JOIN public.profiles c ON v.charity_id = c.id
  WHERE v.acceptance_hash = hash_to_verify OR v.verification_hash = hash_to_verify
  LIMIT 1;

  IF result IS NULL THEN
    RETURN json_build_object('exists', false)::jsonb;
  END IF;

  RETURN result;
EXCEPTION WHEN OTHERS THEN
  RETURN json_build_object(
    'exists', false,
    'error', SQLERRM
  )::jsonb;
END;
$function$;
REVOKE ALL ON FUNCTION public.verify_volunteer_hash(hash_to_verify text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_volunteer_hash(hash_to_verify text) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Objects this repository creates that production lacks: restored
--    Definitions as in 20251209000000, 20260415000000 and 20260425000000,
--    plus a pinned search_path (as 20260712000000 did for other functions)
--    and the trigger-function REVOKE pattern from GP-79.
--    self_reported_hours had 2 rows, neither normalized; the backfill below
--    is the one GIV-118 intended.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_self_reported_hours_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_set_charity_profiles_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_org_name()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.organization_name := LOWER(TRIM(NEW.organization_name));
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.update_self_reported_hours_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_set_charity_profiles_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.normalize_org_name() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS set_self_reported_hours_updated_at ON public.self_reported_hours;
CREATE TRIGGER set_self_reported_hours_updated_at
  BEFORE UPDATE ON public.self_reported_hours
  FOR EACH ROW EXECUTE FUNCTION public.update_self_reported_hours_updated_at();

DROP TRIGGER IF EXISTS set_validation_requests_updated_at ON public.validation_requests;
CREATE TRIGGER set_validation_requests_updated_at
  BEFORE UPDATE ON public.validation_requests
  FOR EACH ROW EXECUTE FUNCTION public.update_self_reported_hours_updated_at();

DROP TRIGGER IF EXISTS trg_charity_profiles_updated_at ON public.charity_profiles;
CREATE TRIGGER trg_charity_profiles_updated_at
  BEFORE UPDATE ON public.charity_profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_set_charity_profiles_updated_at();

DROP TRIGGER IF EXISTS trg_normalize_org_name ON public.self_reported_hours;
CREATE TRIGGER trg_normalize_org_name
  BEFORE INSERT OR UPDATE ON public.self_reported_hours
  FOR EACH ROW EXECUTE FUNCTION public.normalize_org_name();

UPDATE public.self_reported_hours
SET organization_name = LOWER(TRIM(organization_name))
WHERE organization_name IS NOT NULL
  AND organization_name <> LOWER(TRIM(organization_name));

-- -----------------------------------------------------------------------------
-- 3. Triggers present in production, absent from the repository
-- -----------------------------------------------------------------------------

DROP TRIGGER IF EXISTS update_charity_approvals_updated_at ON public.charity_approvals;
CREATE TRIGGER update_charity_approvals_updated_at BEFORE UPDATE ON public.charity_approvals FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS log_charity_details_changes ON public.charity_details;
CREATE TRIGGER log_charity_details_changes AFTER INSERT OR DELETE OR UPDATE ON public.charity_details FOR EACH ROW EXECUTE FUNCTION log_admin_action();
DROP TRIGGER IF EXISTS update_charity_details_updated_at ON public.charity_details;
CREATE TRIGGER update_charity_details_updated_at BEFORE UPDATE ON public.charity_details FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS trg_update_charity_balances ON public.donations;
CREATE TRIGGER trg_update_charity_balances AFTER INSERT OR DELETE ON public.donations FOR EACH ROW EXECUTE FUNCTION update_charity_balances();
DROP TRIGGER IF EXISTS update_donor_profiles_updated_at ON public.donor_profiles;
CREATE TRIGGER update_donor_profiles_updated_at BEFORE UPDATE ON public.donor_profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS trigger_fund_impact_metrics_updated_at ON public.fund_impact_metrics;
CREATE TRIGGER trigger_fund_impact_metrics_updated_at BEFORE UPDATE ON public.fund_impact_metrics FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_profile_update_approvals_updated_at ON public.profile_update_approvals;
CREATE TRIGGER update_profile_update_approvals_updated_at BEFORE UPDATE ON public.profile_update_approvals FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS log_profiles_changes ON public.profiles;
CREATE TRIGGER log_profiles_changes AFTER INSERT OR DELETE OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION log_admin_action();
DROP TRIGGER IF EXISTS update_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER update_user_preferences_updated_at BEFORE UPDATE ON public.user_preferences FOR EACH ROW EXECUTE FUNCTION update_user_preferences_updated_at();
DROP TRIGGER IF EXISTS update_volunteer_applications_updated_at ON public.volunteer_applications;
CREATE TRIGGER update_volunteer_applications_updated_at BEFORE UPDATE ON public.volunteer_applications FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_volunteer_opportunities_updated_at ON public.volunteer_opportunities;
CREATE TRIGGER update_volunteer_opportunities_updated_at BEFORE UPDATE ON public.volunteer_opportunities FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_volunteer_profiles_updated_at ON public.volunteer_profiles;
CREATE TRIGGER update_volunteer_profiles_updated_at BEFORE UPDATE ON public.volunteer_profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_wallet_aliases_updated_at ON public.wallet_aliases;
CREATE TRIGGER update_wallet_aliases_updated_at BEFORE UPDATE ON public.wallet_aliases FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS ensure_charity_profile ON public.withdrawal_requests;
CREATE TRIGGER ensure_charity_profile BEFORE INSERT OR UPDATE ON public.withdrawal_requests FOR EACH ROW EXECUTE FUNCTION check_charity_profile();
DROP TRIGGER IF EXISTS log_withdrawal_requests_changes ON public.withdrawal_requests;
CREATE TRIGGER log_withdrawal_requests_changes AFTER INSERT OR DELETE OR UPDATE ON public.withdrawal_requests FOR EACH ROW EXECUTE FUNCTION log_admin_action();
DROP TRIGGER IF EXISTS trg_validate_withdrawal ON public.withdrawal_requests;
CREATE TRIGGER trg_validate_withdrawal BEFORE INSERT ON public.withdrawal_requests FOR EACH ROW EXECUTE FUNCTION validate_withdrawal_amount();

-- -----------------------------------------------------------------------------
-- 4. RLS policies present in production, absent from the repository
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS service_role_only ON public.admin_alert_notifications;
CREATE POLICY service_role_only ON public.admin_alert_notifications AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS ppa22_verified_charity_insert ON public.causes;
CREATE POLICY ppa22_verified_charity_insert ON public.causes AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS ppa22_verified_charity_update ON public.causes;
CREATE POLICY ppa22_verified_charity_update ON public.causes AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)))
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Admins and charities can view charity approvals" ON public.charity_approvals;
CREATE POLICY "Admins and charities can view charity approvals" ON public.charity_approvals AS PERMISSIVE FOR SELECT TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'admin'::text)))) OR (charity_id IN ( SELECT profiles.id
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text))))));
DROP POLICY IF EXISTS "Anyone can read charity categories" ON public.charity_categories;
CREATE POLICY "Anyone can read charity categories" ON public.charity_categories AS PERMISSIVE FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS "Anyone can read charity details" ON public.charity_details;
CREATE POLICY "Anyone can read charity details" ON public.charity_details AS PERMISSIVE FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS "Allow public read access" ON public.charity_organizations;
CREATE POLICY "Allow public read access" ON public.charity_organizations AS PERMISSIVE FOR SELECT TO anon, authenticated
  USING (true);
DROP POLICY IF EXISTS "Allow service_role full access" ON public.charity_organizations;
CREATE POLICY "Allow service_role full access" ON public.charity_organizations AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS service_role_only ON public.donation_flags;
CREATE POLICY service_role_only ON public.donation_flags AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS "Anyone can read donation impacts" ON public.donation_impacts;
CREATE POLICY "Anyone can read donation impacts" ON public.donation_impacts AS PERMISSIVE FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS "Users can view relevant donations" ON public.donations;
CREATE POLICY "Users can view relevant donations" ON public.donations AS PERMISSIVE FOR SELECT TO authenticated
  USING (((donor_id IN ( SELECT profiles.id
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'donor'::text)))) OR (charity_id IN ( SELECT profiles.id
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text))))));
DROP POLICY IF EXISTS "Service role full fiat donations" ON public.fiat_donations;
CREATE POLICY "Service role full fiat donations" ON public.fiat_donations AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS "Users can insert own fiat donations" ON public.fiat_donations;
CREATE POLICY "Users can insert own fiat donations" ON public.fiat_donations AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((donor_id IN ( SELECT p.id
   FROM profiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.type = 'donor'::text)))));
DROP POLICY IF EXISTS "Users can read relevant fiat donations" ON public.fiat_donations;
CREATE POLICY "Users can read relevant fiat donations" ON public.fiat_donations AS PERMISSIVE FOR SELECT TO authenticated
  USING (((donor_id IN ( SELECT p.id
   FROM profiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.type = 'donor'::text)))) OR (charity_id IN ( SELECT p.id
   FROM profiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.type = 'charity'::text)))) OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.type = 'admin'::text))))));
DROP POLICY IF EXISTS "Admins can manage fund impact metrics" ON public.fund_impact_metrics;
CREATE POLICY "Admins can manage fund impact metrics" ON public.fund_impact_metrics AS PERMISSIVE FOR ALL TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'admin'::text)))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'admin'::text)))));
DROP POLICY IF EXISTS "Anyone can view fund impact metrics" ON public.fund_impact_metrics;
CREATE POLICY "Anyone can view fund impact metrics" ON public.fund_impact_metrics AS PERMISSIVE FOR SELECT TO public
  USING (true);
DROP POLICY IF EXISTS "Anyone can read impact metrics" ON public.impact_metrics;
CREATE POLICY "Anyone can read impact metrics" ON public.impact_metrics AS PERMISSIVE FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS ppa22_verified_charity_insert ON public.impact_metrics;
CREATE POLICY ppa22_verified_charity_insert ON public.impact_metrics AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS service_role_only ON public.platform_config;
CREATE POLICY service_role_only ON public.platform_config AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS service_role_only ON public.platform_config_audit;
CREATE POLICY service_role_only ON public.platform_config_audit AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS "Admins and charities can view profile update approvals" ON public.profile_update_approvals;
CREATE POLICY "Admins and charities can view profile update approvals" ON public.profile_update_approvals AS PERMISSIVE FOR SELECT TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'admin'::text)))) OR (charity_id IN ( SELECT profiles.id
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text))))));
DROP POLICY IF EXISTS profiles_owner_or_admin_read ON public.profiles;
CREATE POLICY profiles_owner_or_admin_read ON public.profiles AS PERMISSIVE FOR SELECT TO authenticated
  USING (((( SELECT auth.uid() AS uid) = user_id) OR (( SELECT ((auth.jwt() -> 'app_metadata'::text) ->> 'type'::text)) = 'admin'::text) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Admins can manage removal requests" ON public.removal_requests;
CREATE POLICY "Admins can manage removal requests" ON public.removal_requests AS PERMISSIVE FOR ALL TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.type = 'admin'::text)))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.type = 'admin'::text)))));
DROP POLICY IF EXISTS "Service role full removal requests" ON public.removal_requests;
CREATE POLICY "Service role full removal requests" ON public.removal_requests AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS "Users can create own removal request" ON public.removal_requests;
CREATE POLICY "Users can create own removal request" ON public.removal_requests AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));
DROP POLICY IF EXISTS "Users can read own removal request" ON public.removal_requests;
CREATE POLICY "Users can read own removal request" ON public.removal_requests AS PERMISSIVE FOR SELECT TO authenticated
  USING ((user_id = ( SELECT auth.uid() AS uid)));
DROP POLICY IF EXISTS ppa22_verified_charity_select ON public.self_reported_hours;
CREATE POLICY ppa22_verified_charity_select ON public.self_reported_hours AS RESTRICTIVE FOR SELECT TO authenticated
  USING (((( SELECT auth.uid() AS uid) = volunteer_id) OR is_verified_charity_profile(organization_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS ppa22_verified_charity_update ON public.self_reported_hours;
CREATE POLICY ppa22_verified_charity_update ON public.self_reported_hours AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (((( SELECT auth.uid() AS uid) = volunteer_id) OR is_verified_charity_profile(organization_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Anyone can read endorsements" ON public.skill_endorsements;
CREATE POLICY "Anyone can read endorsements" ON public.skill_endorsements AS PERMISSIVE FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS "Anyone can read skills" ON public.skills;
CREATE POLICY "Anyone can read skills" ON public.skills AS PERMISSIVE FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS ppa22_verified_charity_select ON public.validation_requests;
CREATE POLICY ppa22_verified_charity_select ON public.validation_requests AS RESTRICTIVE FOR SELECT TO authenticated
  USING (((( SELECT auth.uid() AS uid) = volunteer_id) OR is_verified_charity_profile(organization_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS ppa22_verified_charity_update ON public.validation_requests;
CREATE POLICY ppa22_verified_charity_update ON public.validation_requests AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (((( SELECT auth.uid() AS uid) = volunteer_id) OR is_verified_charity_profile(organization_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Users and charities can view applications" ON public.volunteer_applications;
CREATE POLICY "Users and charities can view applications" ON public.volunteer_applications AS PERMISSIVE FOR SELECT TO authenticated
  USING (((applicant_id IN ( SELECT volunteer_profiles.id
   FROM volunteer_profiles
  WHERE (volunteer_profiles.user_id = ( SELECT auth.uid() AS uid)))) OR (opportunity_id IN ( SELECT volunteer_opportunities.id
   FROM volunteer_opportunities
  WHERE (volunteer_opportunities.charity_id IN ( SELECT profiles.id
           FROM profiles
          WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text))))))));
DROP POLICY IF EXISTS ppa22_verified_charity_select ON public.volunteer_applications;
CREATE POLICY ppa22_verified_charity_select ON public.volunteer_applications AS RESTRICTIVE FOR SELECT TO authenticated
  USING (((( SELECT auth.uid() AS uid) = applicant_id) OR (applicant_id IN ( SELECT vp.id
   FROM volunteer_profiles vp
  WHERE (vp.user_id = ( SELECT auth.uid() AS uid)))) OR is_verified_charity_profile_text(charity_id) OR (opportunity_id IN ( SELECT vo.id
   FROM volunteer_opportunities vo
  WHERE is_verified_charity_profile(vo.charity_id))) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS ppa22_verified_charity_update ON public.volunteer_applications;
CREATE POLICY ppa22_verified_charity_update ON public.volunteer_applications AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (((( SELECT auth.uid() AS uid) = applicant_id) OR (applicant_id IN ( SELECT vp.id
   FROM volunteer_profiles vp
  WHERE (vp.user_id = ( SELECT auth.uid() AS uid)))) OR is_verified_charity_profile_text(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Charities can approve volunteer hours" ON public.volunteer_hours;
CREATE POLICY "Charities can approve volunteer hours" ON public.volunteer_hours AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((charity_id IN ( SELECT profiles.id
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text)))))
  WITH CHECK ((charity_id IN ( SELECT profiles.id
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text)))));
DROP POLICY IF EXISTS ppa22_verified_charity_select ON public.volunteer_hours;
CREATE POLICY ppa22_verified_charity_select ON public.volunteer_hours AS RESTRICTIVE FOR SELECT TO authenticated
  USING (((( SELECT auth.uid() AS uid) = volunteer_id) OR (volunteer_id IN ( SELECT vp.id
   FROM volunteer_profiles vp
  WHERE (vp.user_id = ( SELECT auth.uid() AS uid)))) OR is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS ppa22_verified_charity_update ON public.volunteer_hours;
CREATE POLICY ppa22_verified_charity_update ON public.volunteer_hours AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (((( SELECT auth.uid() AS uid) = volunteer_id) OR (volunteer_id IN ( SELECT vp.id
   FROM volunteer_profiles vp
  WHERE (vp.user_id = ( SELECT auth.uid() AS uid)))) OR is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Anyone can view active opportunities" ON public.volunteer_opportunities;
CREATE POLICY "Anyone can view active opportunities" ON public.volunteer_opportunities AS PERMISSIVE FOR SELECT TO public
  USING (((status = 'active'::text) AND (moderation_status = 'visible'::text)));
DROP POLICY IF EXISTS "Charities can manage own opportunities" ON public.volunteer_opportunities;
CREATE POLICY "Charities can manage own opportunities" ON public.volunteer_opportunities AS PERMISSIVE FOR ALL TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = volunteer_opportunities.charity_id) AND (profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text)))));
DROP POLICY IF EXISTS ppa22_verified_charity_insert ON public.volunteer_opportunities;
CREATE POLICY ppa22_verified_charity_insert ON public.volunteer_opportunities AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS ppa22_verified_charity_update ON public.volunteer_opportunities;
CREATE POLICY ppa22_verified_charity_update ON public.volunteer_opportunities AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)))
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Users, admins, and charities can view volunteer profiles" ON public.volunteer_profiles;
CREATE POLICY "Users, admins, and charities can view volunteer profiles" ON public.volunteer_profiles AS PERMISSIVE FOR SELECT TO authenticated
  USING (((( SELECT auth.uid() AS uid) = user_id) OR (EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'admin'::text)))) OR (EXISTS ( SELECT 1
   FROM (volunteer_applications va
     JOIN volunteer_opportunities vo ON ((va.opportunity_id = vo.id)))
  WHERE ((va.applicant_id = volunteer_profiles.id) AND (vo.charity_id IN ( SELECT profiles.id
           FROM profiles
          WHERE ((profiles.user_id = ( SELECT auth.uid() AS uid)) AND (profiles.type = 'charity'::text)))))))));
DROP POLICY IF EXISTS "Anyone can read volunteer verifications" ON public.volunteer_verifications;
CREATE POLICY "Anyone can read volunteer verifications" ON public.volunteer_verifications AS PERMISSIVE FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS ppa22_verified_charity_insert ON public.volunteer_verifications;
CREATE POLICY ppa22_verified_charity_insert ON public.volunteer_verifications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS ppa22_verified_charity_update ON public.volunteer_verifications;
CREATE POLICY ppa22_verified_charity_update ON public.volunteer_verifications AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)))
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Anyone can insert into waitlist" ON public.waitlist;
CREATE POLICY "Anyone can insert into waitlist" ON public.waitlist AS PERMISSIVE FOR INSERT TO public
  WITH CHECK (((email IS NOT NULL) AND (length(TRIM(BOTH FROM email)) >= 5) AND (POSITION(('@'::text) IN (email)) > 1)));
DROP POLICY IF EXISTS service_role_only ON public.wallet_designation_cancel_tokens;
CREATE POLICY service_role_only ON public.wallet_designation_cancel_tokens AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS service_role_only ON public.wallet_designation_confirmations;
CREATE POLICY service_role_only ON public.wallet_designation_confirmations AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS service_role_only ON public.wallet_designation_nonces;
CREATE POLICY service_role_only ON public.wallet_designation_nonces AS PERMISSIVE FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);
DROP POLICY IF EXISTS ppa22_verified_charity_insert ON public.withdrawal_requests;
CREATE POLICY ppa22_verified_charity_insert ON public.withdrawal_requests AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((is_verified_charity_profile(charity_id) OR ( SELECT is_admin_user() AS is_admin_user)));
DROP POLICY IF EXISTS "Charities can list own opportunity images" ON storage.objects;
CREATE POLICY "Charities can list own opportunity images" ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
  USING (((bucket_id = 'opportunity-images'::text) AND ((storage.foldername(name))[1] = 'opportunities'::text) AND (EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.user_id = auth.uid()) AND (profiles.type = 'charity'::text) AND ((profiles.id)::text = (storage.foldername(objects.name))[2]))))));

-- -----------------------------------------------------------------------------
-- 5. RLS policies the repository creates that production no longer has
--    (removed by dynamic DROP loops or by hand). Dropping them here makes a
--    replayed database match production; several of these (the *_anon_select
--    policies, the "Public can view ..." policies) would otherwise expose rows
--    to anonymous readers on a fresh database.
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Admins can view all charity approvals" ON public.charity_approvals;
DROP POLICY IF EXISTS "Charities can view their own approvals" ON public.charity_approvals;
DROP POLICY IF EXISTS charity_approvals_anon_select ON public.charity_approvals;
DROP POLICY IF EXISTS charity_approvals_authenticated_select ON public.charity_approvals;
DROP POLICY IF EXISTS charity_profiles_owner_update ON public.charity_profiles;
DROP POLICY IF EXISTS charity_profiles_service_insert ON public.charity_profiles;
DROP POLICY IF EXISTS "Charities can read received donations" ON public.donations;
DROP POLICY IF EXISTS donations_anon_select ON public.donations;
DROP POLICY IF EXISTS donations_authenticated_select ON public.donations;
DROP POLICY IF EXISTS "Donors can read own donations" ON public.donations;
DROP POLICY IF EXISTS "Public can view donations from public users" ON public.donations;
DROP POLICY IF EXISTS "Users can view their own donations" ON public.donations;
DROP POLICY IF EXISTS "Public can view fiat donations from public users" ON public.fiat_donations;
DROP POLICY IF EXISTS "Admins can view all profile update approvals" ON public.profile_update_approvals;
DROP POLICY IF EXISTS "Charities can view their own profile update approvals" ON public.profile_update_approvals;
DROP POLICY IF EXISTS profile_update_approvals_anon_select ON public.profile_update_approvals;
DROP POLICY IF EXISTS profile_update_approvals_authenticated_select ON public.profile_update_approvals;
DROP POLICY IF EXISTS active_users_read_own_profile ON public.profiles;
DROP POLICY IF EXISTS admin_read_all_profiles ON public.profiles;
DROP POLICY IF EXISTS "Public can view self-reported hours from public users" ON public.self_reported_hours;
DROP POLICY IF EXISTS user_skills_authenticated_select ON public.user_skills;
DROP POLICY IF EXISTS "Users can read own skills" ON public.user_skills;
DROP POLICY IF EXISTS "Charities can update applications for their opportunities" ON public.volunteer_applications;
DROP POLICY IF EXISTS volunteer_applications_authenticated_select ON public.volunteer_applications;
DROP POLICY IF EXISTS "Public can view volunteer hours from public users" ON public.volunteer_hours;
DROP POLICY IF EXISTS volunteer_opportunities_authenticated_select ON public.volunteer_opportunities;
DROP POLICY IF EXISTS volunteer_opportunities_delete_policy ON public.volunteer_opportunities;
DROP POLICY IF EXISTS volunteer_opportunities_insert_policy ON public.volunteer_opportunities;
DROP POLICY IF EXISTS volunteer_opportunities_public_select ON public.volunteer_opportunities;
DROP POLICY IF EXISTS volunteer_opportunities_select_policy ON public.volunteer_opportunities;
DROP POLICY IF EXISTS volunteer_opportunities_update_policy ON public.volunteer_opportunities;
DROP POLICY IF EXISTS "Admins can view all volunteer profiles" ON public.volunteer_profiles;
DROP POLICY IF EXISTS "Charities can view volunteer profiles of applicants" ON public.volunteer_profiles;
DROP POLICY IF EXISTS "Users can view their own volunteer profile" ON public.volunteer_profiles;
DROP POLICY IF EXISTS volunteer_profiles_anon_select ON public.volunteer_profiles;
DROP POLICY IF EXISTS volunteer_profiles_authenticated_select ON public.volunteer_profiles;
DROP POLICY IF EXISTS "Charities can create verifications for their volunteers" ON public.volunteer_verifications;
DROP POLICY IF EXISTS "Charities can read verifications for their volunteers" ON public.volunteer_verifications;
DROP POLICY IF EXISTS "Volunteers can read own verifications" ON public.volunteer_verifications;
DROP POLICY IF EXISTS "Users can manage their own wallet aliases" ON public.wallet_aliases;
DROP POLICY IF EXISTS wallet_aliases_owner_select ON public.wallet_aliases;
DROP POLICY IF EXISTS "Anyone can view opportunity images" ON storage.objects;
DROP POLICY IF EXISTS "Charities can update own attestations" ON storage.objects;
DROP POLICY IF EXISTS "Charities can view own attestations" ON storage.objects;
