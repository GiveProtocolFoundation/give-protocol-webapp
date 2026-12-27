import { getEnv } from "./env";

/**
 * Whether this build takes card gifts on /checkout. The same switch opens the
 * checkout page itself, so the donation form never links to a closed page.
 * @returns True when the checkout page is open
 */
export function isCardCheckoutOpen(): boolean {
  return getEnv("VITE_PAYPAL_CHECKOUT_ENABLED") === "true";
}

/**
 * Whether monthly card/PayPal gifts are open on /checkout.
 * Requires both VITE_PAYPAL_CHECKOUT_ENABLED and VITE_MONTHLY_GIFTS_ENABLED.
 * @returns True when /checkout accepts recurring monthly card/PayPal gifts
 */
export function isMonthlyCardCheckoutOpen(): boolean {
  return (
    isCardCheckoutOpen() && getEnv("VITE_MONTHLY_GIFTS_ENABLED") === "true"
  );
}
