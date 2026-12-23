import { isZeroDecimalCurrency } from "@/config/fiatCurrencies";

/** Amount columns of a fiat_donations row, as selected by {@link FIAT_AMOUNT_COLUMNS}. */
export interface FiatAmountRow {
  /** Charged amount in minor units of `currency` (whole yen for JPY). */
  amount_cents?: number | string | null;
  currency?: string | null;
  /** Amount after the processor converted it, in minor units of `settlement_currency`. */
  settled_gross_minor?: number | string | null;
  settlement_currency?: string | null;
}

/** Columns to select from fiat_donations before calling the helpers below. */
export const FIAT_AMOUNT_COLUMNS =
  "amount_cents, currency, settled_gross_minor, settlement_currency";

/**
 * Converts minor units to major units for a currency.
 * @param minor - Amount in minor units
 * @param currency - ISO 4217 code
 * @returns Amount in major units, e.g. 25 for 2500 USD or 3000 for 3000 JPY
 */
export function minorToMajor(minor: number, currency: string): number {
  return isZeroDecimalCurrency(currency) ? minor : minor / 100;
}

/**
 * Amount the donor was charged, in the currency they gave in.
 * @param row - fiat_donations amount columns
 * @returns Amount in major units
 */
export function fiatChargedAmount(row: FiatAmountRow): number {
  return minorToMajor(Number(row.amount_cents ?? 0), row.currency ?? "USD");
}

/**
 * USD value of a fiat gift. Mirrors fiat_usd_cents in the database.
 * @param row - fiat_donations amount columns
 * @returns US dollars, or null when the gift was charged in another currency
 * and no USD settlement is recorded, so it cannot be added to a USD total
 */
export function fiatUsdAmount(row: FiatAmountRow): number | null {
  const hasUsdSettlement =
    row.settlement_currency?.toUpperCase() === "USD" &&
    row.settled_gross_minor !== null &&
    row.settled_gross_minor !== undefined;
  if (hasUsdSettlement) return Number(row.settled_gross_minor) / 100;
  if (row.currency?.toUpperCase() === "USD") {
    return Number(row.amount_cents ?? 0) / 100;
  }
  return null;
}

/**
 * Adds up fiat gifts in US dollars, leaving out any without a USD value.
 * @param rows - fiat_donations amount columns
 * @returns Total in US dollars
 */
export function sumFiatUsd(rows: FiatAmountRow[] | null | undefined): number {
  return (rows ?? []).reduce(
    (total, row) => total + (fiatUsdAmount(row) ?? 0),
    0,
  );
}
