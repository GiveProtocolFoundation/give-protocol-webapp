/**
 * CSP consistency validator.
 *
 * The site serves two documents, each with its own policy: the app (index.html)
 * and the checkout page (checkout.html). The meta tag in each document is
 * canonical. This script checks that:
 *   - every other location of a policy matches its meta tag: netlify.toml,
 *     vercel.json, nginx.conf and, for the app only, src/utils/security/index.ts
 *   - no policy allows inline or evaluated scripts
 *   - every source is listed for its document in scripts/csp-inventory.json
 *   - the checkout policy allows no analytics and no PayPal sandbox
 *   - checkout rules come after the global rule, because the last match wins
 *
 * Run via `node scripts/validate-csp.mjs`. Exits 0 on success, throws otherwise.
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SANDBOX_HOST } from "./checkout-csp.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

// ── helpers ──────────────────────────────────────────────────────────────────

/** Read a file of the repository */
function read(path) {
  return readFileSync(resolve(root, path), "utf8");
}

/** Return the first group of a match, or throw when a policy is missing */
function capture(text, pattern, what) {
  const match = text.match(pattern);
  if (!match) throw new Error(`Could not find ${what}`);
  return match[1];
}

/** Split a CSP into directives, with whitespace normalised */
function parseDirectives(csp) {
  return csp
    .replace(/\s+/g, " ")
    .split(";")
    .map((directive) => directive.trim())
    .filter(Boolean);
}

/** Return the sources of one directive */
function parseDirectiveSources(csp, name) {
  const directive = parseDirectives(csp).find(
    (entry) => entry.split(" ")[0] === name,
  );
  return directive ? directive.split(" ").slice(1) : [];
}

/** Extract the CSP from the meta tag of an HTML document */
function fromMeta(file) {
  return capture(
    read(file),
    /http-equiv="Content-Security-Policy"\s*content="([^"]+)"/s,
    `the CSP meta tag in ${file}`,
  );
}

const NGINX_CSP = /add_header\s+Content-Security-Policy\s+"([^"]+)"\s+always;/s;
const NGINX_CHECKOUT = /location ~ \^\/checkout[^\n]*\{\n([\s\S]*?)\n {4}\}/;

/** Extract the server-wide CSP from nginx.conf */
function appFromNginx() {
  const conf = read("nginx.conf").replace(NGINX_CHECKOUT, "");
  return capture(conf, NGINX_CSP, "the CSP header in nginx.conf");
}

/** Extract the CSP from the checkout location in nginx.conf */
function checkoutFromNginx() {
  const block = capture(
    read("nginx.conf"),
    NGINX_CHECKOUT,
    "the checkout location in nginx.conf",
  );
  return capture(block, NGINX_CSP, "the checkout CSP in nginx.conf");
}

/** List the header rules of vercel.json that set a CSP, in file order */
function vercelRules() {
  return JSON.parse(read("vercel.json")).headers.flatMap((rule) => {
    const header = rule.headers.find(
      ({ key }) => key === "Content-Security-Policy",
    );
    return header ? [{ path: rule.source, csp: header.value }] : [];
  });
}

/** List the header rules of netlify.toml that set a CSP, in file order */
function netlifyRules() {
  return read("netlify.toml")
    .split("[[headers]]")
    .slice(1)
    .flatMap((block) => {
      const csp = block.match(/Content-Security-Policy\s*=\s*"([^"]+)"/)?.[1];
      return csp
        ? [
            {
              path: capture(block, /for\s*=\s*"([^"]+)"/, "a header path"),
              csp,
            },
          ]
        : [];
    });
}

/** Return the policy of one path, which must come after the global rule */
function ruleFor(rules, path) {
  const index = rules.findIndex((rule) => rule.path === path);
  if (index < 0) throw new Error(`no CSP rule for ${path}`);
  if (index > 0 && !["/*", "/(.*)"].includes(rules[0].path)) {
    throw new Error("the global rule must come first");
  }
  if (rules.filter((rule) => rule.path === path).length > 1) {
    throw new Error(`more than one CSP rule for ${path}`);
  }
  return rules[index].csp;
}

/** Extract the CSP from the SecurityManager runtime reference */
function fromSecurityManager() {
  return capture(
    read("src/utils/security/index.ts"),
    /"Content-Security-Policy":\s*`([\s\S]*?)`/,
    "the CSP in src/utils/security/index.ts",
  );
}

// ── documents ────────────────────────────────────────────────────────────────

