-- =============================================================================
-- PayPal migration, PR 1.1 (C): webhook de-duplication
--
-- PayPal repeats a webhook until it gets a 2xx, up to 25 times over 3 days.
-- One row per event id lets paypal-webhook apply each event once and pick up
-- one that failed part way.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.paypal_webhook_events (
  event_id     TEXT        PRIMARY KEY,
  event_type   TEXT        NOT NULL,
  resource_id  TEXT,
  status       TEXT        NOT NULL DEFAULT 'processing'
    CONSTRAINT paypal_webhook_events_status_check
      CHECK (status IN ('processing', 'processed', 'failed')),
  attempts     INTEGER     NOT NULL DEFAULT 1,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  last_error   TEXT
);

CREATE INDEX IF NOT EXISTS idx_paypal_webhook_events_unprocessed
  ON public.paypal_webhook_events (received_at)
  WHERE status <> 'processed';

COMMENT ON TABLE public.paypal_webhook_events IS
  'One row per PayPal webhook event id. Holds no payload or donor data.';

ALTER TABLE public.paypal_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paypal_webhook_events FROM anon, authenticated;
GRANT ALL ON public.paypal_webhook_events TO service_role;
