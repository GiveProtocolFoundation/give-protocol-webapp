-- =============================================================================
-- MVP-OPS-06 refund rule checks (migration 20261210000000)
--
-- One transaction, rolled back; nothing persists. Replace the placeholder:
--   :charity_profile_id  profiles.id of any charity profile
-- Run as the database owner. Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _ops06_results (test text, result text) ON COMMIT DROP;
CREATE TEMP TABLE _ops06_ids (name text PRIMARY KEY, id uuid) ON COMMIT DROP;

-- Three completed USD 100.00 card donations: one not yet granted, one granted,
-- one granted that will be refunded as a duplicate charge.
WITH ins AS (
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status,
                                     payment_method, processor, transaction_id, donor_email, donor_name)
  VALUES
    (':charity_profile_id', 10000, 'USD', 'completed', 'pending', 'card', 'helcim', 'ops06-pre',  'ops06@example.invalid', 'OPS06 Check'),
    (':charity_profile_id', 10000, 'USD', 'completed', 'settled', 'card', 'helcim', 'ops06-post', 'ops06@example.invalid', 'OPS06 Check'),
    (':charity_profile_id', 10000, 'USD', 'completed', 'settled', 'card', 'paypal', 'ops06-dup', 'ops06@example.invalid', 'OPS06 Check')
  RETURNING id, transaction_id
)
INSERT INTO _ops06_ids SELECT transaction_id, id FROM ins;

DO $t$
DECLARE
  v_pre  uuid := (SELECT id FROM _ops06_ids WHERE name = 'ops06-pre');
  v_post uuid := (SELECT id FROM _ops06_ids WHERE name = 'ops06-post');
  v_dup  uuid := (SELECT id FROM _ops06_ids WHERE name = 'ops06-dup');
  r jsonb;
  f jsonb;
  v_refund uuid;
BEGIN
  -- 1. A change-of-mind request with no qualifying reason is declined.
  r := public.admin_process_refund(v_pre, NULL, 'Donor changed their mind');
  INSERT INTO _ops06_results VALUES ('change of mind declined',
    CASE WHEN (r->>'success')::boolean = false AND r->>'error' LIKE 'Refund declined%' THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  -- 2. A discretionary refund after the grant is declined.
  r := public.admin_process_refund(v_post, 'donor_mistake', 'Wrong amount');
  INSERT INTO _ops06_results VALUES ('discretionary refund after grant declined',
    CASE WHEN (r->>'success')::boolean = false AND r->>'error' LIKE '%already been granted%' THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  -- 3. A discretionary refund before the grant is approved, with no 30-day test.
  UPDATE public.fiat_donations SET created_at = now() - interval '40 days' WHERE id = v_pre;
  r := public.admin_process_refund(v_pre, 'donor_mistake', 'Gave twice the intended amount');
  INSERT INTO _ops06_results VALUES ('discretionary refund before grant approved (40 days old)',
    CASE WHEN (r->>'success')::boolean AND (r->>'granted')::boolean = false THEN 'PASS' ELSE 'FAIL: ' || r::text END);
  v_refund := (r->>'refund_id')::uuid;

  -- 4. A second refund on the same donation is refused.
  r := public.admin_process_refund(v_pre, 'duplicate_charge', 'Retry');
  INSERT INTO _ops06_results VALUES ('second refund refused',
    CASE WHEN (r->>'success')::boolean = false AND r->>'error' LIKE 'A refund already exists%' THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  -- 5. Finalizing before the processor confirms is refused.
  BEGIN
    PERFORM public.finalize_fiat_refund(v_refund);
    INSERT INTO _ops06_results VALUES ('finalize requires completed refund', 'FAIL: no exception');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _ops06_results VALUES ('finalize requires completed refund', 'PASS');
  END;

  -- 6. Pre-grant refund: donation refunded, no recovery hold.
  UPDATE public.fiat_refunds SET status = 'completed', refunded_at = now() WHERE id = v_refund;
  f := public.finalize_fiat_refund(v_refund);
  INSERT INTO _ops06_results VALUES ('pre-grant refund removes gift, no hold',
    CASE WHEN f->>'hold_id' IS NULL
          AND (SELECT status FROM public.fiat_donations WHERE id = v_pre) = 'refunded'
          AND NOT EXISTS (SELECT 1 FROM public.disbursement_holds WHERE refund_id = v_refund)
         THEN 'PASS' ELSE 'FAIL: ' || f::text END);

  -- 7. Duplicate charge after the grant: allowed, processor read from the gift.
  r := public.admin_process_refund(v_dup, 'duplicate_charge', 'Charged twice');
  INSERT INTO _ops06_results VALUES ('duplicate charge after grant approved (paypal)',
    CASE WHEN (r->>'success')::boolean AND (r->>'recovery_required')::boolean AND r->>'processor' = 'paypal'
         THEN 'PASS' ELSE 'FAIL: ' || r::text END);
  v_refund := (r->>'refund_id')::uuid;

  -- 8. Post-grant recovery hold is PPA 9.5(e): 10000 refunded - 50 Platform Fee = 9950.
  UPDATE public.fiat_refunds SET status = 'completed', refunded_at = now() WHERE id = v_refund;
  f := public.finalize_fiat_refund(v_refund);
  INSERT INTO _ops06_results VALUES ('post-grant recovery hold = amount less platform fee',
    CASE WHEN (f->>'recovery_cents')::bigint = 9950
          AND (SELECT hold_amount_cents FROM public.disbursement_holds WHERE refund_id = v_refund) = 9950
         THEN 'PASS' ELSE 'FAIL: ' || f::text END);

  -- 9. Finalize is idempotent.
  f := public.finalize_fiat_refund(v_refund);
  INSERT INTO _ops06_results VALUES ('finalize idempotent',
    CASE WHEN (f->>'already_finalized')::boolean
          AND (SELECT count(*) FROM public.disbursement_holds WHERE refund_id = v_refund) = 1
         THEN 'PASS' ELSE 'FAIL: ' || f::text END);

  -- 10. Attestation reversal is skipped (attestations are OUT of MVP).
  INSERT INTO _ops06_results VALUES ('attestation reversal skipped',
    CASE WHEN (SELECT attestation_reversal_status FROM public.fiat_refunds WHERE id = v_refund) = 'skipped'
         THEN 'PASS' ELSE 'FAIL' END);

  -- 11. Recovery adds a dispute fee when one is charged.
  INSERT INTO _ops06_results VALUES ('recovery includes dispute fee',
    CASE WHEN public.fiat_recovery_amount_cents(10000, 1500) = 11450 THEN 'PASS' ELSE 'FAIL' END);
END
$t$;

-- 12. Only service_role can call the refund functions.
INSERT INTO _ops06_results
SELECT 'refund functions not executable by authenticated',
  CASE WHEN NOT has_function_privilege('authenticated', 'public.admin_process_refund(uuid,text,text,uuid)', 'EXECUTE')
        AND NOT has_function_privilege('authenticated', 'public.finalize_fiat_refund(uuid)', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.admin_process_refund(uuid,text,text,uuid)', 'EXECUTE')
        AND has_function_privilege('service_role', 'public.finalize_fiat_refund(uuid)', 'EXECUTE')
       THEN 'PASS' ELSE 'FAIL' END;

SELECT test, result FROM _ops06_results;

ROLLBACK;
