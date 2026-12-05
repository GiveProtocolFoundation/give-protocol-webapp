import { supabase } from "@/lib/supabase";
import type {
  CharityFiatBalance,
  CharityFiatBalanceRow,
  CharityFiatForwardingGrant,
  CharityFiatLedgerEntry,
  CharityFiatLedgerEntryRow,
  CreateFiatForwardingRunInput,
  CreateFiatForwardingRunResult,
  FiatDisbursementStatus,
  FiatForwardingAuditEntry,
  FiatForwardingAuditEntryRow,
  FiatForwardingGrant,
  FiatForwardingGrantRow,
  FiatForwardingPaymentMethod,
  FiatForwardingPreviewItem,
  FiatForwardingPreviewRow,
  FiatForwardingRunDetail,
  FiatForwardingRunSummary,
  FiatForwardingRunSummaryRow,
  FiatLedgerEntryType,
  PpaForwardingRules,
  PpaForwardingRulesRow,
  TransitionFiatForwardingGrantInput,
} from "@/types/adminFiatForwarding";
import { Logger } from "@/utils/logger";

/** Maps raw PPA §6.4 rules JSONB to camelCase. */
function mapPpaRules(row: PpaForwardingRulesRow): PpaForwardingRules {
  return {
    minGrantCents: Number(row.min_grant_cents ?? 1000),
    holdingPeriodDays: Number(row.holding_period_days ?? 14),
    typicalDisbursementMinDays: Number(row.typical_disbursement_min_days ?? 15),
    typicalDisbursementMaxDays: Number(row.typical_disbursement_max_days ?? 45),
    allowedCurrencies: Array.isArray(row.allowed_currencies)
      ? row.allowed_currencies
      : ["USD"],
    currencyPolicy: "USD_ONLY",
  };
}

/** Maps a raw charity fiat balance row from admin_get_charity_fiat_balances. */
function mapBalanceRow(row: CharityFiatBalanceRow): CharityFiatBalance {
  return {
    fundId: row.fund_id,
    charityId: row.charity_id,
    charityProfileId: row.charity_profile_id,
    charityName: row.charity_name,
    fundStatus: row.fund_status,
    cfiaAcceptanceId: row.cfia_acceptance_id,
    currency: row.currency,
    totalContributionsCents: Number(row.total_contributions_cents ?? 0),
    totalFeesCents: Number(row.total_fees_cents ?? 0),
    totalRefundsCents: Number(row.total_refunds_cents ?? 0),
    heldDisputesCents: Number(row.held_disputes_cents ?? 0),
    grantedCents: Number(row.granted_cents ?? 0),
    pendingCents: Number(row.pending_cents ?? 0),
    availableCents: Number(row.available_cents ?? 0),
    netLedgerBalanceCents: Number(row.net_ledger_balance_cents ?? 0),
    entryCount: Number(row.entry_count ?? 0),
    activatedAt: row.activated_at,
  };
}

/** Maps a raw append-only ledger entry row. */
function mapLedgerRow(row: CharityFiatLedgerEntryRow): CharityFiatLedgerEntry {
  return {
    id: row.id,
    fundId: row.fund_id,
    charityId: row.charity_id,
    entryType: row.entry_type,
    amountCents: Number(row.amount_cents ?? 0),
    currency: row.currency,
    donationId: row.donation_id,
    refundId: row.refund_id,
    disputeId: row.dispute_id,
    disbursementHoldId: row.disbursement_hold_id,
    externalReference: row.external_reference,
    note: row.note,
    metadata: row.metadata ?? {},
    occurredAt: row.occurred_at,
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
  };
}

/** Maps a raw preview row from admin_preview_fiat_forwarding_run. */
function mapPreviewRow(
  row: FiatForwardingPreviewRow,
): FiatForwardingPreviewItem {
  return {
    charityId: row.charity_id,
    charityName: row.charity_name,
    fundId: row.fund_id,
    fundStatus: row.fund_status,
    currency: row.currency,
    eligibleDonationCount: Number(row.eligible_donation_count ?? 0),
    clearedContributionsCents: Number(row.cleared_contributions_cents ?? 0),
    activeDisputeHoldsCents: Number(row.active_dispute_holds_cents ?? 0),
    netEligibleCents: Number(row.net_eligible_cents ?? 0),
    meetsMinimum: Boolean(row.meets_minimum),
    holdingCutoffAt: row.holding_cutoff_at,
    minGrantCents: Number(row.min_grant_cents ?? 1000),
  };
}

