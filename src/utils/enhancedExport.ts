import { Transaction } from "@/types/contribution";
import {
  VolunteerTransactionTypes,
  type VolunteerTransactionType,
} from "@/types/volunteerTransaction";
import { formatDate } from "./date";
import { convertToCSV, downloadCSV } from "./csvHelpers";

/**
 * Enhanced export data structure that includes all transaction types
 */
export interface EnhancedExportData {
  // Common fields
  date: string;
  type: string;
  cryptoType: string;
  amount: string;
  purpose: string;
  transactionHash: string;
  fiatValue: string;
  transactionFee: string;
  senderAddress: string;
  recipientAddress: string;
  organization: string;
  verificationHash: string;
  blockNumber: string;

  // Volunteer-specific fields
  volunteerHours?: string;
  startTime?: string;
  endTime?: string;
  skills?: string;
  opportunity?: string;
  applicationText?: string;
  availability?: string;
  acceptanceDate?: string;
  acceptedBy?: string;
  endorsementText?: string;
  transactionInitiator?: string;
  relatedTransactionId?: string;
  description?: string;

  // Fiat donation fields
  paymentMethod?: string;
  cardLastFour?: string;
  disbursementStatus?: string;

  // Provenance & private giving record fields
  source?: string;
  verificationStatus?: string;
  currency?: string;
  deductibleAmount?: string;
  charityCountry?: string;
  charityTaxId?: string;
  vendorPlatform?: string;
  externalReceiptRef?: string;
}

/**
 * Prefix spreadsheet formula starters on untrusted receipt fields
 * @param value - Raw field value
 * @param shouldSanitize - True for outside receipt fields
 * @returns Safe string for CSV cells
 */
