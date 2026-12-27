/**
 * Formatting helpers and shared classes of the private giving page.
 * @module components/privateGiving/format
 */

/**
 * Format money for the donor's language
 * @param minor - Amount in minor units
 * @param currency - ISO 4217 code
 * @param language - UI language
 * @returns For example "$1,250.00"
 */
export function formatMoney(
  minor: number | null | undefined,
  currency: string | null | undefined,
  language: string,
): string {
  if (minor === null || minor === undefined) return "";
  const amount = minor / 100;
  try {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency: currency ?? "USD",
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency ?? ""}`.trim();
  }
}

/**
 * Format a YYYY-MM-DD date for the donor's language
 * @param iso - Date
 * @param language - UI language
 * @returns The localized date, or "" when missing
 */
export function formatIsoDate(
  iso: string | null | undefined,
  language: string,
): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  try {
    return new Intl.DateTimeFormat(language, {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return iso.slice(0, 10);
  }
}

export const inputClass =
  "w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500";
export const labelClass =
  "block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1";
