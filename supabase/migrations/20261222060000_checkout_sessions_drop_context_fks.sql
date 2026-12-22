-- checkout_sessions.charity_id was created with REFERENCES profiles(id), but the
-- ids the app sends are charity_profiles ids (e.g. 41e38e12-...), so every
-- insert failed with 23503 and no card gift could be recorded or receipted.
-- These are provenance columns for the receipt, not integrity-critical, and a
-- failed insert must never block recording a payment that was already taken.
-- Drop the foreign keys (fiat_donations has none on these columns either).

ALTER TABLE public.checkout_sessions
  DROP CONSTRAINT IF EXISTS checkout_sessions_charity_id_fkey,
  DROP CONSTRAINT IF EXISTS checkout_sessions_cause_id_fkey;
