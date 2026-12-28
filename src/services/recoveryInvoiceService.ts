import { supabase } from "@/lib/supabase";
import type {
  CharityRecovery,
  CharityRecoveryRow,
  RecoveryInvoice,
  RecoveryInvoiceRow,
} from "@/types/recoveryInvoice";
import { Logger } from "@/utils/logger";

/** Maps a raw row from list_recovery_invoices. */
function mapInvoiceRow(row: RecoveryInvoiceRow): RecoveryInvoice {
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    charityId: row.charity_id,
    charityName: row.charity_name,
    amountCents: Number(row.amount_cents),
    lines: row.line_items.map((line) => ({
      holdId: line.hold_id,
      kind: line.kind,
      giftDate: line.gift_date,
      amountCents: Number(line.amount_cents),
    })),
    status: row.status,
    issuedAt: row.issued_at,
    dueAt: row.due_at,
    emailedAt: row.emailed_at,
    paidAt: row.paid_at,
    paymentReference: row.payment_reference,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
  };
}

/** Maps a raw row from admin_list_charity_recoveries. */
function mapRecoveryRow(row: CharityRecoveryRow): CharityRecovery {
  return {
    charityId: row.charity_id,
    charityName: row.charity_name,
    invoiceableCents: Number(row.invoiceable_cents),
    waitingGiftsCents: Number(row.waiting_gifts_cents),
    recoverBy: row.recover_by,
    coveredByGifts: row.covered_by_gifts,
    canInvoice: row.can_invoice,
  };
}

/**
 * Lists charities that owe money for refunds or disputes after a grant (admin).
 *
 * @returns One row per charity, the most urgent first
 */
export async function listCharityRecoveries(): Promise<CharityRecovery[]> {
  const { data, error } = await supabase.rpc("admin_list_charity_recoveries");
  if (error) {
    Logger.error("Error listing charity recoveries", { error });
    throw new Error(error.message);
  }
  return ((data ?? []) as CharityRecoveryRow[]).map(mapRecoveryRow);
}

/**
 * Lists recovery invoices, newest first.
 *
 * @param charityId - Charity profiles.id; without it, every charity's (admin)
 * @returns Invoices
 */
export async function listRecoveryInvoices(
  charityId?: string,
): Promise<RecoveryInvoice[]> {
  const { data, error } = await supabase.rpc("list_recovery_invoices", {
    p_charity_id: charityId ?? null,
  });
  if (error) {
    Logger.error("Error listing recovery invoices", { error, charityId });
    throw new Error(error.message);
  }
  return ((data ?? []) as RecoveryInvoiceRow[]).map(mapInvoiceRow);
}

/**
 * Invoices a charity for everything it can be invoiced for now (admin).
 *
 * @param charityId - Charity profiles.id
 * @returns Id of the new invoice
 */
export async function issueRecoveryInvoice(charityId: string): Promise<string> {
  const { data, error } = await supabase.rpc("admin_issue_recovery_invoice", {
    p_charity_id: charityId,
  });
  if (error) {
    Logger.error("Error issuing recovery invoice", { error, charityId });
    throw new Error(error.message);
  }
  return data as string;
}

/**
 * Marks an invoice paid or void (admin). Voiding makes the amount owed again.
 *
 * @param invoiceId - Invoice id
 * @param status - New status
 * @param detail - Payment reference when paid, reason when void
 * @returns Nothing; throws when the change is refused
 */
export async function closeRecoveryInvoice(
  invoiceId: string,
  status: "paid" | "void",
  detail: string,
): Promise<void> {
  const { error } = await supabase.rpc("admin_close_recovery_invoice", {
    p_invoice_id: invoiceId,
    p_status: status,
    p_detail: detail,
  });
  if (error) {
    Logger.error("Error closing recovery invoice", { error, invoiceId });
    throw new Error(error.message);
  }
}

/**
 * Emails an open invoice to the charity (admin).
 *
 * @param invoiceId - Invoice id
 * @returns Whether the email was sent
 */
export async function emailRecoveryInvoice(
  invoiceId: string,
): Promise<boolean> {
  const { error } = await supabase.functions.invoke("recovery-invoice-email", {
    body: { invoiceId },
  });
  if (error) {
    Logger.error("Error emailing recovery invoice", { error, invoiceId });
  }
  return !error;
}
