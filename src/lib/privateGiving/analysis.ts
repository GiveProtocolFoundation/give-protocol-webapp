/**
 * Totals, search and possible duplicates. All of it runs in the browser on
 * decrypted records; the server never sees any of it.
 * @module lib/privateGiving/analysis
 */

import type { GiftRecordV1, StoredGiftRecord } from "./recordSchema";

/** Sum of the gifts in one currency */
export interface CurrencyTotal {
  currency: string;
  amountMinor: number;
  deductibleMinor: number;
  count: number;
}

/**
 * The key that two records share when they may be the same gift
 * @param record - Record fields
 * @returns The key, or null when charity, date or amount is missing
 */
function duplicateKey(record: GiftRecordV1): string | null {
  const charity =
    (record.charity_tax_id
      ? `${record.charity_country ?? ""}:${record.charity_tax_id.toUpperCase().replace(/[\s-]+/g, "")}`
      : null) ??
    record.charity_name
      ?.toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  if (!charity || !record.donated_at || record.amount_minor == null) {
    return null;
  }
  return [charity, record.donated_at, record.amount_minor].join("|");
}

/**
 * Ids of records that share charity, date and amount with another record.
 * They are flagged, never blocked: one receipt may hold several real gifts.
 * @param records - Decrypted records
 * @returns Ids of possible duplicates
 */
export function findPossibleDuplicates(
  records: StoredGiftRecord[],
): Set<string> {
  const byKey = new Map<string, string[]>();
  for (const record of records) {
    const key = duplicateKey(record.data);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), record.id]);
  }
  const ids = new Set<string>();
  for (const group of byKey.values()) {
    if (group.length > 1) group.forEach((id) => ids.add(id));
  }
  return ids;
}

/**
 * Whether a record being entered matches one already saved
 * @param candidate - Fields in the form
 * @param records - Saved records
 * @param excludeId - The record being edited, if any
 * @returns True when another record has the same charity, date and amount
 */
export function matchesExisting(
  candidate: GiftRecordV1,
  records: StoredGiftRecord[],
  excludeId?: string,
): boolean {
  const key = duplicateKey(candidate);
  if (!key) return false;
  return records.some(
    (record) => record.id !== excludeId && duplicateKey(record.data) === key,
  );
}

/**
 * Years that have gifts, newest first
 * @param records - Decrypted records
 * @returns Four-digit years
 */
export function giftYears(records: StoredGiftRecord[]): string[] {
  const years = new Set<string>();
  for (const record of records) {
    if (record.data.donated_at) years.add(record.data.donated_at.slice(0, 4));
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

/**
 * Keep the records of one year that match a search
 * @param records - Decrypted records
 * @param year - Four-digit year, "undated", or "" for all
 * @param query - Text to look for
 * @returns Matching records, newest gift first, undated last
 */
export function filterRecords(
  records: StoredGiftRecord[],
  year: string,
  query: string,
): StoredGiftRecord[] {
  const needle = query.trim().toLowerCase();
  return records
    .filter((record) => {
      const date = record.data.donated_at;
      if (year === "undated" && date) return false;
      if (year && year !== "undated" && !date?.startsWith(year)) return false;
      if (!needle) return true;
      const {
        charity_name,
        charity_country,
        charity_tax_id,
        vendor_platform,
        notes,
        external_receipt_ref,
      } = record.data;
      return [
        charity_name,
        charity_country,
        charity_tax_id,
        vendor_platform,
        notes,
        external_receipt_ref,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    })
    .sort((a, b) => {
      const da = a.data.donated_at ?? "";
      const db = b.data.donated_at ?? "";
      if (da === db) return b.created_at.localeCompare(a.created_at);
      if (!da) return 1;
      if (!db) return -1;
      return db.localeCompare(da);
    });
}

/**
 * Sum the records by currency. Records without an amount or currency are
 * counted in `missingAmount` and left out of the sums.
 * @param records - Records to sum
 * @returns One total per currency, and how many records had no amount
 */
export function totalsByCurrency(records: StoredGiftRecord[]): {
  totals: CurrencyTotal[];
  missingAmount: number;
} {
  const map = new Map<string, CurrencyTotal>();
  let missingAmount = 0;
  for (const { data } of records) {
    if (data.amount_minor == null || !data.currency) {
      missingAmount += 1;
      continue;
    }
    const total = map.get(data.currency) ?? {
      currency: data.currency,
      amountMinor: 0,
      deductibleMinor: 0,
      count: 0,
    };
    total.amountMinor += data.amount_minor;
    total.deductibleMinor += data.deductible_amount_minor ?? 0;
    total.count += 1;
    map.set(data.currency, total);
  }
  return {
    totals: [...map.values()].sort((a, b) => b.amountMinor - a.amountMinor),
    missingAmount,
  };
}

/**
 * How many records were added after the last backup
 * @param records - Decrypted records
 * @param lastBackupAt - Time of the last backup, or null
 * @returns Number of records not in the last backup
 */
export function recordsSinceBackup(
  records: StoredGiftRecord[],
  lastBackupAt: string | null,
): number {
  if (!lastBackupAt) return records.length;
  const cutoff = Date.parse(lastBackupAt);
  return records.filter((record) => Date.parse(record.updated_at) > cutoff)
    .length;
}

/**
 * Whether to show the backup banner: after the first records, when records
 * changed since the last backup, and each January for the year that closed
 * @param recordCount - Number of records
 * @param lastBackupAt - Time of the last backup, or null
 * @param changedSince - Records added or changed since then
 * @param now - Current time
 * @returns Why to show the banner, or null
 */
export function backupPromptReason(
  recordCount: number,
  lastBackupAt: string | null,
  changedSince: number,
  now: Date = new Date(),
): "first" | "yearly" | "changed" | null {
  if (recordCount === 0) return null;
  if (!lastBackupAt) return "first";
  const last = new Date(lastBackupAt);
  if (now.getMonth() === 0 && last.getFullYear() < now.getFullYear()) {
    return "yearly";
  }
  return changedSince > 0 ? "changed" : null;
}