/** Maps a raw forwarding run summary row. */
function mapRunSummaryRow(
  row: FiatForwardingRunSummaryRow,
): FiatForwardingRunSummary {
  return {
    id: row.id,
    periodLabel: row.period_label,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    status: row.status,
    ppaRulesSnapshot: mapPpaRules(row.ppa_rules_snapshot),
    notes: row.notes,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    grantCount: Number(row.grant_count ?? 0),
    pendingCount: Number(row.pending_count ?? 0),
    approvedCount: Number(row.approved_count ?? 0),
    sentCount: Number(row.sent_count ?? 0),
    settledCount: Number(row.settled_count ?? 0),
    failedCount: Number(row.failed_count ?? 0),
    totalClearedCents: Number(row.total_cleared_cents ?? 0),
    totalFeesCents: Number(row.total_fees_cents ?? 0),
    totalNetGrantCents: Number(row.total_net_grant_cents ?? 0),
  };
}

/** Maps a raw forwarding grant row. */
function mapGrantRow(row: FiatForwardingGrantRow): FiatForwardingGrant {
  return {
    id: row.id,
    runId: row.run_id,
    fundId: row.fund_id,
    charityId: row.charity_id,
    charityName: row.charity_name ?? `Charity ${row.charity_id.slice(0, 8)}`,
    fundStatus: row.fund_status ?? "inactive",
    periodLabel: row.period_label,
    currency: row.currency,
    clearedContributionsCents: Number(row.cleared_contributions_cents ?? 0),
    feesCents: Number(row.fees_cents ?? 0),
    disputeHoldsCents: Number(row.dispute_holds_cents ?? 0),
    netGrantCents: Number(row.net_grant_cents ?? 0),
    donationCount: Number(row.donation_count ?? 0),
    status: row.status,
    paymentMethod: row.payment_method,
    paymentReference: row.payment_reference,
    failureReason: row.failure_reason,
    notes: row.notes,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    sentBy: row.sent_by,
    sentAt: row.sent_at,
    settledBy: row.settled_by,
    settledAt: row.settled_at,
    failedBy: row.failed_by,
    failedAt: row.failed_at,
    ledgerEntryId: row.ledger_entry_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Maps a raw audit entry row. */
function mapAuditRow(
  row: FiatForwardingAuditEntryRow,
): FiatForwardingAuditEntry {
  return {
    id: row.id,
    grantId: row.grant_id,
    runId: row.run_id,
    charityId: row.charity_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    actorId: row.actor_id,
    paymentMethod: row.payment_method,
    paymentReference: row.payment_reference,
    note: row.note,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

/**
 * Fetches derived per-charity fiat balances from the GIV-1053 append-only ledger.
 *
 * @param charityId - Optional charity profile ID filter
 * @returns List of derived per-charity fiat fund balances
 */
export async function getCharityFiatBalances(
  charityId?: string,
): Promise<CharityFiatBalance[]> {
  const { data, error } = await supabase.rpc(
    "admin_get_charity_fiat_balances",
    {
      p_charity_id: charityId ?? null,
    },
  );

  if (error) {
    Logger.error("Error fetching charity fiat balances", { error, charityId });
    throw new Error(`admin_get_charity_fiat_balances failed: ${error.message}`);
  }

  return ((data || []) as CharityFiatBalanceRow[]).map(mapBalanceRow);
}

/**
 * Fetches paginated append-only fiat ledger entries (GIV-1053).
 *
 * @param params - Optional charityId, entryType, limit, offset
 * @returns Paginated ledger entries and total count
 */
export async function listCharityFiatLedger(params?: {
  charityId?: string;
  entryType?: FiatLedgerEntryType;
  limit?: number;
  offset?: number;
}): Promise<{ entries: CharityFiatLedgerEntry[]; totalCount: number }> {
  const { data, error } = await supabase.rpc("admin_list_charity_fiat_ledger", {
    p_charity_id: params?.charityId ?? null,
    p_entry_type: params?.entryType ?? null,
    p_limit: params?.limit ?? 50,
    p_offset: params?.offset ?? 0,
  });

  if (error) {
    Logger.error("Error listing charity fiat ledger", { error, params });
    throw new Error(`admin_list_charity_fiat_ledger failed: ${error.message}`);
  }

  const rows = (data || []) as CharityFiatLedgerEntryRow[];
  const totalCount =
    rows.length > 0 ? Number(rows[0].total_count ?? rows.length) : 0;
  return { entries: rows.map(mapLedgerRow), totalCount };
}

/**
 * Fetches active configurable PPA §6.4 forwarding rules.
 *
 * @returns Current PPA §6.4 rules
 */
export async function getPpaForwardingRules(): Promise<PpaForwardingRules> {
  const { data, error } = await supabase.rpc("admin_get_fiat_forwarding_rules");

  if (error) {
    Logger.error("Error fetching PPA §6.4 forwarding rules", { error });
    throw new Error(`admin_get_fiat_forwarding_rules failed: ${error.message}`);
  }

  return mapPpaRules((data || {}) as PpaForwardingRulesRow);
}

/**
 * Updates configurable PPA §6.4 forwarding rules (USD-only enforced server-side).
 *
 * @param rules - Updated rule thresholds
 * @returns Persisted PPA §6.4 rules
 */
export async function updatePpaForwardingRules(rules: {
  minGrantCents: number;
  holdingPeriodDays: number;
  typicalDisbursementMinDays: number;
  typicalDisbursementMaxDays: number;
}): Promise<PpaForwardingRules> {
  const { data, error } = await supabase.rpc(
    "admin_update_fiat_forwarding_rules",
    {
      p_min_grant_cents: rules.minGrantCents,
      p_holding_period_days: rules.holdingPeriodDays,
      p_typical_disbursement_min_days: rules.typicalDisbursementMinDays,
      p_typical_disbursement_max_days: rules.typicalDisbursementMaxDays,
    },
  );

  if (error) {
    Logger.error("Error updating PPA §6.4 forwarding rules", { error, rules });
    throw new Error(
      `admin_update_fiat_forwarding_rules failed: ${error.message}`,
    );
  }

  return mapPpaRules((data || {}) as PpaForwardingRulesRow);
}

/**
 * Previews eligible charities and cleared USD contributions for a monthly forwarding run.
 *
 * @param periodEnd - Optional cutoff timestamp (defaults to now on server)
 * @returns Per-charity eligibility preview rows
 */
export async function previewFiatForwardingRun(
  periodEnd?: string,
): Promise<FiatForwardingPreviewItem[]> {
  const { data, error } = await supabase.rpc(
    "admin_preview_fiat_forwarding_run",
    {
      p_period_end: periodEnd ?? new Date().toISOString(),
    },
  );

  if (error) {
    Logger.error("Error previewing fiat forwarding run", { error, periodEnd });
    throw new Error(
      `admin_preview_fiat_forwarding_run failed: ${error.message}`,
    );
  }

  return ((data || []) as FiatForwardingPreviewRow[]).map(mapPreviewRow);
}

/**
 * Creates a new monthly fiat forwarding run and its initial pending per-charity grants.
 *
 * @param input - Period metadata, optional charity subset, per-charity fees, notes
 * @returns Summary of the created run
 */
export async function createFiatForwardingRun(
  input: CreateFiatForwardingRunInput,
): Promise<CreateFiatForwardingRunResult> {
  const { data, error } = await supabase.rpc(
    "admin_create_fiat_forwarding_run",
    {
      p_period_label: input.periodLabel,
      p_period_start: input.periodStart,
      p_period_end: input.periodEnd,
      p_charity_ids: input.charityIds ?? null,
      p_fees_by_charity: input.feesByCharityCents ?? {},
      p_notes: input.notes ?? null,
    },
  );

  if (error) {
    Logger.error("Error creating fiat forwarding run", { error, input });
    throw new Error(
      `admin_create_fiat_forwarding_run failed: ${error.message}`,
    );
  }

  const payload = data as {
    run_id: string;
    period_label: string;
    grants_count: number;
    total_net_grant_cents: number;
    ppa_rules_snapshot: PpaForwardingRulesRow;
  };

  return {
    runId: payload.run_id,
    periodLabel: payload.period_label,
    grantsCount: Number(payload.grants_count ?? 0),
    totalNetGrantCents: Number(payload.total_net_grant_cents ?? 0),
    ppaRulesSnapshot: mapPpaRules(payload.ppa_rules_snapshot),
  };
}

/**
 * Lists monthly fiat forwarding batch runs with aggregate grant counts and totals.
 *
 * @param limit - Page size
 * @param offset - Pagination offset
 * @returns Paginated run summaries and total count
 */
export async function listFiatForwardingRuns(
  limit = 25,
  offset = 0,
): Promise<{ runs: FiatForwardingRunSummary[]; totalCount: number }> {
  const { data, error } = await supabase.rpc(
    "admin_list_fiat_forwarding_runs",
    {
      p_limit: limit,
      p_offset: offset,
    },
  );

  if (error) {
    Logger.error("Error listing fiat forwarding runs", {
      error,
      limit,
      offset,
    });
    throw new Error(`admin_list_fiat_forwarding_runs failed: ${error.message}`);
  }

  const rows = (data || []) as FiatForwardingRunSummaryRow[];
  const totalCount =
    rows.length > 0 ? Number(rows[0].total_count ?? rows.length) : 0;
  return { runs: rows.map(mapRunSummaryRow), totalCount };
}

/**
 * Fetches full detail for a single monthly forwarding run, including grants and audit log.
 *
 * @param runId - Forwarding run UUID
 * @returns Run metadata, grants, and immutable audit trail
 */
export async function getFiatForwardingRunDetail(
  runId: string,
): Promise<FiatForwardingRunDetail> {
  const { data, error } = await supabase.rpc(
    "admin_get_fiat_forwarding_run_detail",
    {
      p_run_id: runId,
    },
  );

  if (error) {
    Logger.error("Error fetching fiat forwarding run detail", { error, runId });
    throw new Error(
      `admin_get_fiat_forwarding_run_detail failed: ${error.message}`,
    );
  }

  const payload = data as {
    run: {
      id: string;
      period_label: string;
      period_start: string;
      period_end: string;
      status: FiatForwardingRunSummary["status"];
      ppa_rules_snapshot: PpaForwardingRulesRow;
      notes: string | null;
      created_at: string;
      updated_at: string;
    };
    grants: FiatForwardingGrantRow[];
    audit_log: FiatForwardingAuditEntryRow[];
  };

  return {
    run: {
      id: payload.run.id,
      periodLabel: payload.run.period_label,
      periodStart: payload.run.period_start,
      periodEnd: payload.run.period_end,
      status: payload.run.status,
      ppaRulesSnapshot: mapPpaRules(payload.run.ppa_rules_snapshot),
      notes: payload.run.notes,
      createdAt: payload.run.created_at,
      updatedAt: payload.run.updated_at,
    },
    grants: (payload.grants || []).map(mapGrantRow),
    auditLog: (payload.audit_log || []).map(mapAuditRow),
  };
}

/**
 * Transitions a forwarding grant along pending -> approved -> sent -> settled | failed.
 *
 * @param input - Grant ID, target status, and optional ACH/wire method, reference, and note
 * @returns Updated forwarding grant record
 */
export async function transitionFiatForwardingGrant(
  input: TransitionFiatForwardingGrantInput,
): Promise<FiatForwardingGrant> {
  const { data, error } = await supabase.rpc(
    "admin_transition_fiat_forwarding_grant",
    {
      p_grant_id: input.grantId,
      p_to_status: input.toStatus,
      p_payment_method: input.paymentMethod ?? null,
      p_payment_reference: input.paymentReference ?? null,
      p_note: input.note ?? null,
    },
  );

  if (error) {
    Logger.error("Error transitioning fiat forwarding grant", { error, input });
    throw new Error(
      `admin_transition_fiat_forwarding_grant failed: ${error.message}`,
    );
  }

  return mapGrantRow(data as FiatForwardingGrantRow);
}

/**
 * Fetches charity-facing monthly fiat forwarding grants for CharityPortal.
 *
 * @param charityId - Charity profiles.id UUID
 * @returns Array of forwarding grants visible to the charity
 */
export async function getCharityFiatForwardingGrants(
  charityId: string,
): Promise<CharityFiatForwardingGrant[]> {
  const { data, error } = await supabase.rpc(
    "get_charity_fiat_forwarding_grants",
    {
      p_charity_id: charityId,
    },
  );

  if (error) {
    Logger.warn("Error fetching charity fiat forwarding grants", {
      error,
      charityId,
    });
    return [];
  }

  const rows = (data || []) as Array<{
    id: string;
    run_id: string;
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
    approved_at: string | null;
    sent_at: string | null;
    settled_at: string | null;
    failed_at: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    runId: row.run_id,
    periodLabel: row.period_label,
    currency: row.currency,
    clearedContributionsCents: Number(row.cleared_contributions_cents ?? 0),
    feesCents: Number(row.fees_cents ?? 0),
    disputeHoldsCents: Number(row.dispute_holds_cents ?? 0),
    netGrantCents: Number(row.net_grant_cents ?? 0),
    donationCount: Number(row.donation_count ?? 0),
    status: row.status,
    paymentMethod: row.payment_method,
    paymentReference: row.payment_reference,
    failureReason: row.failure_reason,
    approvedAt: row.approved_at,
    sentAt: row.sent_at,
    settledAt: row.settled_at,
    failedAt: row.failed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/**
 * Formats an integer USD cent amount as a currency string (e.g. 1250 -> "$12.50").
 *
 * @param cents - Amount in integer cents
 * @returns Formatted USD string
 */
export function formatUsdCents(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format((cents || 0) / 100);
}
