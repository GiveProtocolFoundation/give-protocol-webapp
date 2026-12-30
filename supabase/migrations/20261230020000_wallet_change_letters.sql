-- A payout wallet change is now also announced by a letter to the Address of
-- Record. The history says whether it went out. [MVP-CHR-07]

ALTER TABLE public.charity_wallet_designations_history
  DROP CONSTRAINT IF EXISTS charity_wallet_designations_history_action_check;
ALTER TABLE public.charity_wallet_designations_history
  ADD CONSTRAINT charity_wallet_designations_history_action_check
  CHECK (action IN (
    'initial_designation_submitted',
    'contract_signature_pending',
    'contract_signature_verified',
    'email_sent',
    'email_confirmed',
    'expired',
    'admin_reset',
    'change_submitted',
    'change_email_sent',
    'change_cooldown_started',
    'change_reminder_sent',
    'change_cancelled',
    'change_promoted',
    'change_letter_sent',
    'change_letter_not_sent'
  ));
