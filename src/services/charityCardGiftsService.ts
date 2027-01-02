import { supabase } from "@/lib/supabase";
import type { FiatAmountRow } from "@/utils/fiatAmounts";
import { Logger } from "@/utils/logger";

/** A card gift recommended for the signed-in charity */
export interface CharityCardGift extends FiatAmountRow {
  id: string;
  created_at: string;
  payment_method: string | null;
  status: string;
  disbursement_status: string | null;
  /** Null unless the donor agreed to share it */
  donor_name: string | null;
  /** Null unless the donor agreed to share it */
  donor_email: string | null;
}

/**
 * Card gifts recommended for the signed-in charity, newest first. The database
 * leaves out who gave, unless the donor agreed to share it.
 * @returns Gifts, or an empty list when they could not be loaded
 */
export async function fetchCharityCardGifts(): Promise<CharityCardGift[]> {
  const { data, error } = await supabase.rpc("charity_card_gifts");
  if (error) {
    Logger.warn("Error fetching the charity's card gifts", { error });
    return [];
  }
  return Array.isArray(data) ? data : [];
}

/**
 * How the portal names the donor of a card gift
 * @param gift - Card gift
 * @returns Name and email, or null when the donor did not share them
 */
export function cardGiftDonor({
  donor_name: name,
  donor_email: email,
}: CharityCardGift): string | null {
  if (name && email) return `${name} (${email})`;
  return name || email || null;
}
