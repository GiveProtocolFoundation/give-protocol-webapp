/**
 * Lets test builds of the checkout page use the PayPal sandbox.
 *
 * The committed policy allows live PayPal only. Netlify previews and the local
 * dev server add the sandbox host with the functions below. A production build
 * never does, and netlify/plugins/checkout-csp fails one that contains it.
 */

import { readFileSync } from "node:fs";

/** Finds the policy in the meta tag of a document */
export const META_CSP =
  /(http-equiv="Content-Security-Policy"\s*content=")([^"]+)/;

export const LIVE_HOST = "https://www.paypal.com";
export const SANDBOX_HOST = "https://www.sandbox.paypal.com";

const SANDBOX_DIRECTIVES = ["script-src", "connect-src", "frame-src"];
const CHECKOUT_PATH = /^\/checkout(?:\.html$|\/|$)/;

/** Where Apple looks for the file that proves we own the domain */
export const APPLE_PAY_PATH =
  "/.well-known/apple-developer-merchantid-domain-association";

/**
 * Read that file. PayPal issues one for its sandbox and one for live payments,
 * and the contents must not be edited.
 * @param {boolean} isSandbox - Whether the build uses the PayPal sandbox
 * @returns {Buffer} The file
 */
export function readApplePayFile(isSandbox) {
  const name = isSandbox ? "sandbox" : "live";
  return readFileSync(
    new URL(`./apple-pay/domain-association.${name}`, import.meta.url),
  );
}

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
      SANDBOX_DIRECTIVES.includes(directive.trim().split(/\s+/)[0])
        ? `${directive} ${SANDBOX_HOST}`
        : directive,
    )
    .join(";");
}

/**
 * Security headers for the checkout page on the Express server. The policy is
 * the page's own meta tag plus the directives that only work in a header.
 * scripts/checkout-server.test.mjs compares the result with netlify.toml.
 * @param {string} html - The checkout document that is sent
 * @returns {Record<string, string>} Header values by name
 */
export function checkoutHeaders(html) {
  const csp = html.match(META_CSP)?.[2];
  if (!csp) throw new Error("The checkout page has no security policy");
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-XSS-Protection": "1; mode=block",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
    "Report-To":
      '{"group":"csp-endpoint","max_age":10886400,"endpoints":[{"url":"/api/csp-report"}]}',
    "Content-Security-Policy": `${csp} frame-ancestors 'none'; report-uri /api/csp-report; report-to csp-endpoint;`,
  };
}
