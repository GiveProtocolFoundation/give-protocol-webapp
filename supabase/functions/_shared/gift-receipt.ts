/**
 * What follows a newly recorded gift: the receipt, and the attestation request.
 * @module _shared/gift-receipt
 */

import {
  FOUNDATION_COUNTRY,
  FOUNDATION_EIN,
  FOUNDATION_NAME,
} from "./foundation.ts";
import type { FunctionContext } from "./function-context.ts";
import { callFunction } from "./internal-functions.ts";
import type { ResolvedNames } from "./receipt-context.ts";

/** Who gets the receipt, from the checkout session */
interface ReceiptDonor {
  donor_email: string;
  donor_name: string;
  consent_locale: string;
}

/** The payment as it appears on the receipt */
interface ReceiptPayment {
  donationId: string;
  amountMinor: number;
  currency: string;
  transactionId: string;
  /** For example "Card (Visa ending in 1111)" */
  paymentMethod: string;
  processor: string;
}

/**
 * Send the receipt and request the optional attestation. Failures are logged;
 * the gift stays recorded.
 * @param context - Database and settings
 * @param donor - Donor of the gift
 * @param names - Charity, cause or fund the donor recommended
 * @param payment - The payment
 * @param extra - More receipt fields, such as those of a monthly gift
 */
export async function sendGiftReceipt(
  context: FunctionContext,
  donor: ReceiptDonor,
  names: ResolvedNames,
  payment: ReceiptPayment,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const { donationId, amountMinor, ...shown } = payment;
  await Promise.all([
    callFunction(context, "donation-receipt", {
      donorEmail: donor.donor_email,
      donorName: donor.donor_name,
      charityName: FOUNDATION_NAME,
      charityEin: FOUNDATION_EIN,
      charityCountryCode: FOUNDATION_COUNTRY,
      recommendedCharity: names.charityName ?? names.causeName,
      causeName: names.causeName,
      fundName: names.fundName,
      amountCents: amountMinor,
      ...shown,
      donationDate: new Date().toISOString(),
      locale: donor.consent_locale,
      ...extra,
    }),
    callFunction(context, "attest-fiat-donation", { donationId }),
  ]);
}
