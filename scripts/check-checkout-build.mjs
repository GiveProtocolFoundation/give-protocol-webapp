/**
 * Checks the built checkout page (PCI DSS 6.4.3): it may run only its own
 * scripts, and none of them may contain analytics, session replay, wallet code
 * or the PayPal sandbox. Apple's domain file must be the live one.
 *
 * Run after `npm run build:spa`: node scripts/check-checkout-build.mjs
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPLE_PAY_PATH,
  readApplePayFile,
  SANDBOX_HOST,
} from "./checkout-csp.mjs";

const dist = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const OWN_SCRIPT = /^\/assets\/checkout-[\w.-]+\.js$/;
const FORBIDDEN = {
  "Google Analytics": /googletagmanager|google-analytics/,
  "Sentry session replay": /replaysSessionSampleRate|replayIntegration/,
  "wallet code": /walletconnect|eth_requestAccounts/i,
};

const html = readFileSync(resolve(dist, "checkout.html"), "utf8");
const problems = [];
const queue = [];

for (const [tag, attributes] of html.matchAll(/<script\b([^>]*)>/gi)) {
  const src = attributes.match(/\bsrc="([^"]+)"/)?.[1];
  if (src && OWN_SCRIPT.test(src)) queue.push(src);
  else problems.push(`unlisted script in checkout.html: ${tag}`);
}
if (queue.length === 0) problems.push("checkout.html loads no script");
for (const [, href] of html.matchAll(
  /rel="modulepreload"[^>]*href="([^"]+)"/g,
)) {
  queue.push(href);
}

const seen = new Set();
const texts = { "checkout.html": html };
while (queue.length > 0) {
  const path = queue.pop();
  if (seen.has(path)) continue;
  seen.add(path);
  if (!OWN_SCRIPT.test(path)) {
    problems.push(`checkout loads a script of the app: ${path}`);
    continue;
  }
  const code = readFileSync(resolve(dist, `.${path}`), "utf8");
  texts[path] = code;
  for (const [, file] of code.matchAll(
    /["'](?:\.\/|\/?assets\/)([\w.-]+\.js)["']/g,
  )) {
    queue.push(`/assets/${file}`);
  }
}

for (const [path, text] of Object.entries(texts)) {
  for (const [name, pattern] of Object.entries(FORBIDDEN)) {
    if (pattern.test(text)) problems.push(`${name} found in ${path}`);
  }
  if (text.includes(SANDBOX_HOST)) {
    problems.push(`PayPal sandbox found in ${path}`);
  }
}

if (
  !readFileSync(resolve(dist, `.${APPLE_PAY_PATH}`)).equals(
    readApplePayFile(false),
  )
) {
  problems.push("Apple's domain file is not the live one");
}

if (problems.length > 0) {
  throw new Error(`Checkout build check FAILED:\n- ${problems.join("\n- ")}`);
}
console.log(`PASSED: checkout.html runs only ${[...seen].join(", ")}`);
