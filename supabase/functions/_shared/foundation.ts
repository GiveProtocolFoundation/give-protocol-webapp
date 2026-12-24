/**
 * Give Protocol Foundation as the recipient of a gift to a portfolio fund. The
 * Foundation receives the gift and sub-awards it to the charities in the fund.
 * @module _shared/foundation
 */

export const FOUNDATION_NAME = "Give Protocol Foundation";
/** ISO 3166-1 country where the Foundation is registered */
export const FOUNDATION_COUNTRY = "US";

/**
 * Name a recipient together with the fund the donor chose
 * @param recipientName - Who receives the gift
 * @param fundName - Portfolio fund, if any
 * @returns For example "Give Protocol Foundation (Education Impact Fund)"
 */
export function withFundName(
  recipientName: string,
  fundName: string | null | undefined,
): string {
  return fundName ? `${recipientName} (${fundName})` : recipientName;
}
