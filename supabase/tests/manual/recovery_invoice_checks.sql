-- =============================================================================
-- MVP-OPS-06 / PPA 9.6 recovery invoice checks (migration 20261228210000)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :admin_user_id       auth.users.id of an active admin
--   :charity_profile_id  profiles.id of a charity with no pending gifts or holds
--   :charity_user_id     auth.users.id of that charity
--   :other_user_id       auth.users.id of another charity
-- Run as the database owner on a non-production project. Every row of the final
-- SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _ri_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _ri_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

CREATE FUNCTION pg_temp.sign_in(p_user text)
RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- Passes when the statement raises an error like p_like.
CREATE FUNCTION pg_temp.check_refused(p_test text, p_sql text, p_like text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  PERFORM pg_temp.check_that(p_test, false, 'no error');
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.check_that(p_test, SQLERRM LIKE p_like, SQLERRM);
END;
$$;

CREATE FUNCTION pg_temp.add_gift(p_capture text, p_minor bigint)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status,
    payment_method, processor, transaction_id, donor_email, created_at)
  VALUES (':charity_profile_id', p_minor, 'USD', 'completed', 'pending', 'card', 'paypal', p_capture,
    'ri@example.invalid', now() - interval '40 days')
  RETURNING id;
$$;

-- Grant everything that is ready and return the net amount.
CREATE FUNCTION pg_temp.forward(p_label text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  r jsonb;
  g record;
BEGIN
  r := public.admin_create_fiat_forwarding_run(p_label, now() - interval '60 days', now(),
    ARRAY[':charity_profile_id'::uuid], '{}'::jsonb);
  SELECT id, net_grant_cents INTO g FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;
  PERFORM public.admin_transition_fiat_forwarding_grant(g.id, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g.id, 'sent', 'ach', p_label);
  PERFORM public.admin_transition_fiat_forwarding_grant(g.id, 'settled');
  RETURN g.net_grant_cents;
END;
$$;

DO $t$
DECLARE
  c      uuid := ':charity_profile_id';
  v_issue text := $q$SELECT public.admin_issue_recovery_invoice(':charity_profile_id')$q$;
  s      record;
  i      record;
  g      uuid;
  v_id   uuid;
  v_id2  uuid;
  v_n    bigint;
BEGIN
  PERFORM pg_temp.sign_in(':admin_user_id');

  -- ------------------------------------------------------ before the money is the charity's
  g := pg_temp.add_gift('RI-1', 10000);
  PERFORM public.record_paypal_refund('RI-1', 'RI-R1', 2000, 'USD', 'completed');
  PERFORM pg_temp.check_that('refund before the grant is not invoiced',
    NOT EXISTS (SELECT 1 FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c));
  PERFORM pg_temp.check_refused('nothing to invoice is refused', v_issue, '%owes nothing%');
  v_n := pg_temp.forward('RI-RUN-1');
  PERFORM pg_temp.check_that('it comes off its own grant', v_n = 10000 - 1990, v_n::text);

  -- ------------------------------------------------------ refund after the grant
  PERFORM public.record_paypal_refund('RI-1', 'RI-R2', 8000, 'USD', 'completed');
  SELECT * INTO s FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c;
  PERFORM pg_temp.check_that('refund after the grant is owed less the platform fee',
    s.invoiceable_cents = 7960 AND s.outstanding_cents = 7960, s::text);
  PERFORM pg_temp.check_that('60 days run from the refund', s.recover_by = s.owed_since + interval '60 days', s::text);
  PERFORM pg_temp.check_that('no gifts waiting: can be invoiced now',
    s.can_invoice AND NOT s.covered_by_gifts AND s.waiting_gifts_cents = 0, s::text);

  -- $80 less 0.5% is $79.60: it pays the debt but leaves no $10 grant.
  g := pg_temp.add_gift('RI-2', 8000);
  SELECT * INTO s FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c;
  PERFORM pg_temp.check_that('gifts that leave less than the minimum grant do not cover it',
    s.can_invoice AND s.waiting_gifts_cents = 8000, s::text);

  g := pg_temp.add_gift('RI-3', 20000);
  SELECT * INTO s FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c;
  PERFORM pg_temp.check_that('enough waiting gifts: comes off the next grant',
    s.covered_by_gifts AND NOT s.can_invoice AND s.waiting_gifts_cents = 28000, s::text);
  PERFORM pg_temp.check_refused('and invoicing is refused', v_issue, '%comes off the next grant%');
  PERFORM pg_temp.check_that('and there is no alert', NOT EXISTS (
    SELECT 1 FROM public.fiat_payment_alerts() a WHERE a.alert_type = 'recovery_to_invoice'));

  UPDATE public.disbursement_holds SET created_at = now() - interval '61 days'
  WHERE charity_id = c AND status = 'active';
  SELECT * INTO s FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c;
  PERFORM pg_temp.check_that('after 60 days it can be invoiced anyway', s.can_invoice AND s.covered_by_gifts, s::text);
  PERFORM pg_temp.check_that('with a high alert', EXISTS (
    SELECT 1 FROM public.admin_collect_alerts() a
    WHERE a.alert_type = 'recovery_to_invoice' AND a.severity = 'high' AND a.description LIKE '%$79.60%'));

  -- ------------------------------------------------------ the invoice
  v_id := public.admin_issue_recovery_invoice(c);
  SELECT * INTO i FROM public.list_recovery_invoices() l WHERE l.id = v_id;
  PERFORM pg_temp.check_that('invoice is for the amount owed, due in 30 days',
    i.amount_cents = 7960 AND i.status = 'issued' AND i.due_at = i.issued_at + interval '30 days'
    AND i.invoice_number LIKE 'GPF-R-0%', i::text);
  PERFORM pg_temp.check_that('invoice lists the refund without the donor',
    jsonb_array_length(i.line_items) = 1 AND i.line_items->0->>'kind' = 'refund'
    AND i.line_items::text NOT LIKE '%ri@example%', i.line_items::text);
  PERFORM pg_temp.check_refused('the same debt is not invoiced twice', v_issue, '%owes nothing%');
  v_n := pg_temp.forward('RI-RUN-2');
  PERFORM pg_temp.check_that('nor taken off a grant as well', v_n = 28000, v_n::text);

  UPDATE public.recovery_invoices SET due_at = now() - interval '1 day' WHERE id = v_id;
  PERFORM pg_temp.check_that('unpaid invoice past its date raises an alert', EXISTS (
    SELECT 1 FROM public.admin_collect_alerts() a WHERE a.alert_type = 'recovery_invoice_overdue' AND a.entity_id = v_id));

  -- ------------------------------------------------------ void, then pay
  PERFORM pg_temp.check_refused('void needs a reason',
    format('SELECT public.admin_close_recovery_invoice(%L, %L, %L)', v_id, 'void', ' '), '%reason is required%');
  PERFORM public.admin_close_recovery_invoice(v_id, 'void', 'Wrong contact');
  SELECT * INTO s FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c;
  PERFORM pg_temp.check_that('voiding makes the amount owed again, with its old date',
    s.invoiceable_cents = 7960 AND s.recover_by < now(), s::text);
  v_id2 := public.admin_issue_recovery_invoice(c);
  PERFORM public.admin_close_recovery_invoice(v_id2, 'paid', 'ACH-77');
  SELECT * INTO i FROM public.list_recovery_invoices(c) l WHERE l.id = v_id2;
  PERFORM pg_temp.check_that('payment is recorded', i.status = 'paid' AND i.payment_reference = 'ACH-77', i::text);
  PERFORM pg_temp.check_that('and nothing is owed',
    NOT EXISTS (SELECT 1 FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c));
  PERFORM pg_temp.check_refused('a paid invoice cannot be voided',
    format('SELECT public.admin_close_recovery_invoice(%L, %L, %L)', v_id2, 'void', 'x'), '%already paid%');

  -- ------------------------------------------------------ disputes
  PERFORM public.record_processor_dispute('paypal', 'RI-D1', 'RI-3', 20000, 'USD', 'open', 'x', 1500, NULL);
  PERFORM pg_temp.check_that('open dispute is not invoiced',
    NOT EXISTS (SELECT 1 FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c));
  UPDATE public.disbursement_holds SET created_at = now() - interval '90 days' WHERE charity_id = c AND status = 'active';
  -- $19.90 is owed and $50 is waiting. The $214 in dispute may still be won.
  PERFORM public.record_paypal_refund('RI-2', 'RI-R3', 2000, 'USD', 'completed');
  g := pg_temp.add_gift('RI-4', 5000);
  SELECT * INTO s FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c;
  PERFORM pg_temp.check_that('an open dispute does not bring forward the invoice for another debt',
    s.invoiceable_cents = 1990 AND s.outstanding_cents = 1990 AND s.covered_by_gifts AND NOT s.can_invoice, s::text);
  PERFORM public.resolve_processor_dispute('paypal', 'RI-D1', 'resolved_lost');
  SELECT * INTO s FROM public.admin_list_charity_recoveries() r WHERE r.charity_id = c;
  PERFORM pg_temp.check_that('once lost it is owed too, with its fee, less the platform fee, from the day it was lost',
    s.invoiceable_cents = 1990 + 20000 + 1500 - 100 AND s.can_invoice AND s.recover_by > now() + interval '59 days', s::text);

  -- ------------------------------------------------------ access
  v_id := public.admin_issue_recovery_invoice(c);
  PERFORM pg_temp.sign_in(':charity_user_id');
  PERFORM pg_temp.check_that('charity sees its own invoices',
    (SELECT count(*) FROM public.list_recovery_invoices(c)) = 3);
  PERFORM pg_temp.check_refused('charity cannot list everyone''s', 'SELECT public.list_recovery_invoices()', 'Access denied%');
  PERFORM pg_temp.check_refused('charity cannot close its invoice',
    format('SELECT public.admin_close_recovery_invoice(%L, %L, %L)', v_id, 'paid', 'x'), 'Access denied%');
  PERFORM pg_temp.check_refused('charity cannot issue one', v_issue, 'Access denied%');
  PERFORM pg_temp.check_refused('charity cannot see what charities owe',
    'SELECT public.admin_list_charity_recoveries()', 'Access denied%');
  PERFORM pg_temp.sign_in(':other_user_id');
  PERFORM pg_temp.check_refused('another charity sees nothing',
    format('SELECT public.list_recovery_invoices(%L)', c), 'Access denied%');
END
$t$;

INSERT INTO _ri_results
SELECT 'anon cannot run ' || p.oid::regprocedure,
  CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE') THEN 'FAIL' ELSE 'PASS' END
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('admin_list_charity_recoveries', 'admin_issue_recovery_invoice',
    'admin_close_recovery_invoice', 'list_recovery_invoices');

INSERT INTO _ri_results
SELECT 'only service_role can run ' || p.oid::regprocedure,
  CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
       THEN 'FAIL' ELSE 'PASS' END
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('invoiceable_holds', 'charity_recovery_status', 'recovery_invoice_number', 'fiat_payment_alerts');

INSERT INTO _ri_results
SELECT 'clients cannot read the invoice table',
  CASE WHEN has_table_privilege('authenticated', 'public.recovery_invoices', 'SELECT')
         OR has_table_privilege('anon', 'public.recovery_invoices', 'SELECT') THEN 'FAIL' ELSE 'PASS' END;

SELECT test, result FROM _ri_results;

ROLLBACK;
