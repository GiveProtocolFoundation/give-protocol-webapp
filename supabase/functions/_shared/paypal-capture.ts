/**
 * Reading amounts, settlement and funding source from a PayPal capture.
 * @module _shared/paypal-capture
 */

/** Zero-decimal currencies that should not be multiplied by 100 */
const ZERO_DECIMAL_CURRENCIES = [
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

/** Values allowed in fiat_donations.funding_source */
const FUNDING_SOURCES = [
  "card",
  "google_pay",
  "apple_pay",
  "paypal",
  "venmo",
] as const;

export type FundingSource = (typeof FUNDING_SOURCES)[number];

/** PayPal money object */
interface Money {
  currency_code: string;
  value: string;
}

/** The parts of seller_receivable_breakdown used here */
interface ReceivableBreakdown {
  gross_amount?: Money;
  paypal_fee?: Money;
  net_amount?: Money;
  receivable_amount?: Money;
  exchange_rate?: { value?: string };
}

/** Settlement columns of fiat_donations */
export interface SettlementColumns {
  settlement_currency: string | null;
  settled_gross_minor: number | null;
  processor_fee_minor: number | null;
  net_minor: number | null;
  exchange_rate: number | null;
}

const NO_SETTLEMENT: Readonly<SettlementColumns> = {
  settlement_currency: null,
  settled_gross_minor: null,
  processor_fee_minor: null,
  net_minor: null,
  exchange_rate: null,
};

/**
 * Convert a PayPal amount to minor units, respecting zero-decimal currencies
 * @param amount - The amount in major units (e.g. "25.00")
 * @param currency - The currency code (e.g. "USD")
 * @returns The amount in the currency's smallest unit
 */
export function toMinorUnits(
  amount: string | number,
  currency: string,
): number {
  const major = Number(amount);
  return ZERO_DECIMAL_CURRENCIES.includes(currency.toUpperCase())
    ? Math.round(major)
    : Math.round(major * 100);
}

/**
 * Convert an optional PayPal money object to minor units
 * @param money - PayPal money object
 * @returns Minor units, or null when PayPal did not send the amount
 */
function moneyToMinor(money: Money | undefined): number | null {
  return money ? toMinorUnits(money.value, money.currency_code) : null;
}

/**
 * Settlement of a gift that PayPal converted into the account's currency.
 * PayPal reports only the converted net, so the converted gross comes from the
 * exchange rate and the fee is the difference between the two.
 * @param gross - Amount charged to the donor
 * @param receivable - Net amount credited to the account
 * @param rateValue - Settlement currency units per unit of the charged currency
 * @returns Settlement columns; empty when the rate is unusable
 */
function convertedSettlement(
  gross: Money,
  receivable: Money,
  rateValue: string | undefined,
): SettlementColumns {
  const rate = Number(rateValue);
  if (!Number.isFinite(rate) || rate <= 0) return { ...NO_SETTLEMENT };

  const currency = receivable.currency_code.toUpperCase();
  const net = toMinorUnits(receivable.value, currency);
  // Rounding must never leave the gross below what was credited.
  const settledGross = Math.max(
    toMinorUnits(Number(gross.value) * rate, currency),
    net,
  );
  return {
    settlement_currency: currency,
    settled_gross_minor: settledGross,
    processor_fee_minor: settledGross - net,
    net_minor: net,
    exchange_rate: rate,
  };
}

/**
 * Read the settlement columns from a PayPal capture
 * @param capture - Capture object from the order's purchase unit
 * @returns Settlement columns; all null while PayPal has not settled the
 * payment, because a pending capture has no breakdown
 */
export function readSettlement(
  capture: Record<string, unknown>,
): SettlementColumns {
  const breakdown = capture.seller_receivable_breakdown as
    | ReceivableBreakdown
    | undefined;
  const gross = breakdown?.gross_amount;
  if (!breakdown || !gross) return { ...NO_SETTLEMENT };

  const receivable = breakdown.receivable_amount;
  if (
    receivable &&
    receivable.currency_code.toUpperCase() !== gross.currency_code.toUpperCase()
  ) {
    return convertedSettlement(
      gross,
      receivable,
      breakdown.exchange_rate?.value,
    );
  }

  return {
    settlement_currency: gross.currency_code.toUpperCase(),
    settled_gross_minor: moneyToMinor(gross),
    processor_fee_minor: moneyToMinor(breakdown.paypal_fee),
    net_minor: moneyToMinor(breakdown.net_amount),
    exchange_rate: null,
  };
}

/**
 * Read how the donor paid from a PayPal order
 * @param order - PayPal order or capture response
 * @returns The funding source, or null when PayPal did not name a known one
 */
export function readFundingSource(
  order: Record<string, unknown>,
): FundingSource | null {
  const paymentSource = (order.payment_source ?? {}) as Record<string, unknown>;
  return FUNDING_SOURCES.find((source) => source in paymentSource) ?? null;
}

/**
 * Whether a failed capture response proves that the donor was not charged.
 * Anything else (timeouts, server errors, an order already captured) leaves
 * the payment in doubt.
 * @param status - HTTP status of the capture response
 * @param errorText - Response body
 * @returns True only when PayPal refused the capture
 */
export function isCaptureRefused(status: number, errorText: string): boolean {
  return status === 422 && !errorText.includes("ORDER_ALREADY_CAPTURED");
}
