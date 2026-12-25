/**
 * The gift on the checkout page: reading it from the link, checking the amount
 * and computing the total with the same formula as the server.
 */
import {
  FIAT_MAXIMUM,
  FIAT_MINIMUMS,
} from "../../supabase/functions/_shared/fiat-minimums.ts";
import {
  type GiftCurrency,
  isGiftCurrency,
  toMajorUnits,
  toMinorUnits,
} from "../../supabase/functions/_shared/money.ts";
import { feeCoverMinor } from "../../supabase/functions/_shared/processor-fees.ts";

export {
  GIFT_CURRENCIES,
  type GiftCurrency,
} from "../../supabase/functions/_shared/money.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Page the gift is for. Gifts to a portfolio fund go to Give Protocol
 * Foundation, which sub-awards them to the charities in the fund.
 */
export interface GiftRecipient {
  type: "charity" | "fund";
  id: string;
}

/** The gift as the donor edits it */
export interface GiftDraft {
  recipient: GiftRecipient;
  /** Amount as typed, in major units */
  amount: string;
  currency: GiftCurrency;
  coverFees: boolean;
  isMonthly: boolean;
}

/**
 * Find who a card gift is for. Sample pages have no real id and take none.
 * @param ids - Id of the charity page, or of the portfolio fund
 * @returns The recipient, or null when there is no valid id
 */
export function findRecipient({
  charityId,
  fundId,
}: {
  charityId?: string | null;
  fundId?: string | null;
}): GiftRecipient | null {
  if (charityId && UUID.test(charityId)) {
    return { type: "charity", id: charityId };
  }
  if (fundId && UUID.test(fundId)) return { type: "fund", id: fundId };
  return null;
}

/**
 * Read the gift from the page address, for example
 * /checkout?charity=<id>&amount=25&currency=USD&fees=1, or fund=<id>;
 * a monthly gift has frequency=monthly
 * @param search - Query string
 * @returns The gift, or null when no charity or fund is named
 */
export function readGift(search: string): GiftDraft | null {
  const params = new URLSearchParams(search);
  const recipient = findRecipient({
    charityId: params.get("charity"),
    fundId: params.get("fund"),
  });
  if (!recipient) return null;
  const currency = (params.get("currency") ?? "USD").toUpperCase();
  return {
    recipient,
    amount: params.get("amount") ?? "",
    currency: isGiftCurrency(currency) ? currency : "USD",
    coverFees: params.get("fees") === "1",
    isMonthly: params.get("frequency") === "monthly",
  };
}

/**
 * Address of this page with the gift filled in, for trying again
 * @param gift - The gift
 * @returns Path with a query string
 */
export function giftUrl(gift: GiftDraft): string {
  const params = new URLSearchParams({
    [gift.recipient.type]: gift.recipient.id,
    amount: gift.amount,
    currency: gift.currency,
    fees: gift.coverFees ? "1" : "0",
    ...(gift.isMonthly && { frequency: "monthly" }),
  });
  return `/checkout?${params}`;
}

/**
 * Smallest gift in a currency
 * @param currency - Currency
 * @returns Minimum in minor units
 */
export function minimumMinor(currency: GiftCurrency): number {
  return toMinorUnits(FIAT_MINIMUMS[currency], currency);
}

/**
 * Read a typed amount. Digits with at most one decimal separator, because
 * "1,000" and "1.000" mean different amounts in different countries.
 * @param text - Amount as typed
 * @param currency - Currency
 * @returns Minor units, or null when it is not a clear, allowed amount
 */
export function parseAmount(
  text: string,
  currency: GiftCurrency,
): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole, decimals = ""] = match;
  const isWholeOnly = toMinorUnits(1, currency) === 1;
  if (isWholeOnly && Number(decimals) > 0) return null;
  const major = Number(`${whole}.${decimals || "0"}`);
  const minor = toMinorUnits(major, currency);
  if (major > FIAT_MAXIMUM || minor < minimumMinor(currency)) return null;
  return minor;
}

/**
 * Total to pay
 * @param giftMinor - The gift, in minor units
 * @param gift - Currency and choice to cover the fees
 * @returns Fee cover and total, in minor units
 */
export function giftTotals(
  giftMinor: number,
  gift: Pick<GiftDraft, "currency" | "coverFees">,
): { feeMinor: number; totalMinor: number } {
  const feeMinor = feeCoverMinor(giftMinor, gift.currency);
  return {
    feeMinor,
    totalMinor: giftMinor + (gift.coverFees ? feeMinor : 0),
  };
}

/**
 * Format an amount for reading
 * @param minor - Amount in minor units
 * @param currency - Currency
 * @param language - Language of the page
 * @returns For example "$25.00"
 */
export function formatMoney(
  minor: number,
  currency: string,
  language: string,
): string {
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency,
  }).format(toMajorUnits(minor, currency));
}
