import { FOUNDATION_NAME } from "../../supabase/functions/_shared/foundation.ts";

/**
 * Share of a card gift kept as the platform fee. Written here because
 * config/platformFee loads the app's contract settings; a test keeps them equal.
 */
export const PLATFORM_FEE = "0.5%";

/**
 * Whether the gift stays with the Foundation, so that there is no grant
 * @param name - Name on the charity page
 * @returns True for the Foundation's own page
 */
export function isFoundation(name: string): boolean {
  return name.trim().toLowerCase() === FOUNDATION_NAME.toLowerCase();
}