function sanitizeCsvFormula(value: unknown, shouldSanitize: boolean): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (shouldSanitize && /^[=+\-@\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

/**
 * Format amount and fiatValue columns for a private giving record
 * @param transaction - Private record transaction
 * @returns Formatted amount and fiatValue strings
 */
function formatPrivateAmountFields(transaction: Transaction): {
  amount: string;
  fiatValue: string;
} {
  if (transaction.metadata?.hasAmount === false) {
    return { amount: "", fiatValue: "" };
  }
  const fixed = transaction.amount.toFixed(2);
  const currency = transaction.cryptoType || "USD";
  const fiatValue = currency === "USD" ? `$${fixed}` : `${fixed} ${currency}`;
  return { amount: fixed, fiatValue };
}

/**
 * Helper function to format common transaction fields
 * @param transaction Transaction object
 * @returns Object with formatted common fields
 */
function formatCommonFields(transaction: Transaction) {
  const isPrivate = Boolean(transaction.metadata?.isPrivateRecord);
  const isUndated = Boolean(transaction.metadata?.undated);
  const privateAmounts = isPrivate
    ? formatPrivateAmountFields(transaction)
    : null;

  return {
    date: isUndated
      ? ""
      : isPrivate && /^\d{4}-\d{2}-\d{2}$/.test(transaction.timestamp)
        ? transaction.timestamp
        : formatDate(transaction.timestamp, !isPrivate),
    type: transaction.purpose || "Donation",
    cryptoType: transaction.cryptoType || "",
    amount: privateAmounts
      ? privateAmounts.amount
      : transaction.amount
        ? transaction.amount.toString()
        : "0",
    purpose: transaction.purpose || "Donation",
    transactionHash: transaction.hash || "",
    fiatValue: privateAmounts
      ? privateAmounts.fiatValue
      : transaction.fiatValue
        ? `$${transaction.fiatValue.toFixed(2)}`
        : "$0.00",
    transactionFee: transaction.fee ? transaction.fee.toString() : "0",
    senderAddress: transaction.from || "",
    recipientAddress: transaction.to || "",
  };
}

/**
 * Helper function to format metadata fields
 * @param metadata Transaction metadata object
 * @returns Object with formatted metadata fields
 */
function formatMetadataFields(metadata: Record<string, unknown>) {
  // The donor of a card gift typed the name that the charity exports.
  const isPrivate = Boolean(
    metadata.isPrivateRecord || metadata.isFiatDonation,
  );
  return {
    organization: sanitizeCsvFormula(metadata.organization || "", isPrivate),
    verificationHash: String(metadata.verificationHash || ""),
    blockNumber:
      typeof metadata.blockNumber === "number" ||
      typeof metadata.blockNumber === "string"
        ? String(metadata.blockNumber)
        : "",
    description: sanitizeCsvFormula(
      metadata.description || metadata.category || "",
      isPrivate,
    ),
  };
}

/**
 * Format provenance and outside-receipt columns for combined exports
 * @param transaction - Transaction being exported
 * @param metadata - Transaction metadata
 * @returns Provenance and optional private-record fields
 */
function formatProvenanceFields(
  transaction: Transaction,
  metadata: Record<string, unknown>,
) {
  const isPrivate = Boolean(metadata.isPrivateRecord);
  const deductible =
    typeof metadata.deductibleAmount === "number"
      ? metadata.deductibleAmount.toFixed(2)
      : "";
  const currency =
    typeof metadata.currency === "string"
      ? metadata.currency
      : transaction.cryptoType || "";

  return {
    source: isPrivate ? "private_record" : "give_protocol",
    verificationStatus: isPrivate ? "self_recorded" : "attested",
    currency,
    deductibleAmount: deductible,
    charityCountry:
      typeof metadata.charityCountry === "string"
        ? metadata.charityCountry
        : "",
    charityTaxId: sanitizeCsvFormula(metadata.charityTaxId, isPrivate),
    vendorPlatform: sanitizeCsvFormula(metadata.vendorPlatform, isPrivate),
    externalReceiptRef: sanitizeCsvFormula(
      metadata.externalReceiptRef,
      isPrivate,
    ),
  };
}

/**
 * Helper function to format fiat-specific fields from metadata
 * @param metadata Transaction metadata object
 * @returns Object with formatted fiat donation fields
 */
function formatFiatFields(metadata: Record<string, unknown>) {
  if (!metadata.isFiatDonation) {
    return {};
  }
  return {
    paymentMethod: metadata.paymentMethod || "",
    cardLastFour: metadata.cardLastFour || "",
    disbursementStatus: metadata.disbursementStatus || "",
  };
}

/**
 * Helper function to format volunteer-specific fields
 * @param metadata Transaction metadata object
 * @returns Object with formatted volunteer fields
 */
function formatVolunteerFields(metadata: Record<string, unknown>) {
  return {
    volunteerHours:
      typeof metadata.hours === "number" || typeof metadata.hours === "string"
        ? String(metadata.hours)
        : "",
    startTime: metadata.startTime || "",
    endTime: metadata.endTime || "",
    skills: Array.isArray(metadata.skills) ? metadata.skills.join("; ") : "",
    opportunity: metadata.opportunity || "",
    applicationText: metadata.applicationText || "",
    availability: metadata.availability || "",
    acceptanceDate: metadata.acceptanceDate || "",
    acceptedBy: metadata.acceptedBy || "",
    endorsementText: metadata.endorsementText || "",
    transactionInitiator: metadata.transactionInitiator || "",
    relatedTransactionId: metadata.relatedTransactionId || "",
  };
}

/**
 * Formats all transaction types for enhanced CSV export
 * @param transactions Array of transactions (donations and volunteer activities)
 * @returns Formatted data ready for CSV export with all fields
 */
export function formatTransactionsForEnhancedExport(
  transactions: Transaction[],
): EnhancedExportData[] {
  return transactions.map((transaction) => {
    const metadata = transaction.metadata || {};

    return {
      ...formatCommonFields(transaction),
      ...formatMetadataFields(metadata),
      ...formatVolunteerFields(metadata),
      ...formatFiatFields(metadata),
      ...formatProvenanceFields(transaction, metadata),
    };
  });
}

/**
 * Determines which fields to include based on transaction types present
 * @param transactions Array of transactions
 * @returns Object with field names as keys and whether to include them as values
 */
export function getFieldsToInclude(
  transactions: Transaction[],
): Record<string, boolean> {
  const hasVolunteerTransactions = transactions.some((t) =>
    Object.values(VolunteerTransactionTypes).includes(
      t.purpose as VolunteerTransactionType,
    ),
  );

  const hasDonations = transactions.some(
    (tx) =>
      tx.purpose === "Donation" ||
      (tx.amount && tx.amount > 0) ||
      Boolean(tx.metadata?.isPrivateRecord && tx.metadata?.hasAmount !== false),
  );

  const hasFiatDonations = transactions.some(
    (tx) => tx.purpose === "Fiat Donation",
  );

  const hasPrivateRecords = transactions.some((tx) =>
    Boolean(tx.metadata?.isPrivateRecord),
  );

  return {
    // Always include these
    date: true,
    type: true,
    source: hasPrivateRecords,
    verificationStatus: hasPrivateRecords,
    organization: true,
    charityCountry: hasPrivateRecords,
    charityTaxId: hasPrivateRecords,
    currency: hasPrivateRecords,
    deductibleAmount: hasPrivateRecords,
    vendorPlatform: hasPrivateRecords,
    externalReceiptRef: hasPrivateRecords,
    transactionHash: true,
    verificationHash: true,
    blockNumber: true,

    // Include for donations
    cryptoType: hasDonations,
    amount: hasDonations,
    fiatValue: hasDonations,
    transactionFee: hasDonations,

    // Include for volunteer transactions
    volunteerHours: hasVolunteerTransactions,
    startTime: hasVolunteerTransactions,
    endTime: hasVolunteerTransactions,
    skills: hasVolunteerTransactions,
    opportunity: hasVolunteerTransactions,
    applicationText: hasVolunteerTransactions,
    availability: hasVolunteerTransactions,
    acceptanceDate: hasVolunteerTransactions,
    acceptedBy: hasVolunteerTransactions,
    endorsementText: hasVolunteerTransactions,
    transactionInitiator: hasVolunteerTransactions,
    relatedTransactionId: hasVolunteerTransactions,
    description: true,

    // Include for fiat donations
    paymentMethod: hasFiatDonations,
    cardLastFour: hasFiatDonations,
    disbursementStatus: hasFiatDonations,

    // Always include addresses for transparency
    senderAddress: true,
    recipientAddress: true,
  };
}

/**
 * Converts data to CSV format with selective field inclusion
 * @param data Array of objects to convert
 * @param includeFields Object specifying which fields to include
 * @returns CSV string
 */
export function convertToCSVWithFields<T extends Record<string, unknown>>(
  data: T[],
  includeFields?: Record<string, boolean>,
): string {
  if (data.length === 0) return "";

  if (!includeFields) {
    return convertToCSV(data);
  }

  const allowedKeys = new Set(
    Object.keys(includeFields).filter((key) => includeFields[key]),
  );

  const filteredData = data.map((row) => {
    const filtered: Record<string, unknown> = {};
    for (const key of allowedKeys) {
      if (key in row) {
        filtered[key] = row[key];
      }
    }
    return filtered;
  });

  return convertToCSV(filteredData);
}

/**
 * Exports transactions to CSV with enhanced fields
 * @param transactions Array of all transaction types
 * @param filename Optional filename (defaults to contributions_YYYY-MM-DD.csv)
 * @param includeAllFields Whether to include all fields or only relevant ones
 */
export function exportEnhancedTransactionsToCSV(
  transactions: Transaction[],
  filename?: string,
  includeAllFields = false,
  includePersonalInfo = true,
): void {
  const sanitized = includePersonalInfo
    ? transactions
    : transactions.map((tx) => ({ ...tx, from: undefined, to: undefined }));
  const formattedData = formatTransactionsForEnhancedExport(sanitized);
  const baseFields = includeAllFields
    ? undefined
    : getFieldsToInclude(sanitized);
  const fieldsToInclude =
    baseFields && !includePersonalInfo
      ? { ...baseFields, senderAddress: false, recipientAddress: false }
      : baseFields;
  const csvData = convertToCSVWithFields(formattedData, fieldsToInclude);
  const defaultFilename = `contributions_${new Date().toISOString().split("T")[0]}.csv`;

  downloadCSV(csvData, filename || defaultFilename);
}
