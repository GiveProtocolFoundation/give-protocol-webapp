import type { PaymentMethod } from "@/components/web3/donation/types/donation";

/** LocalStorage key storing the donor's previously used payment method. */
export const PREFERRED_PAYMENT_METHOD_KEY =
  "giveprotocol_preferred_payment_method";

/**
 * Reads the donor's previously used payment method from localStorage.
 * Returns `null` when the donor has no recorded giving history on this device
 * or when storage is inaccessible (SSR / restricted privacy mode).
 * @returns `"card"`, `"crypto"`, or `null`
 */
export function getPreferredPaymentMethod(): PaymentMethod | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const stored = window.localStorage.getItem(PREFERRED_PAYMENT_METHOD_KEY);
    if (stored === "card" || stored === "crypto") {
      return stored;
    }
  } catch {
    // Ignore storage access errors in private browsing or sandboxed iframes
  }
  return null;
}

/**
 * Persists the donor's preferred payment method (`"card"` or `"crypto"`) so
 * subsequent Give Once / Give Monthly interactions open to their giving standard.
 * @param method - Payment method used or explicitly selected by the donor
 */
export function setPreferredPaymentMethod(method: PaymentMethod): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(PREFERRED_PAYMENT_METHOD_KEY, method);
  } catch {
    // Ignore storage write errors
  }
}
