/**
 * Types for the per-charity fiat fund/ledger (GIV-1053 / MVP-OPS-05)
 * and monthly fiat-forwarding admin workflow (GIV-1054 / MVP-OPS-02).
 */

/** Normalized disbursement status vocabulary shared across donations and forwarding grants. */
export type FiatDisbursementStatus =
  | "pending"
  | "approved"
  | "sent"
  | "settled"
  | "failed";

/** Append-only ledger entry types in charity_fiat_ledger_entries. */
export type FiatLedgerEntryType =
  | "contribution"
  | "fee"
  | "grant"
  | "refund"
  | "dispute_hold"
  | "dispute_release";

/** Lifecycle status of a per-charity fiat fund. */
export type CharityFiatFundStatus =
  | "inactive"
  | "active"
  | "suspended"
  | "closed";

/**
 * Fund status in a forwarding preview. "unclaimed" means the charity has no
 * verified account, so its gifts wait and cannot be granted yet.
 */
export type ForwardingPreviewFundStatus = CharityFiatFundStatus | "unclaimed";

/** Supported manual disbursement methods for monthly forwarding runs. */
export type FiatForwardingPaymentMethod = "ach" | "wire";

/** Lifecycle status of a monthly forwarding batch run. */
export type FiatForwardingRunStatus =
  | "open"
  | "in_progress"
  | "completed"
  | "cancelled";

/**
 * Valid state machine transitions for a forwarding grant:
 * pending -> approved -> sent -> settled | failed
 */
export const ALLOWED_GRANT_TRANSITIONS: Record<
  FiatDisbursementStatus,
  readonly FiatDisbursementStatus[]
> = {
  pending: ["approved", "failed"],
  approved: ["sent", "failed"],
  sent: ["settled", "failed"],
  settled: [],
  failed: [],
};

/**
 * Returns true if transitioning a forwarding grant from `from` to `to` is valid.
 *
 * @param from - Current grant status
 * @param to - Target grant status
 * @returns Whether the transition is allowed by the state machine
 */
export function isValidGrantTransition(
  from: FiatDisbursementStatus,
  to: FiatDisbursementStatus,
): boolean {
  return ALLOWED_GRANT_TRANSITIONS[from].includes(to);
}

/** Configurable PPA §6.4 forwarding rules. */
export interface PpaForwardingRules {
  minGrantCents: number;
  holdingPeriodDays: number;
  typicalDisbursementMinDays: number;
  typicalDisbursementMaxDays: number;
  allowedCurrencies: string[];
  currencyPolicy: "USD_ONLY";
}

/** Raw JSONB shape returned by admin_get_fiat_forwarding_rules. */
export interface PpaForwardingRulesRow {
  min_grant_cents: number;
  holding_period_days: number;
  typical_disbursement_min_days: number;
  typical_disbursement_max_days: number;
  allowed_currencies: string[];
  currency_policy?: string;
}

/** Derived per-charity fiat fund balance row from GIV-1053 ledger. */
export interface CharityFiatBalance {
  fundId: string;
  charityId: string;
  charityProfileId: string | null;
  charityName: string;
  fundStatus: CharityFiatFundStatus;
  cfiaAcceptanceId: string | null;
  currency: string;
  totalContributionsCents: number;
  totalFeesCents: number;
  totalRefundsCents: number;
  heldDisputesCents: number;
  grantedCents: number;
  pendingCents: number;
  availableCents: number;
  netLedgerBalanceCents: number;
  entryCount: number;
  activatedAt: string | null;
}

/** Raw row returned by admin_get_charity_fiat_balances RPC. */
export interface CharityFiatBalanceRow {
  fund_id: string;
  charity_id: string;
  charity_profile_id: string | null;
  charity_name: string;
  fund_status: CharityFiatFundStatus;
  cfia_acceptance_id: string | null;
  currency: string;
  total_contributions_cents: number;
  total_fees_cents: number;
  total_refunds_cents: number;
  held_disputes_cents: number;
  granted_cents: number;
  pending_cents: number;
  available_cents: number;
  net_ledger_balance_cents: number;
  entry_count: number;
  activated_at: string | null;
}

