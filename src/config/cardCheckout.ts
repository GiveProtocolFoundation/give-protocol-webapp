import { getEnv } from "./env";

/**
 * Whether this build takes card gifts on /checkout. The same switch opens the
 * checkout page itself, so the donation form never links to a closed page.
 * @returns True when the checkout page is open
 */
export function isCardCheckoutOpen(): boolean {
  return getEnv("VITE_HELCIM_CHECKOUT_ENABLED") === "true";
}

/**
 * Whether /checkout takes monthly card gifts. It takes one-time gifts only: no
 * monthly charges are set up with Helcim.
 * @returns False
 */
export function isMonthlyCardCheckoutOpen(): boolean {
  return false;
}
