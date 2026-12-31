import { supabase } from "@/lib/supabase";
import type {
  DepositInput,
  Reconciliation,
  ReconciliationRow,
} from "@/types/reconciliation";
import { Logger } from "@/utils/logger";

/** Maps the raw answer of admin_get_reconciliation. */
function mapReconciliation(row: ReconciliationRow): Reconciliation {
  return {
    coveredFrom: row.sync.covered_from,
    coveredUntil: row.sync.covered_until,
    lastError: row.sync.last_error,
    chargedCents: row.totals.charged_cents,
    refundedCents: row.totals.refunded_cents,
    differences: row.differences.map((difference) => ({
      code: difference.code,
      reference: difference.reference,
      occurredAt: difference.occurred_at,
      expectedCents: difference.expected_cents,
      foundCents: difference.found_cents,
    })),
    batches: row.batches.map((batch) => ({
      batchId: batch.batch_id,
      lastAt: batch.last_at,
      transactionCount: batch.transaction_count,
      grossCents: batch.gross_cents,
      deposit:
        batch.deposit_id === null
          ? null
          : {
              id: batch.deposit_id,
              depositedOn: batch.deposited_on ?? "",
              feeCents: batch.fee_cents ?? 0,
              netCents: batch.net_cents ?? 0,
              bankReference: batch.bank_reference ?? "",
            },
    })),
    charities: row.charities.map((charity) => ({
      charityId: charity.charity_id,
      charityName: charity.charity_name,
      receivedCents: charity.received_cents,
      refundedCents: charity.refunded_cents,
      disputedCents: charity.disputed_cents,
      feesCents: charity.fees_cents,
      grantedCents: charity.granted_cents,
    })),
  };
}

/**
 * Compares Helcim, our records, the bank and the grants for a month (admin).
 *
 * @param month - Month in UTC, such as "2027-01"
 * @returns Totals, batches, charities and every difference
 */
export async function getReconciliation(
  month: string,
): Promise<Reconciliation> {
  const { data, error } = await supabase.rpc("admin_get_reconciliation", {
    p_month: month,
  });
  if (error) {
    Logger.error("Error loading reconciliation", { error, month });
    throw new Error(error.message);
  }
  return mapReconciliation(data as ReconciliationRow);
}

/**
 * Records the bank deposit of a batch (admin).
 *
 * @param deposit - What Helcim's Bank Deposits page shows
 * @returns When it is saved
 */
export async function recordDeposit(deposit: DepositInput): Promise<void> {
  const { error } = await supabase.rpc("admin_record_processor_deposit", {
    p_batch_id: deposit.batchId,
    p_deposited_on: deposit.depositedOn,
    p_gross_cents: deposit.grossCents,
    p_fee_cents: deposit.feeCents,
    p_bank_reference: deposit.bankReference,
  });
  if (error) {
    Logger.error("Error recording deposit", { error });
    throw new Error(error.message);
  }
}

/**
 * Voids a deposit that was entered wrongly (admin).
 *
 * @param depositId - Deposit id
 * @returns When it is voided
 */
export async function voidDeposit(depositId: string): Promise<void> {
  const { error } = await supabase.rpc("admin_void_processor_deposit", {
    p_deposit_id: depositId,
  });
  if (error) {
    Logger.error("Error voiding deposit", { error });
    throw new Error(error.message);
  }
}

/**
 * Reads an amount in dollars as typed, without rounding.
 *
 * @param text - For example "1,250.5" or "-30.00"
 * @returns Cents, or null when it is not an amount
 */
export function parseDollars(text: string): number | null {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(
    text.trim().replace(/[$,]/g, ""),
  );
  if (match === null) return null;
  const [, sign, dollars, cents = ""] = match;
  const total = Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
  return sign === "-" && total > 0 ? -total : total;
}
