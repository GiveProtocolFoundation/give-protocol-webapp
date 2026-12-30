/**
 * The one formula for covering payment processing costs.
 * @module _shared/processor-fees
 *
 * Helcim charges the card network's own cost plus a margin, so the exact fee is
 * not known before the payment. This is an estimate for a typical online card.
 */

import { type GiftCurrency, toMinorUnits } from "./money.ts";

/** Share of the total charge */
const FEE_RATE = 0.025;

/** Fixed fee per payment, in major units */
const FIXED_FEES: Readonly<Record<GiftCurrency, number>> = {
  USD: 0.25,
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