/** Single immutable entry in charity_fiat_ledger_entries. */
export interface CharityFiatLedgerEntry {
  id: string;
  fundId: string;
  charityId: string;
  entryType: FiatLedgerEntryType;
  amountCents: number;
  currency: string;
  donationId: string | null;
  refundId: string | null;
  disputeId: string | null;
  disbursementHoldId: string | null;
  externalReference: string | null;
  note: string | null;
  metadata: Record<string, unknown>;
  occurredAt: string;
  recordedBy: string | null;
  createdAt: string;
}

/** Raw row returned by admin_list_charity_fiat_ledger RPC. */
export interface CharityFiatLedgerEntryRow {
  id: string;
  fund_id: string;
  charity_id: string;
  entry_type: FiatLedgerEntryType;
  amount_cents: number;
  currency: string;
  donation_id: string | null;
  refund_id: string | null;
  dispute_id: string | null;
  disbursement_hold_id: string | null;
  external_reference: string | null;
  note: string | null;
  metadata: Record<string, unknown>;
  occurred_at: string;
  recorded_by: string | null;
  created_at: string;
  total_count: number;
}

/** Preview row for an eligible charity before creating a monthly forwarding run. */
export interface FiatForwardingPreviewItem {
  charityId: string;
  charityName: string;
  fundId: string | null;
  fundStatus: ForwardingPreviewFundStatus;
  currency: string;
  eligibleDonationCount: number;
  clearedContributionsCents: number;
  activeDisputeHoldsCents: number;
  netEligibleCents: number;
  meetsMinimum: boolean;
  holdingCutoffAt: string;
  minGrantCents: number;
}

/** Raw row returned by admin_preview_fiat_forwarding_run RPC. */
export interface FiatForwardingPreviewRow {
  charity_id: string;
  charity_name: string;
  fund_id: string | null;
  fund_status: ForwardingPreviewFundStatus;
  currency: string;
  eligible_donation_count: number;
  cleared_contributions_cents: number;
  active_dispute_holds_cents: number;
  net_eligible_cents: number;
  meets_minimum: boolean;
  holding_cutoff_at: string;
  min_grant_cents: number;
}

/** Summary row for a monthly forwarding batch run. */
export interface FiatForwardingRunSummary {
  id: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  status: FiatForwardingRunStatus;
  ppaRulesSnapshot: PpaForwardingRules;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  grantCount: number;
  pendingCount: number;
  approvedCount: number;
  sentCount: number;
  settledCount: number;
  failedCount: number;
  totalClearedCents: number;
  totalFeesCents: number;
  totalNetGrantCents: number;
}

/** Raw row returned by admin_list_fiat_forwarding_runs RPC. */
export interface FiatForwardingRunSummaryRow {
  id: string;
  period_label: string;
  period_start: string;
  period_end: string;
  status: FiatForwardingRunStatus;
  ppa_rules_snapshot: PpaForwardingRulesRow;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  grant_count: number;
  pending_count: number;
  approved_count: number;
  sent_count: number;
  settled_count: number;
  failed_count: number;
  total_cleared_cents: number;
  total_fees_cents: number;
  total_net_grant_cents: number;
  total_count: number;
}

