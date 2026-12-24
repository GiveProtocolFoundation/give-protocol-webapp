/**
 * Give Protocol Foundation as the recipient of card and PayPal gifts. The
 * Foundation receives them and grants them to the charity, or to the charities
 * in the portfolio fund, that the donor recommended.
 * @module _shared/foundation
 */

export const FOUNDATION_NAME = "Give Protocol Foundation";
export const FOUNDATION_EIN = "33-4916603";
/** ISO 3166-1 country where the Foundation is registered */
export const FOUNDATION_COUNTRY = "US";

/**
 * Name a recipient together with the charity or fund the donor chose
 * @param recipientName - Who receives the gift
 * @param recommendation - Name of the charity or fund, if any
 * @returns For example "Give Protocol Foundation (Education Impact Fund)"
 */
export function withRecommendation(
  recipientName: string,
  recommendation: string | null | undefined,
): string {
  return recommendation
    ? `${recipientName} (${recommendation})`
    : recipientName;
}
