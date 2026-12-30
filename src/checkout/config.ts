/** Settings the checkout page needs to take a payment */
export interface CheckoutConfig {
  supabaseUrl: string;
  /** Public Supabase key, made to be used in browsers */
  supabaseKey: string;
}

/**
 * Decide whether the page may open
 * @param enabled - Value of VITE_HELCIM_CHECKOUT_ENABLED
 * @param settings - Settings of this build
 * @returns Settings, or null when the page must stay closed
 */
export function decideConfig(
  enabled: string | undefined,
  { supabaseUrl, supabaseKey }: Partial<CheckoutConfig>,
): CheckoutConfig | null {
  if (enabled !== "true" || !supabaseUrl || !supabaseKey) return null;
  return { supabaseUrl, supabaseKey };
}

/**
 * Read the settings of this build. Test builds use the sandbox variables; the
 * live site falls back to the app's own Supabase settings.
 * @returns Settings, or null when the page must stay closed
 */
export function readCheckoutConfig(): CheckoutConfig | null {
  // One property at a time: using the whole object would copy every variable
  // of the app into the payment page.
  return decideConfig(import.meta.env.VITE_HELCIM_CHECKOUT_ENABLED, {
    supabaseUrl:
      import.meta.env.VITE_CHECKOUT_SUPABASE_URL ||
      import.meta.env.VITE_SUPABASE_URL,
    supabaseKey:
      import.meta.env.VITE_CHECKOUT_SUPABASE_KEY ||
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      import.meta.env.VITE_SUPABASE_ANON_KEY,
  });
}
