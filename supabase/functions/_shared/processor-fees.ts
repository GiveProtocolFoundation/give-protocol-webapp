/**
 * The one formula for covering payment processing costs.
 * @module _shared/processor-fees
 *
 * One published rate is used for every payment method, so the total does not
 * change after the donor picks one. Confirm the rate with PayPal before the
 * cutover (PR 2.3).
 */

import { type GiftCurrency, toMinorUnits } from "./money.ts";

/** Share of the total charge */
const FEE_RATE = 0.022;

/** Fixed fee per payment, in major units (PayPal US fees, November 23, 2026) */
const FIXED_FEES: Readonly<Record<GiftCurrency, number>> = {
  USD: 0.49,
  EUR: 0.39,
  GBP: 0.39,
  CAD: 0.59,
  AUD: 0.59,
  JPY: 49,
  CHF: 0.49,
};

/**
 * Amount to add so that the gift is left after processing costs
 * @param giftMinor - The gift, in minor units
 * @param currency - Currency of the gift
 * @returns The addition, in minor units
 */
export function feeCoverMinor(
  giftMinor: number,
  currency: GiftCurrency,
): number {
  const fixedMinor = toMinorUnits(FIXED_FEES[currency], currency);
  return Math.round((giftMinor + fixedMinor) / (1 - FEE_RATE)) - giftMinor;
}
