-- =============================================================================
-- Fix volunteer hours access
--
-- 1. The read rule on volunteer_profiles looked up volunteer_applications, and
--    the read rules on volunteer_applications look up volunteer_profiles. The
--    database refused every query that reached the pair (42P17, infinite
--    recursion), including all reads of volunteer_hours. The lookup now runs in
--    a function that does not apply the rules again, which ends the loop.
--
-- 2. The insert rules checked whose hours were added but not their status, so a
--    volunteer could add hours that were already approved. New hours must now
--    start without any approval. Admin functions and the service role are not
--    affected.
-- =============================================================================

-- 1. End the loop -------------------------------------------------------------

-- Row security does not apply inside this function, so it repeats what the
-- rules on volunteer_applications require: the caller's charity must own the
-- opportunity and be verified.
CREATE OR REPLACE FUNCTION public.charity_can_view_volunteer_profile(p_volunteer_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.volunteer_applications va
    JOIN public.volunteer_opportunities vo ON vo.id = va.opportunity_id
    JOIN public.profiles p ON p.id = vo.charity_id
    WHERE va.applicant_id = p_volunteer_profile_id
      AND p.user_id = (SELECT auth.uid())
      AND p.type = 'charity'
      AND public.is_verified_charity_profile(p.id)
  );
$$;

REVOKE ALL ON FUNCTION public.charity_can_view_volunteer_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.charity_can_view_volunteer_profile(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users, admins, and charities can view volunteer profiles" ON public.volunteer_profiles;
CREATE POLICY "Users, admins, and charities can view volunteer profiles"
  ON public.volunteer_profiles
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.user_id = (SELECT auth.uid())
        AND profiles.type = 'admin'
    )
    OR public.charity_can_view_volunteer_profile(id)
  );

-- 2. New hours start without approval -----------------------------------------

DROP POLICY IF EXISTS "New volunteer hours start as pending" ON public.volunteer_hours;
CREATE POLICY "New volunteer hours start as pending"
  ON public.volunteer_hours
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'pending'
    AND approved_at IS NULL
    AND approved_by IS NULL
    AND verification_hash IS NULL
  );

-- Self-reported hours have three starting states: no charity account to ask
-- (unvalidated), waiting for the charity (pending), or too old to ask (expired).
DROP POLICY IF EXISTS "New self-reported hours start without validation" ON public.self_reported_hours;
CREATE POLICY "New self-reported hours start without validation"
  ON public.self_reported_hours
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    validation_status IN ('unvalidated', 'pending', 'expired')
    AND validated_at IS NULL
    AND validated_by IS NULL
    AND approved_hours IS NULL
    AND sbt_token_id IS NULL
    AND blockchain_tx_hash IS NULL
    AND verification_hash IS NULL
  );
