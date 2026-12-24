-- =============================================================================
-- PayPal migration, PR 2.4: Helcim is removed
--
-- fiat_donations.processor loses its default, so a gift written without naming
-- its processor fails instead of being labelled as Helcim's. PayPal gifts
-- always name it.
--
-- The check constraints still accept 'helcim'. Nothing writes it any more.
-- =============================================================================

ALTER TABLE public.fiat_donations
  ALTER COLUMN processor DROP DEFAULT;

ALTER TABLE public.checkout_sessions
  ALTER COLUMN provider SET DEFAULT 'paypal';

-- PayPal is the only processor a charity's card gifts go through.
UPDATE public.charity_profiles
SET payment_processor = 'paypal'
WHERE payment_processor = 'helcim';
