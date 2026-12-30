/** Security headers and paths of the checkout page */

/** Finds the policy in the meta tag of a document */
export const META_CSP =
  /(http-equiv="Content-Security-Policy"\s*content=")([^"]+)/;

const CHECKOUT_PATH = /^\/checkout(?:\.html$|\/|$)/;

/**
 * Whether a URL path belongs to the checkout page
 * @param {string} path - For example "/checkout/return"
 * @returns {boolean} True for the checkout page
 */
export function isCheckoutPath(path) {
  return CHECKOUT_PATH.test(path);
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
