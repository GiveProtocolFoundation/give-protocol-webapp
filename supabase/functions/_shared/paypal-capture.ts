/**
 * Reading what PayPal says about an order: capture, settlement, payment method
 * and 3D Secure result.
 * @module _shared/paypal-capture
 */

import { toMinorUnits } from "./money.ts";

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

/** Card brand and last four digits, when the donor paid with a card */
export interface CardSummary {
  brand: string | null;
  lastFour: string | null;
}

/**
 * Read the card used, including the card behind Google Pay or Apple Pay
 * @param order - PayPal order or capture response
 * @returns Brand and last four digits, null where PayPal did not send them
 */
export function readCard(order: Record<string, unknown>): CardSummary {
  const source = (order.payment_source ?? {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
  const wallet = source.google_pay ?? source.apple_pay;
  const card = (source.card ?? wallet?.card) as
    | { brand?: string; last_digits?: string }
    | undefined;
  return { brand: card?.brand ?? null, lastFour: card?.last_digits ?? null };
}

/** A payment method that PayPal keeps for later charges */
export interface SavedMethod {
  /** Token to charge it with; null when PayPal sends it later, in an event */
  id: string | null;
  customerId: string | null;
}

/** PayPal's answer to a request to save the payment method */
interface VaultAnswer {
  attributes?: { vault?: { id?: string; customer?: { id?: string } } };
}

/**
 * Read the payment method that PayPal saved with a payment
 * @param order - PayPal order or capture response
 * @returns Token and customer id, null where PayPal did not send them
 */
export function readSavedMethod(order: Record<string, unknown>): SavedMethod {
  const source = order.payment_source as
    | { card?: VaultAnswer; paypal?: VaultAnswer }
    | undefined;
  const vault = (source?.card ?? source?.paypal)?.attributes?.vault;
  return { id: vault?.id ?? null, customerId: vault?.customer?.id ?? null };
}

/** The payment inside an order */
export interface OrderCapture {
  id: string;
  status: string;
  amountMinor: number;
  currency: string;
  settlement: SettlementColumns;
}

/** The parts of a purchase unit used here */
interface PurchaseUnit {
  amount?: Money;
  custom_id?: string;
  payments?: { captures?: Array<Record<string, unknown>> };
}

/**
 * Read the only purchase unit of an order
 * @param order - PayPal order
 * @returns The purchase unit, empty when missing
 */
function readPurchaseUnit(order: Record<string, unknown>): PurchaseUnit {
  return (order.purchase_units as PurchaseUnit[] | undefined)?.[0] ?? {};
}

/**
 * Read every payment attempt of an order that PayPal answered with a payment
 * @param order - PayPal order or capture response
 * @returns PayPal captures, oldest first
 */
export function readCaptures(
  order: Record<string, unknown>,
): Array<Record<string, unknown>> {
  return readPurchaseUnit(order).payments?.captures ?? [];
}

/**
 * Read the latest payment of an order. A declined attempt can be followed by
 * a successful one, so a completed or pending payment wins.
 * @param order - PayPal order or capture response
 * @returns The payment, or null when nothing was captured
 */
export function readCapture(
  order: Record<string, unknown>,
): OrderCapture | null {
  const captures = readCaptures(order);
  const capture =
    captures.find((entry) => entry.status === "COMPLETED") ??
    captures.find((entry) => entry.status === "PENDING") ??
    captures.at(-1);
  return capture ? describeCapture(capture) : null;
}

/**
 * Read one PayPal capture
 * @param capture - Capture object, from an order or on its own
 * @returns The payment, or null when it has no amount
 */
export function describeCapture(
  capture: Record<string, unknown>,
): OrderCapture | null {
  const amount = capture.amount as Money | undefined;
  if (!amount) return null;
  return {
    id: String(capture.id),
    status: String(capture.status),
    amountMinor: toMinorUnits(amount.value, amount.currency_code),
    currency: amount.currency_code.toUpperCase(),
    settlement: readSettlement(capture),
  };
}

/**
 * Whether a PayPal order is the one created for a checkout session
 * @param order - PayPal order
 * @param session - Session id, total and currency
 * @returns True when id, amount and currency all match
 */
export function orderMatchesSession(
  order: Record<string, unknown>,
  session: { id: string; total_minor: number; currency: string },
): boolean {
  const { amount, custom_id: customId } = readPurchaseUnit(order);
  return (
    amount !== undefined &&
    customId === session.id &&
    amount.currency_code === session.currency &&
    toMinorUnits(amount.value, amount.currency_code) === session.total_minor
  );
}

/** A card with its 3D Secure result */
interface SecuredCard {
  authentication_result?: {
    liability_shift?: string;
    three_d_secure?: { enrollment_status?: string };
  };
}

/** Enrollment results that allow a charge without a liability shift */
const NOT_ENROLLED = ["N", "U", "B"];

/**
 * Whether the 3D Secure result allows the charge. Only checked for cards,
 * including those in Google Pay, and only when PayPal ran 3D Secure. Apple Pay
 * confirms the donor on the device instead.
 * @param order - PayPal order
 * @returns False when the donor failed, cancelled or could not finish it
 */
export function passes3dSecure(order: Record<string, unknown>): boolean {
  const source = order.payment_source as
    | { card?: SecuredCard; google_pay?: { card?: SecuredCard } }
    | undefined;
  const result = (source?.card ?? source?.google_pay?.card)
    ?.authentication_result;
  if (!result) return true;
  if (result.liability_shift === "POSSIBLE") return true;
  return (
    result.liability_shift === "NO" &&
    NOT_ENROLLED.includes(result.three_d_secure?.enrollment_status ?? "")
  );
}
