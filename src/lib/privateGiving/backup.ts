/**
 * Backups of private giving records.
 *
 * The backup is one JSON file in a documented, versioned format
 * (docs/private-giving-backup-format.md). It is made in the browser and is
 * deliberately NOT encrypted: it exists for when the recovery code is lost, so
 * it must open without it. Anyone who gets the file can read it.
 * @module lib/privateGiving/backup
 */

import { PrivateGivingError } from "./errors";
import {
  formatTaxId,
  formatMinorForInput,
  isUuid,
  parseGiftRecord,
  RECORD_SCHEMA_VERSION,
  type GiftRecordV1,
  type StoredGiftRecord,
} from "./recordSchema";

export const BACKUP_FORMAT = "give-protocol-private-giving-backup";
export const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
const MAX_RECORDS = 20_000;

/** The backup file, version 1 */
export interface BackupFileV1 {
  format: typeof BACKUP_FORMAT;
  backup_version: 1;
  exported_at: string;
  record_schema_version: number;
  notice: string;
  records: Array<{
    id: string;
    created_at: string;
    updated_at: string;
    data: GiftRecordV1;
  }>;
}

/** A backup that was read and checked */
export interface ParsedBackup {
  exportedAt: string | null;
  records: StoredGiftRecord[];
  /** Entries left out because they were not valid */
  invalid: number;
}

const NOTICE =
  "This file is not encrypted. Anyone who has it can read every record in it. Keep it somewhere safe.";

/**
 * Build the backup file
 * @param records - Decrypted records
 * @param now - Time of the backup
 * @returns The file contents
 */
export function buildBackupJson(
  records: StoredGiftRecord[],
  now: Date = new Date(),
): string {
  const file: BackupFileV1 = {
    format: BACKUP_FORMAT,
    backup_version: BACKUP_VERSION,
    exported_at: now.toISOString(),
    record_schema_version: RECORD_SCHEMA_VERSION,
    notice: NOTICE,
    records: records.map((record) => ({
      id: record.id,
      created_at: record.created_at,
      updated_at: record.updated_at,
      data: record.data,
    })),
  };
  return JSON.stringify(file, null, 2);
}

/**
 * Whether text is an ISO timestamp
 * @param value - Value to check
 * @returns True for a parseable timestamp
 */
function isTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 40 &&
    !Number.isNaN(Date.parse(value))
  );
}

/**
 * Read and check a backup file
 * @param text - File contents
 * @returns The valid records and how many entries were left out
 * @throws PrivateGivingError backup_invalid when it is not a backup file
 */
export function parseBackupJson(text: string): ParsedBackup {
  if (text.length > MAX_BACKUP_BYTES) {
    throw new PrivateGivingError("file_too_large");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new PrivateGivingError("backup_invalid");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new PrivateGivingError("backup_invalid");
  }
  const file = raw as Record<string, unknown>;
  if (
    file.format !== BACKUP_FORMAT ||
    file.backup_version !== BACKUP_VERSION ||
    !Array.isArray(file.records) ||
    file.records.length > MAX_RECORDS
  ) {
    throw new PrivateGivingError("backup_invalid");
  }

  const records: StoredGiftRecord[] = [];
  const ids = new Set<string>();
  let invalid = 0;
  for (const entry of file.records as unknown[]) {
    if (!entry || typeof entry !== "object") {
      invalid += 1;
      continue;
    }
    const item = entry as Record<string, unknown>;
    const { record, errors } = parseGiftRecord(item.data);
    if (!isUuid(item.id) || !record || errors.length > 0) {
      invalid += 1;
      continue;
    }
    const id = item.id.toLowerCase();
    if (ids.has(id)) continue; // Same record twice in one file
    ids.add(id);
    const createdAt = isTimestamp(item.created_at)
      ? new Date(item.created_at).toISOString()
      : new Date().toISOString();
    const updatedAt = isTimestamp(item.updated_at)
      ? new Date(item.updated_at).toISOString()
      : createdAt;
    records.push({
      id,
      created_at: createdAt,
      updated_at: updatedAt,
      data: record,
    });
  }
  return {
    exportedAt: isTimestamp(file.exported_at) ? file.exported_at : null,
    records,
    invalid,
  };
}

export const CSV_COLUMNS = [
  "id",
  "donated_at",
  "charity_name",
  "charity_country",
  "charity_tax_id",
  "amount",
  "deductible_amount",
  "currency",
  "goods_or_services_provided",
  "is_recurring",
  "vendor_platform",
  "external_receipt_ref",
  "registry_name",
  "registry_on_list",
  "registry_list_date",
  "notes",
  "created_at",
  "updated_at",
] as const;

/**
 * Quote a CSV cell, and keep spreadsheets from running it as a formula
 * @param value - Cell value
 * @returns The escaped cell
 */
function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Build a CSV copy of the records, for the donor's own use
 * @param records - Decrypted records
 * @returns CSV text with a header row
 */
export function buildCsv(records: StoredGiftRecord[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const { id, created_at, updated_at, data } of records) {
    const cells = [
      id,
      data.donated_at,
      data.charity_name,
      data.charity_country,
      formatTaxId(data.charity_tax_id, data.charity_country),
      data.amount_minor != null ? formatMinorForInput(data.amount_minor) : null,
      data.deductible_amount_minor != null
        ? formatMinorForInput(data.deductible_amount_minor)
        : null,
      data.currency,
      data.goods_or_services_provided,
      data.is_recurring,
      data.vendor_platform,
      data.external_receipt_ref,
      data.registry_lookup_result?.registry_name,
      data.registry_lookup_result?.on_list,
      data.registry_lookup_result?.list_date,
      data.notes,
      created_at,
      updated_at,
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  // BOM so spreadsheet programs read UTF-8 names correctly
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/**
 * Offer text to the donor as a file download
 * @param contents - File contents
 * @param fileName - Name to save as
 * @param mimeType - MIME type
 */
export function downloadTextFile(
  contents: string,
  fileName: string,
  mimeType: string,
): void {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * A file name with today's date
 * @param base - Name without extension
 * @param extension - Extension without dot
 * @param now - Date to use
 * @returns For example "give-protocol-private-giving-2027-01-15.json"
 */
export function datedFileName(
  base: string,
  extension: string,
  now: Date = new Date(),
): string {
  return `${base}-${now.toISOString().slice(0, 10)}.${extension}`;
}
