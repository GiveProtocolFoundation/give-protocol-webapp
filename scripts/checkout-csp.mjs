/**
 * Lets test builds of the checkout page use the PayPal sandbox.
 *
 * The committed policy allows live PayPal only. Netlify previews and the local
 * dev server add the sandbox host with the functions below. A production build
 * never does, and netlify/plugins/checkout-csp fails one that contains it.
 */

export const SANDBOX_HOST = "https://www.sandbox.paypal.com";

const SANDBOX_DIRECTIVES = ["script-src", "connect-src", "frame-src"];
const CHECKOUT_PATH = /^\/checkout(?:\.html$|\/|$)/;

/**
 * Whether a build may use the PayPal sandbox
 * @param {string | undefined} context - Netlify's CONTEXT variable
 * @returns {boolean} False for production and for builds outside Netlify
 */
export function allowsSandbox(context) {
  return Boolean(context) && context !== "production";
}

/**
 * Whether a URL path or header rule belongs to the checkout page
 * @param {string} path - For example "/checkout/return" or "/checkout/*"
 * @returns {boolean} True for the checkout page
 */
export function isCheckoutPath(path) {
  return CHECKOUT_PATH.test(path);
}

/**
 * Add the PayPal sandbox next to live PayPal in a checkout policy
 * @param {string} csp - Policy
 * @returns {string} Policy for test builds
 */
export function addSandbox(csp) {
  return csp
    .split(";")
    .map((directive) =>
      SANDBOX_DIRECTIVES.includes(directive.trim().split(/\s+/)[0]) &&
      !directive.includes(SANDBOX_HOST)
        ? `${directive} ${SANDBOX_HOST}`
        : directive,
    )
    .join(";");
}
