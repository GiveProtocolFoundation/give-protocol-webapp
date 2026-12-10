/**
 * Minimum card gift per currency, in major units (USD 5, and roughly USD 5
 * elsewhere). Must stay in sync with `minimum` in src/config/fiatCurrencies.ts.
 * @module _shared/fiat-minimums
 */

export const FIAT_MINIMUMS: Readonly<Record<string, number>> = {
  USD: 5,
  EUR: 5,
  GBP: 5,
  CAD: 7,
  AUD: 8,
  JPY: 800,
  CHF: 5,
  INR: 450,
  KRW: 7000,
  NGN: 8000,
};

/**
 * Error message when an amount is under the currency's minimum, else null.
 * Currencies without a listed minimum are not checked here.
 * @param amount - Amount in major units
 * @param currency - ISO 4217 code
 * @returns Error message or null
 */
export function fiatMinimumError(amount: number, currency: string): string | null {
  const minimum = FIAT_MINIMUMS[currency.toUpperCase()];
  if (minimum === undefined || amount >= minimum) return null;
  return `Minimum donation is ${minimum} ${currency.toUpperCase()}`;
}
