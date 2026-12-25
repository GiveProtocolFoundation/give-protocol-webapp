-- =============================================================================
-- Link volunteer applications to their opportunity
--
-- The charity portal and "My applications" read the opportunity's title through
-- this link. Without the foreign key the API refuses both queries, so nobody saw
-- the applications, and the portal of a charity with an opportunity did not load.
--
-- NOT VALID: some older applications belong to opportunities that were deleted.
-- They are kept as they are. When an opportunity is deleted from now on, its
-- applications stay, without a link.
-- =============================================================================

ALTER TABLE public.volunteer_applications
  ALTER COLUMN opportunity_id DROP NOT NULL;

ALTER TABLE public.volunteer_applications
  DROP CONSTRAINT IF EXISTS volunteer_applications_opportunity_id_fkey;

ALTER TABLE public.volunteer_applications
  ADD CONSTRAINT volunteer_applications_opportunity_id_fkey
  FOREIGN KEY (opportunity_id)
  REFERENCES public.volunteer_opportunities (id)
  ON DELETE SET NULL
  NOT VALID;
