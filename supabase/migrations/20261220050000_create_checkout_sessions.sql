-- checkout_sessions was ALTERed by 20260228151659 but never created by any
-- migration, and it does not exist in production. helcim-pay therefore could
-- not store the Helcim secret token, helcim-validate could not look it up
-- (400), and no card gift was ever recorded or receipted.
--
-- Service-role only: secret_token must never be readable by clients, so RLS
-- is enabled with no policies (the edge functions use the service role key).

CREATE TABLE IF NOT EXISTS public.checkout_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checkout_token text NOT NULL UNIQUE,
  secret_token text NOT NULL DEFAULT '',
  amount numeric NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  donation_type text NOT NULL,
  provider text NOT NULL DEFAULT 'helcim',
  paypal_order_id text,
  validated boolean NOT NULL DEFAULT false,
  charity_id uuid REFERENCES public.profiles(id),
  cause_id uuid REFERENCES public.causes(id),
  fund_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour')
);

-- Columns the later migration expected, in case the table pre-existed elsewhere.
ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'helcim',
  ADD COLUMN IF NOT EXISTS paypal_order_id text;

CREATE INDEX IF NOT EXISTS checkout_sessions_paypal_order_id_idx
  ON public.checkout_sessions (paypal_order_id)
  WHERE paypal_order_id IS NOT NULL;

ALTER TABLE public.checkout_sessions ENABLE ROW LEVEL SECURITY;