/** Per-charity grant record within a monthly forwarding run. */
export interface FiatForwardingGrant {
  id: string;
  runId: string;
  fundId: string;
  charityId: string;
  charityName: string;
  fundStatus: CharityFiatFundStatus;
  periodLabel: string;
  currency: string;
  clearedContributionsCents: number;
  feesCents: number;
  disputeHoldsCents: number;
  netGrantCents: number;
  donationCount: number;
  status: FiatDisbursementStatus;
  paymentMethod: FiatForwardingPaymentMethod | null;
  paymentReference: string | null;
  failureReason: string | null;
  notes: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  sentBy: string | null;
  sentAt: string | null;
  settledBy: string | null;
  settledAt: string | null;
  failedBy: string | null;
  failedAt: string | null;
  ledgerEntryId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Raw grant row returned inside admin_get_fiat_forwarding_run_detail. */
export interface FiatForwardingGrantRow {
  id: string;
  run_id: string;
  fund_id: string;
  charity_id: string;
  charity_name?: string;
  fund_status?: CharityFiatFundStatus;
  period_label: string;
  currency: string;
  cleared_contributions_cents: number;
  fees_cents: number;
  dispute_holds_cents: number;
  net_grant_cents: number;
  donation_count: number;
  status: FiatDisbursementStatus;
  payment_method: FiatForwardingPaymentMethod | null;
  payment_reference: string | null;
  failure_reason: string | null;
  notes: string | null;
  approved_by: string | null;
  approved_at: string | null;
  sent_by: string | null;
  sent_at: string | null;
  settled_by: string | null;
  settled_at: string | null;
  failed_by: string | null;
  failed_at: string | null;
  ledger_entry_id: string | null;
  created_at: string;
  updated_at: string;
}

/** Immutable audit entry for a forwarding grant state transition. */
export interface FiatForwardingAuditEntry {
  id: string;
  grantId: string;
  runId: string;
  charityId: string;
  fromStatus: FiatDisbursementStatus | null;
  toStatus: FiatDisbursementStatus;
  actorId: string | null;
  paymentMethod: FiatForwardingPaymentMethod | null;
  paymentReference: string | null;
  note: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/** Raw audit entry row returned inside admin_get_fiat_forwarding_run_detail. */
export interface FiatForwardingAuditEntryRow {
  id: string;
  grant_id: string;
  run_id: string;
  charity_id: string;
  from_status: FiatDisbursementStatus | null;
  to_status: FiatDisbursementStatus;
  actor_id: string | null;
  payment_method: FiatForwardingPaymentMethod | null;
  payment_reference: string | null;
  note: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

/** Full detail payload for a single monthly forwarding run. */
export interface FiatForwardingRunDetail {
  run: {
    id: string;
    periodLabel: string;
    periodStart: string;
    periodEnd: string;
    status: FiatForwardingRunStatus;
    ppaRulesSnapshot: PpaForwardingRules;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
  };
  grants: FiatForwardingGrant[];
  auditLog: FiatForwardingAuditEntry[];
}

/** Input payload for creating a monthly forwarding run. */
export interface CreateFiatForwardingRunInput {
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  charityIds?: string[];
  feesByCharityCents?: Record<string, number>;
  notes?: string;
}

/** Result returned by admin_create_fiat_forwarding_run. */
export interface CreateFiatForwardingRunResult {
  runId: string;
  periodLabel: string;
  grantsCount: number;
  totalNetGrantCents: number;
  ppaRulesSnapshot: PpaForwardingRules;
}

/** Input payload for transitioning a grant through the state machine. */
export interface TransitionFiatForwardingGrantInput {
  grantId: string;
  toStatus: FiatDisbursementStatus;
  paymentMethod?: FiatForwardingPaymentMethod;
  paymentReference?: string;
  note?: string;
}

/** Charity-facing view of a monthly fiat forwarding grant (CharityPortal). */
export interface CharityFiatForwardingGrant {
  id: string;
  runId: string;
  periodLabel: string;
  currency: string;
  clearedContributionsCents: number;
  feesCents: number;
  disputeHoldsCents: number;
  netGrantCents: number;
  donationCount: number;
  status: FiatDisbursementStatus;
  paymentMethod: FiatForwardingPaymentMethod | null;
  paymentReference: string | null;
  failureReason: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  settledAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
