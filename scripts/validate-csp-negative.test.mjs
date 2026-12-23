/**
 * Negative tests for validate-csp.mjs: each case breaks one file for a moment
 * and expects the validator to fail. Run via:
 * node scripts/validate-csp-negative.test.mjs
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { SANDBOX_HOST } from "./checkout-csp.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHECKOUT_FRAMES = "frame-src https://www.paypal.com";

/** Cases: what is wrong, the file, the text to find and its replacement */
const CASES = [
  ...["script-src", "style-src", "font-src", "connect-src", "frame-src"].map(
    (directive) => [
      `an unlisted ${directive} source in the app`,
      "index.html",
      `${directive} 'self'`,
      `${directive} 'self' https://evil.example.com`,
    ],
  ),
  [
    "drift in the SecurityManager policy",
    "src/utils/security/index.ts",
    "https://fonts.reown.com",
    "https://evil-security.example.com",
  ],
  [
    "an unlisted script source on checkout",
    "checkout.html",
    "script-src 'self'",
    "script-src 'self' https://evil.example.com",
  ],
  [
    "the PayPal sandbox on checkout",
    "checkout.html",
    CHECKOUT_FRAMES,
    `${CHECKOUT_FRAMES} ${SANDBOX_HOST}`,
  ],
  [
    "the PayPal sandbox in a checkout header",
    "netlify.toml",
    CHECKOUT_FRAMES,
    `${CHECKOUT_FRAMES} ${SANDBOX_HOST}`,
  ],
  [
    "Google Tag Manager on checkout",
    "checkout.html",
    "script-src 'self'",
    "script-src 'self' https://www.googletagmanager.com",
  ],
  [
    "a missing checkout rule",
    "netlify.toml",
    'for = "/checkout/*"',
    'for = "/checkout-old/*"',
  ],
  [
    "a checkout rule before the global rule",
    "netlify.toml",
    'for = "/*"',
    'for = "/checkout.html"',
  ],
  [
    "drift in the nginx checkout policy",
    "nginx.conf",
    CHECKOUT_FRAMES,
    "frame-src https://evil.example.com",
  ],
];

/** Run the validator and tell whether it passed */
function validates() {
  try {
    execSync("node scripts/validate-csp.mjs", { cwd: root, stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

let failures = 0;

/** Print a result and count a failure */
function report(isOk, message) {
  console.log(`${isOk ? "✓" : "✗ NEGATIVE TEST FAILED:"} ${message}`);
  if (!isOk) failures++;
}

for (const [name, file, find, replacement] of CASES) {
  const path = resolve(root, file);
  const original = readFileSync(path, "utf8");
  if (!original.includes(find)) {
    report(false, `cannot set up ${name}`);
    continue;
  }
  try {
    writeFileSync(path, original.replace(find, replacement), "utf8");
    report(!validates(), `validator rejects ${name}`);
  } finally {
    writeFileSync(path, original, "utf8");
  }
}
report(validates(), "validator passes with clean files");

if (failures > 0) throw new Error("CSP negative test FAILED");
console.log("\nAll negative tests passed.");
