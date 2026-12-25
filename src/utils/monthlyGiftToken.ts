/** Page that the links in monthly gift emails open */
export const MONTHLY_GIFT_PATH = "/monthly-gift";

const STORAGE_KEY = "monthly-gift-link";

/**
 * Take the token out of the page address, before analytics or error reports
 * can read the address. It stays in this tab only, so that a reload works.
 */
export function takeMonthlyGiftToken(): void {
  const { hash, pathname } = window.location;
  if (pathname !== MONTHLY_GIFT_PATH || hash.length < 2) return;
  window.sessionStorage.setItem(STORAGE_KEY, hash.slice(1));
  window.history.replaceState(window.history.state, "", pathname);
}

/**
 * Read the token of the link that opened the page
 * @returns Token, or null when the page was opened without a link
 */
export function readMonthlyGiftToken(): string | null {
  return window.sessionStorage.getItem(STORAGE_KEY);
}