const DOCUMENTS = [
  {
    name: "app",
    file: "index.html",
    forbiddenSources: [],
    locations: {
      "nginx.conf": appFromNginx,
      "vercel.json": () => ruleFor(vercelRules(), "/(.*)"),
      "netlify.toml": () => ruleFor(netlifyRules(), "/*"),
      "src/utils/security/index.ts": fromSecurityManager,
    },
  },
  {
    name: "checkout",
    file: "checkout.html",
    forbiddenSources: [SANDBOX_HOST, "google-analytics", "googletagmanager"],
    locations: {
      "nginx.conf /checkout": checkoutFromNginx,
      ...Object.fromEntries(
        ["/checkout", "/checkout/(.*)", "/checkout.html"].map((path) => [
          `vercel.json ${path}`,
          () => ruleFor(vercelRules(), path),
        ]),
      ),
      ...Object.fromEntries(
        ["/checkout", "/checkout/*", "/checkout.html"].map((path) => [
          `netlify.toml ${path}`,
          () => ruleFor(netlifyRules(), path),
        ]),
      ),
    },
  },
];

const FORBIDDEN_SCRIPT_TOKENS = ["'unsafe-inline'", "'unsafe-eval'"];
// Directives valid only on HTTP-served CSPs — meta tags ignore them per spec.
// See GIV-328 violation-reporting setup.
const HTTP_ONLY_DIRECTIVES = ["report-uri", "report-to", "frame-ancestors"];
const CHECKED_DIRECTIVES = [
  "script-src",
  "style-src",
  "img-src",
  "font-src",
  "connect-src",
  "frame-src",
  "form-action",
];

// ── main ─────────────────────────────────────────────────────────────────────

const inventory = JSON.parse(read("scripts/csp-inventory.json"));
let failures = 0;

/** Report one problem */
function fail(message) {
  console.error(`✗ ${message}`);
  failures++;
}

/** Report sources that a policy must never contain */
function checkForbidden(location, csp, forbiddenSources) {
  for (const token of FORBIDDEN_SCRIPT_TOKENS) {
    if (parseDirectiveSources(csp, "script-src").includes(token)) {
      fail(`FORBIDDEN: ${location} script-src contains ${token}`);
    }
  }
  for (const source of forbiddenSources) {
    if (csp.includes(source)) {
      fail(`FORBIDDEN: ${location} contains ${source}`);
    }
  }
}

/** Report the differences between a location and the canonical policy */
function checkMirror(location, csp, canonical) {
  const expected = new Set(parseDirectives(canonical));
  const actual = new Set(parseDirectives(csp));
  const missing = [...expected].filter((entry) => !actual.has(entry));
  const extra = [...actual].filter(
    (entry) =>
      !expected.has(entry) &&
      !HTTP_ONLY_DIRECTIVES.includes(entry.split(" ")[0]),
  );
  if (missing.length === 0 && extra.length === 0) {
    console.log(`✓ ${location} matches its meta tag`);
    return;
  }
  fail(`${location} DIVERGES from its meta tag`);
  for (const entry of missing) console.error(`  missing: ${entry}`);
  for (const entry of extra) console.error(`  extra:   ${entry}`);
}

/** Report sources that are not in the inventory of the document */
function checkInventory(document, canonical) {
  for (const directive of CHECKED_DIRECTIVES) {
    const allowed = Object.keys(inventory[document.name][directive] ?? {});
    const sources = parseDirectiveSources(canonical, directive);
    const unlisted = sources.filter((source) => !allowed.includes(source));
    for (const source of unlisted) {
      fail(
        `UNLISTED: ${document.file} ${directive} contains "${source}" which is not in csp-inventory.json`,
      );
    }
    if (unlisted.length === 0) {
      console.log(`✓ ${directive}: ${sources.length} source(s) in inventory`);
    }
  }
}

for (const document of DOCUMENTS) {
  console.log(`\n${document.name} (${document.file})`);
  const canonical = fromMeta(document.file);
  checkForbidden(document.file, canonical, document.forbiddenSources);
  for (const [location, extract] of Object.entries(document.locations)) {
    try {
      const csp = extract();
      checkForbidden(location, csp, document.forbiddenSources);
      checkMirror(location, csp, canonical);
    } catch (error) {
      fail(`${location}: ${error.message}`);
    }
  }
  checkInventory(document, canonical);
}

console.log();
if (failures > 0) {
  throw new Error(`CSP validation FAILED — ${failures} issue(s) found.`);
}
console.log(
  "PASSED — all CSP locations are consistent, hardened, and inventoried.",
);
