/**
 * Browser-only adapter merging decrypted private giving records into the
 * donor's unified Give Dashboard Contributions table and CSV export.
 *
 * All merging, filtering, and export happen strictly in browser memory. Private
 * records never feed attestations, SBTs, reputation, public totals, admin views,
 * or Give Protocol receipts.
 * @module lib/privateGiving/dashboardAdapter
 */

import type { Transaction } from "@/types/contribution";
import { formatTaxId, type StoredGiftRecord } from "./recordSchema";

/** Transaction purpose value identifying an outside self-recorded gift */
export const PRIVATE_RECORD_PURPOSE = "Private Record";

/** Filter option selecting all non-private Give Protocol contributions */
export const FILTER_GIVE_PROTOCOL_ALL = "give_protocol";

/** Filter option selecting Give Protocol monetary donations (crypto + card) */
export const FILTER_GIVE_PROTOCOL_DONATIONS = "give_protocol_donations";

/**
 * Convert a decrypted private giving record into a dashboard Transaction row
 * @param record - Decrypted stored gift record
 * @returns Browser-only Transaction with explicit private_record provenance
 */
export function mapPrivateRecordToTransaction(
  record: StoredGiftRecord,
): Transaction {
  const gift = record.data;
  const hasAmount =
    gift.amount_minor !== null && gift.amount_minor !== undefined;
  const majorAmount = hasAmount ? (gift.amount_minor as number) / 100 : 0;
  const hasDeductible =
    gift.deductible_amount_minor !== null &&
    gift.deductible_amount_minor !== undefined;
  const deductibleAmount = hasDeductible
    ? (gift.deductible_amount_minor as number) / 100
    : undefined;
  const undated = !gift.donated_at;
  const timestamp = gift.donated_at || record.created_at;
  const formattedTaxId = formatTaxId(gift.charity_tax_id, gift.charity_country);

  return {
    id: `private-${record.id}`,
    amount: majorAmount,
    cryptoType: gift.currency ?? "USD",
    fiatValue: majorAmount,
    timestamp,
    status: "completed",
    purpose: PRIVATE_RECORD_PURPOSE,
    metadata: {
      organization: gift.charity_name ?? undefined,
      category: PRIVATE_RECORD_PURPOSE,
      description: gift.notes ?? undefined,
      isPrivateRecord: true,
      hasAmount,
      undated,
      source: "private_record",
      verificationStatus: "self_recorded",
      currency: gift.currency ?? undefined,
      deductibleAmount,
      charityCountry: gift.charity_country ?? undefined,
      charityTaxId: formattedTaxId || undefined,
      vendorPlatform: gift.vendor_platform ?? undefined,
      externalReceiptRef: gift.external_receipt_ref ?? undefined,
    },
  };
}

/**
 * Merge attested Give Protocol contributions with decrypted private records in
 * browser memory, sorted newest-first when private records are present
 * @param giveProtocol - Attested Give Protocol contributions
 * @param privateRecords - Decrypted private giving records (empty when locked)
 * @returns Combined list for the Contributions table and CSV export
 */
export function mergeDashboardContributions(
  giveProtocol: Transaction[],
  privateRecords: StoredGiftRecord[],
): Transaction[] {
  if (privateRecords.length === 0) {
    return giveProtocol;
  }
  const mappedPrivate = privateRecords.map(mapPrivateRecordToTransaction);
  return [...giveProtocol, ...mappedPrivate].sort(
    (first, second) =>
      new Date(second.timestamp).getTime() -
      new Date(first.timestamp).getTime(),
  );
}

/**
 * Check whether a contribution matches the selected dashboard type filter
 * @param contribution - Unified contribution row
 * @param selectedType - Selected dropdown filter value
 * @returns True when the row belongs in the active view/export
 */
export function matchesContributionTypeFilter(
  contribution: Transaction,
  selectedType: string,
): boolean {
  if (selectedType === "all") {
    return true;
  }
  const isPrivate = Boolean(contribution.metadata?.isPrivateRecord);
  if (selectedType === FILTER_GIVE_PROTOCOL_ALL) {
    return !isPrivate;
  }
  if (selectedType === FILTER_GIVE_PROTOCOL_DONATIONS) {
    return (
      !isPrivate &&
      (contribution.purpose === "Donation" ||
        contribution.purpose === "Fiat Donation")
    );
  }
  return contribution.purpose === selectedType;
}

/**
 * Check whether a contribution falls within an optional YYYY-MM-DD date range.
 * Undated private records appear when no date filter is set, and are excluded
 * when a specific date window is active.
 * @param contribution - Unified contribution row
 * @param dateFrom - Inclusive start date (YYYY-MM-DD) or empty string
 * @param dateTo - Inclusive end date (YYYY-MM-DD) or empty string
 * @returns True when within range
 */
export function matchesContributionDateRange(
  contribution: Transaction,
  dateFrom: string,
  dateTo: string,
): boolean {
  if (!dateFrom && !dateTo) {
    return true;
  }
  if (contribution.metadata?.undated) {
    return false;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(contribution.timestamp)) {
    if (dateFrom && contribution.timestamp < dateFrom) {
      return false;
    }
    return !dateTo || contribution.timestamp <= dateTo;
  }
  const timestamp = new Date(contribution.timestamp).getTime();
  if (dateFrom && timestamp < new Date(`${dateFrom}T00:00:00`).getTime()) {
    return false;
  }
  return !dateTo || timestamp <= new Date(`${dateTo}T23:59:59.999`).getTime();
}
