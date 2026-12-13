/**
 * CSP consistency validator — ensures all CSP locations match the canonical
 * meta tag in index.html AND that every script-src/frame-src/connect-src/font-src
 * source is listed in the payment-page script inventory (scripts/csp-inventory.json).
 *
 * Checked locations: index.html, nginx.conf, vercel.json, netlify.toml and
 * src/utils/security/index.ts (the SecurityManager runtime reference).
 *
 * Run via `node scripts/validate-csp.mjs`.
 *
 * Exits 0 on success, throws if any location diverges, contains forbidden
 * tokens, or includes an unlisted source.
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

// ── helpers ──────────────────────────────────────────────────────────────────

/** Normalise a raw CSP string so whitespace differences don't cause false negatives */
function normalise(raw) {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .sort()
    .join("; ");
}

/**
 * Parse the sources from a named directive in a raw CSP string.
 * Returns an array of source tokens (e.g. ["'self'", "https://example.com"]).
 */
function parseDirectiveSources(csp, directive) {
  const match = csp.match(new RegExp(`${directive}\\s+([^;]+)`));
  if (!match) return [];
  return match[1].trim().split(/\s+/);
}

/** Extract the CSP value from the index.html meta tag (canonical) */
function extractFromIndexHtml() {
  const html = readFileSync(resolve(root, "index.html"), "utf8");
  const match = html.match(
    /http-equiv="Content-Security-Policy"\s*content="([^"]+)"/s,
  );
  if (!match) throw new Error("Could not find CSP meta tag in index.html");
  return match[1];
}

/** Extract the CSP from nginx.conf add_header directive */
function extractFromNginx() {
  const conf = readFileSync(resolve(root, "nginx.conf"), "utf8");
  const match = conf.match(
    /add_header\s+Content-Security-Policy\s+"([^"]+)"\s+always;/s,
  );
  if (!match) throw new Error("Could not find CSP header in nginx.conf");
  return match[1];
}

/** Extract the CSP from vercel.json headers */
function extractFromVercel() {
  const json = JSON.parse(readFileSync(resolve(root, "vercel.json"), "utf8"));
  const globalHeaders = json.headers?.find(
    (h) => h.source === "/(.*)",
  )?.headers;
  if (!globalHeaders) throw new Error("No global headers in vercel.json");
  const csp = globalHeaders.find((h) => h.key === "Content-Security-Policy");
  if (!csp) throw new Error("No CSP header in vercel.json");
  return csp.value;
}

/** Extract the CSP from netlify.toml headers */
function extractFromNetlify() {
  const toml = readFileSync(resolve(root, "netlify.toml"), "utf8");
  const match = toml.match(/Content-Security-Policy\s*=\s*"([^"]+)"/s);
  if (!match) throw new Error("Could not find CSP header in netlify.toml");
  return match[1];
}

/** Extract the CSP from the SecurityManager runtime reference */
function extractFromSecurityManager() {
  const source = readFileSync(
    resolve(root, "src/utils/security/index.ts"),
    "utf8",
  );
  const match = source.match(/"Content-Security-Policy":\s*`([\s\S]*?)`/);
  if (!match) {
    throw new Error("Could not find CSP in src/utils/security/index.ts");
  }
  return match[1];
}

// ── main ─────────────────────────────────────────────────────────────────────

const FORBIDDEN_SCRIPT_TOKENS = ["'unsafe-inline'", "'unsafe-eval'"];
// Directives valid only on HTTP-served CSPs — meta tags ignore them per spec.
// See GIV-328 violation-reporting setup.
const HTTP_ONLY_DIRECTIVES = ["report-uri", "report-to", "frame-ancestors"];
let failures = 0;

console.log("CSP Consistency & Inventory Validator");
console.log("=====================================\n");

// 1. Extract canonical CSP
const canonical = extractFromIndexHtml();
console.log("✓ Canonical CSP extracted from index.html");

const normCanonical = normalise(canonical);

// 2. Forbidden-token check on canonical script-src
const scriptSrc = canonical.match(/script-src\s+([^;]+)/)?.[1] || "";
for (const token of FORBIDDEN_SCRIPT_TOKENS) {
  if (scriptSrc.includes(token)) {
    console.error(`✗ FORBIDDEN: index.html script-src contains ${token}`);
    failures++;
  }
}

// 3. Compare other locations
const locations = [
  { name: "nginx.conf", extract: extractFromNginx },
  { name: "vercel.json", extract: extractFromVercel },
  { name: "netlify.toml", extract: extractFromNetlify },
  {
    name: "src/utils/security/index.ts",
    extract: extractFromSecurityManager,
  },
];

for (const loc of locations) {
  try {
    const raw = loc.extract();
    const norm = normalise(raw);

    // Check forbidden tokens
    const locScriptSrc = raw.match(/script-src\s+([^;]+)/)?.[1] || "";
    for (const token of FORBIDDEN_SCRIPT_TOKENS) {
      if (locScriptSrc.includes(token)) {
        console.error(`✗ FORBIDDEN: ${loc.name} script-src contains ${token}`);
        failures++;
      }
    }

    // Check consistency with canonical — report-uri/report-to/frame-ancestors
    // are valid only on HTTP-served CSPs (meta tags ignore them), so they're
    // permitted as extras in non-meta locations.
    const canonDirs = new Set(normCanonical.split("; "));
    const locDirs = new Set(norm.split("; "));
    const missing = [];
    const extra = [];
    for (const d of canonDirs) {
      if (!locDirs.has(d)) missing.push(d);
    }
    for (const d of locDirs) {
      if (canonDirs.has(d)) continue;
      const name = d.split(" ")[0];
      if (HTTP_ONLY_DIRECTIVES.includes(name)) continue;
      extra.push(d);
    }
    if (missing.length === 0 && extra.length === 0) {
      console.log(`✓ ${loc.name} matches canonical`);
    } else {
      console.error(`✗ ${loc.name} DIVERGES from canonical`);
      for (const d of missing) console.error(`  missing in ${loc.name}: ${d}`);
      for (const d of extra) console.error(`  extra in ${loc.name}:   ${d}`);
      failures++;
    }
  } catch (e) {
    console.error(`✗ ${loc.name}: ${e.message}`);
    failures++;
  }
}

// 4. Inventory allowlist check (G4)
console.log("\nInventory Allowlist Check");
console.log("------------------------");

const inventory = JSON.parse(
  readFileSync(resolve(__dirname, "csp-inventory.json"), "utf8"),
);

const CHECKED_DIRECTIVES = [
  "script-src",
  "frame-src",
  "connect-src",
  "font-src",
];

for (const directive of CHECKED_DIRECTIVES) {
  const allowed = new Set(Object.keys(inventory[directive] || {}));
  const actual = parseDirectiveSources(canonical, directive);
  let unlisted = 0;

  for (const source of actual) {
    if (allowed.has(source)) continue;
    console.error(
      `✗ UNLISTED: ${directive} contains "${source}" which is not in csp-inventory.json`,
    );
    unlisted++;
    failures++;
  }
  if (unlisted === 0) {
    console.log(
      `✓ ${directive}: all ${actual.length} source(s) are in the inventory`,
    );
  }
}

// 5. Summary
console.log();
if (failures > 0) {
  throw new Error(`CSP validation FAILED — ${failures} issue(s) found.`);
}
console.log(
  "PASSED — all CSP locations are consistent, hardened, and inventoried.",
);
