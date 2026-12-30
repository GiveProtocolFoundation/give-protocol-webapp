/** What kind of disagreement a difference is. */
export type ReconciliationCode =
  | "gift_missing"
  | "gift_amount"
  | "payment_missing"
  | "refund_missing"
  | "refund_amount"
  | "refund_not_at_processor"
  | "unknown_transaction"
  | "deposit_missing"
  | "deposit_amount"
  | "deposit_unknown"
  | "grant_gifts"
  | "grant_net"
  | "grant_ledger"
  | "ledger_grant_unknown"
  | "ledger_gift";

/** Something that does not agree between Helcim, our records and the bank. */
export interface ReconciliationDifference {
  code: ReconciliationCode;
  /** Transaction, batch or payment reference it is about */
  reference: string;
  occurredAt: string;
  expectedCents: number | null;
  foundCents: number | null;
}

/** Bank deposit of one Helcim batch. */
export interface ProcessorDeposit {
  id: string;
  depositedOn: string;
  feeCents: number;
  netCents: number;
  bankReference: string;
}

/** Payments and refunds that Helcim settles together. */
export interface ReconciliationBatch {
  batchId: string;
  lastAt: string;
  transactionCount: number;
  grossCents: number;
  deposit: ProcessorDeposit | null;
}

/** What one charity received and was granted in the month. */
export interface ReconciliationCharity {
  charityId: string;
  charityName: string;
  receivedCents: number;
  refundedCents: number;
  disputedCents: number;
  feesCents: number;
  grantedCents: number;
}

/** The reconciliation page for one month. */
export interface Reconciliation {
  /** Helcim's list was read completely between these moments */
  coveredFrom: string;
  coveredUntil: string;
  lastError: string | null;
  chargedCents: number;
  refundedCents: number;
  differences: ReconciliationDifference[];
  batches: ReconciliationBatch[];
  charities: ReconciliationCharity[];
}

/** What an admin copies from Helcim's Bank Deposits page. */
export interface DepositInput {
  batchId: string;
  depositedOn: string;
  grossCents: number;
  feeCents: number;
  bankReference: string;
}

/** Answer of admin_get_reconciliation. */
export interface ReconciliationRow {
  sync: {
    covered_from: string;
    covered_until: string;
    last_error: string | null;
  };
  totals: { charged_cents: number; refunded_cents: number };
  differences: Array<{
    code: ReconciliationCode;
    reference: string;
    occurred_at: string;
    expected_cents: number | null;
    found_cents: number | null;
  }>;
  batches: Array<{
    batch_id: string;
    last_at: string;
    transaction_count: number;
    gross_cents: number;
    deposit_id: string | null;
    deposited_on: string | null;
    fee_cents: number | null;
    net_cents: number | null;
    bank_reference: string | null;
  }>;
  charities: Array<{
    charity_id: string;
    charity_name: string;
    received_cents: number;
    refunded_cents: number;
    disputed_cents: number;
    fees_cents: number;
    granted_cents: number;
  }>;
}
