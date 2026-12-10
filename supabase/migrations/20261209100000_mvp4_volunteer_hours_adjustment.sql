-- MVP-CHR-06: Support charity adjustment of submitted volunteer hours on approval
-- Preserves originally submitted `hours` while recording `approved_hours` and
-- an optional `adjustment_note` on both `self_reported_hours` and `validation_requests`.

ALTER TABLE public.self_reported_hours
  ADD COLUMN IF NOT EXISTS approved_hours NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS adjustment_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'self_reported_hours_approved_hours_range'
  ) THEN
    ALTER TABLE public.self_reported_hours
      ADD CONSTRAINT self_reported_hours_approved_hours_range
      CHECK (approved_hours IS NULL OR (approved_hours >= 0.25 AND approved_hours <= 24));
  END IF;
END $$;

ALTER TABLE public.validation_requests
  ADD COLUMN IF NOT EXISTS approved_hours NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS adjustment_note TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'validation_requests_approved_hours_range'
  ) THEN
    ALTER TABLE public.validation_requests
      ADD CONSTRAINT validation_requests_approved_hours_range
      CHECK (approved_hours IS NULL OR (approved_hours >= 0.25 AND approved_hours <= 24));
  END IF;
END $$;

COMMENT ON COLUMN public.self_reported_hours.approved_hours IS
  'Hours verified by the organization when adjusted from submitted hours; NULL means full submitted hours were approved.';
COMMENT ON COLUMN public.self_reported_hours.adjustment_note IS
  'Optional explanation provided by the organization when approving adjusted volunteer hours.';
COMMENT ON COLUMN public.validation_requests.approved_hours IS
  'Hours approved by the organization when adjusted from the submitted hours.';
COMMENT ON COLUMN public.validation_requests.adjustment_note IS
  'Optional explanation provided by the organization when adjusting submitted volunteer hours.';
