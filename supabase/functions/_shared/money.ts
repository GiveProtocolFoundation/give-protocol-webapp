/**
 * Amounts in minor units: the one table of currency exponents.
 * @module _shared/money
 */

/** Currencies whose smallest unit is the whole unit */
export const ZERO_DECIMAL_CURRENCIES = [
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
];

/** Currencies a card gift can be made in; matches src/config/fiatCurrencies.ts */
export const GIFT_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "JPY",
  "CHF",
] as const;

export type GiftCurrency = (typeof GIFT_CURRENCIES)[number];

/**
 * Whether a card gift can be made in a currency
 * @param currency - ISO 4217 code, upper case
 * @returns True for a supported currency
 */
export function isGiftCurrency(currency: string): currency is GiftCurrency {
  return (GIFT_CURRENCIES as readonly string[]).includes(currency);
}

/**
 * Number of decimals of a currency
 * @param currency - ISO 4217 code
 * @returns 0 or 2
 */
function decimalsOf(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.includes(currency.toUpperCase()) ? 0 : 2;
}

/**
 * Convert an amount in major units to minor units
 * @param amount - The amount in major units (e.g. "25.00")
 * @param currency - The currency code (e.g. "USD")
 * @returns The amount in the currency's smallest unit
 */
export function toMinorUnits(
  amount: string | number,
  currency: string,
): number {
  return Math.round(Number(amount) * 10 ** decimalsOf(currency));
}

/**
 * Convert minor units to major units
 * @param minor - The amount in the currency's smallest unit
 * @param currency - The currency code
 * @returns The amount in major units
 */
export function toMajorUnits(minor: number, currency: string): number {
  return minor / 10 ** decimalsOf(currency);
}

/**
 * Format minor units as PayPal expects: no decimals for yen, two for dollars
 * @param minor - The amount in the currency's smallest unit
 * @param currency - The currency code
 * @returns Decimal string such as "25.00" or "3000"
 */
export function toPayPalValue(minor: number, currency: string): string {
  return toMajorUnits(minor, currency).toFixed(decimalsOf(currency));
}
