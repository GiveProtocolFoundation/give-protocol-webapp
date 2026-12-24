/**
 * Checks a deployed site (PCI DSS 11.6.1): each page must come with exactly one
 * Content-Security-Policy header, the one in netlify.toml, and the checkout
 * page must run only its own scripts. Apple's domain file must arrive unchanged.
 *
 * Usage: node scripts/check-checkout-headers.mjs https://host [--preview]
 * With --preview the checkout policy must also allow the PayPal sandbox, and
 * the toolbar that Netlify adds to previews is accepted.
 */

import { readFileSync } from "node:fs";
import { get } from "node:https";
import {
  addSandbox,
  APPLE_PAY_PATH,
  readApplePayFile,
} from "./checkout-csp.mjs";

const [origin, mode] = process.argv.slice(2);
if (!origin) throw new Error("Give the site to check, e.g. https://host");

const PAGES = [
  { path: "/", rule: "/*", isCheckout: false },
  { path: "/checkout", rule: "/checkout", isCheckout: true },
  { path: "/checkout/return", rule: "/checkout/*", isCheckout: true },
  { path: "/checkout.html", rule: "/checkout.html", isCheckout: true },
];
// Hosts can add scripts only for browsers, so ask as a browser does. Netlify
// leaves its toolbar out when the Accept header is missing.
const BROWSER_HEADERS = {
  accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
};
const OWN_SCRIPT = /\bsrc="\/assets\/checkout-[\w.-]+\.js"/;
const NETLIFY_TOOLBAR = '<script async src="/.netlify/scripts/cdp">';
const toml = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");

/** Read the policy that netlify.toml sets for a header rule */
function readExpected({ rule, isCheckout }) {
  const block = toml
    .split("[[headers]]")
    .find((entry) => entry.includes(`for = "${rule}"`));
  const csp = block.match(/Content-Security-Policy = "([^"]+)"/)[1];
  return isCheckout && mode === "--preview" ? addSandbox(csp) : csp;
}

/** Find scripts of a checkout document that are not its own bundle */
function findForeignScripts(body) {
  return [...body.matchAll(/<script\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter(
      (tag) =>
        !OWN_SCRIPT.test(tag) &&
        !(mode === "--preview" && tag === NETLIFY_TOOLBAR),
    );
}

/** Download a page, keeping repeated headers apart */
function download(url) {
  return new Promise((resolve, reject) => {
    get(url, { headers: BROWSER_HEADERS }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        const { statusCode, headersDistinct } = response;
        resolve({ statusCode, headers: headersDistinct, body });
      });
    }).on("error", reject);
  });
}

const problems = [];
for (const page of PAGES) {
  const { statusCode, headers, body } = await download(origin + page.path);
  const policies = headers["content-security-policy"] ?? [];
  const isCheckoutDocument = body.includes("/assets/checkout-");
  const problem =
    (statusCode !== 200 && `status ${statusCode}`) ||
    (policies.length !== 1 && `${policies.length} CSP headers`) ||
    (policies[0] !== readExpected(page) && `wrong policy: ${policies[0]}`) ||
    (isCheckoutDocument !== page.isCheckout && "wrong document") ||
    (isCheckoutDocument &&
      findForeignScripts(body).length > 0 &&
      `unlisted scripts: ${findForeignScripts(body).join(" ")}`) ||
    (!headers["strict-transport-security"] && "other headers are missing");
  if (problem) problems.push(`${page.path}: ${problem}`);
  else console.log(`✓ ${page.path}`);
}

// Apple refuses a redirect, and a missing file would come back as the app.
const file = await download(origin + APPLE_PAY_PATH);
const isExpectedFile =
  file.statusCode === 200 &&
  file.body === readApplePayFile(mode === "--preview").toString();
if (isExpectedFile) console.log(`✓ ${APPLE_PAY_PATH}`);
else problems.push(`${APPLE_PAY_PATH}: wrong file (${file.statusCode})`);

if (problems.length > 0) {
  throw new Error(`Header check FAILED:\n- ${problems.join("\n- ")}`);
}
console.log(`PASSED: ${origin} sends one correct policy per page`);
