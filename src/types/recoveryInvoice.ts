/**
 * Money a charity must give back for refunded or disputed gifts already
 * granted to it, and the invoices for it (MVP-OPS-06, PPA 9.5(e) and 9.6).
 */

/** What an invoice line is for. */
export type RecoveryInvoiceLineKind = "refund" | "dispute" | "dispute_fee";

/** Lifecycle status of a recovery invoice. */
export type RecoveryInvoiceStatus = "issued" | "paid" | "void";

/** One refunded or disputed gift on an invoice. */
export interface RecoveryInvoiceLine {
  holdId: string;
  kind: RecoveryInvoiceLineKind;
  giftDate: string;
  amountCents: number;
}

/** Invoice to a charity. */
export interface RecoveryInvoice {
  id: string;
  invoiceNumber: string;
  charityId: string;
  charityName: string;
  amountCents: number;
  lines: RecoveryInvoiceLine[];
  status: RecoveryInvoiceStatus;
  issuedAt: string;
  dueAt: string;
  emailedAt: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

/** Raw row returned by list_recovery_invoices. */
export interface RecoveryInvoiceRow {
  id: string;
  invoice_number: string;
  charity_id: string;
  charity_name: string;
  amount_cents: number;
  line_items: Array<{
    hold_id: string;
    kind: RecoveryInvoiceLineKind;
    gift_date: string;
    amount_cents: number;
  }>;
  status: RecoveryInvoiceStatus;
  issued_at: string;
  due_at: string;
  emailed_at: string | null;
  paid_at: string | null;
  payment_reference: string | null;
  voided_at: string | null;
  void_reason: string | null;
}

/** What a charity owes that has not been invoiced. */
export interface CharityRecovery {
  charityId: string;
  charityName: string;
  invoiceableCents: number;
  waitingGiftsCents: number;
  recoverBy: string;
  coveredByGifts: boolean;
  canInvoice: boolean;
}

/** Raw row returned by admin_list_charity_recoveries. */
export interface CharityRecoveryRow {
  charity_id: string;
  charity_name: string;
  invoiceable_cents: number;
  outstanding_cents: number;
  waiting_gifts_cents: number;
  owed_since: string;
  recover_by: string;
  covered_by_gifts: boolean;
  can_invoice: boolean;
}
