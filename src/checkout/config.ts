/** Settings the checkout page needs to take a payment */
export interface CheckoutConfig {
  /** Public PayPal client id, made to be used in browsers */
  payPalClientId: string;
  /** https://www.paypal.com, or the sandbox in test builds */
  payPalOrigin: string;
  supabaseUrl: string;
  /** Public Supabase key, made to be used in browsers */
  supabaseKey: string;
}

/**
 * Decide whether the page may open. A PayPal client id alone does not open it:
 * the live site had one before it could take payments.
 * @param enabled - Value of VITE_PAYPAL_CHECKOUT_ENABLED
 * @param settings - Settings of this build
 * @returns Settings, or null when the page must stay closed
 */
export function decideConfig(
  enabled: string | undefined,
  settings: Partial<CheckoutConfig>,
): CheckoutConfig | null {
  const { payPalClientId, payPalOrigin, supabaseUrl, supabaseKey } = settings;
  if (enabled !== "true") return null;
  if (!payPalClientId || !payPalOrigin || !supabaseUrl || !supabaseKey) {
    return null;
  }
  return { payPalClientId, payPalOrigin, supabaseUrl, supabaseKey };
}

/**
 * Read the settings of this build. Test builds use the sandbox variables; the
 * live site falls back to the app's own Supabase settings.
 * @returns Settings, or null when the page must stay closed
 */
export function readCheckoutConfig(): CheckoutConfig | null {
  // One property at a time: using the whole object would copy every variable
  // of the app into the payment page.
  return decideConfig(import.meta.env.VITE_PAYPAL_CHECKOUT_ENABLED, {
    payPalClientId: import.meta.env.VITE_PAYPAL_CLIENT_ID,
    payPalOrigin: import.meta.env.VITE_PAYPAL_ORIGIN,
    supabaseUrl:
      import.meta.env.VITE_CHECKOUT_SUPABASE_URL ||
      import.meta.env.VITE_SUPABASE_URL,
    supabaseKey:
      import.meta.env.VITE_CHECKOUT_SUPABASE_KEY ||
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      import.meta.env.VITE_SUPABASE_ANON_KEY,
  });
}
