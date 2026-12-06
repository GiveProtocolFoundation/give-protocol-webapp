/**
 * Prod-build check for Sentry replay suppression (MVP-SEC-06 / G7).
 *
 * Verifies against the compiled production bundle in dist/ that:
 *   1. Phase A initializes with replaysSessionSampleRate: 0 and
 *      replaysOnErrorSampleRate: 0 (replay disabled site-wide by default).
 *   2. No non-zero replaysSessionSampleRate or replaysOnErrorSampleRate
 *      is present in any first-party app bundle.
 *   3. Consent-gated replay enables privacy masking (maskAllText + blockAllMedia).
 *
 * Build with a DSN so Vite does not dead-code-eliminate Sentry.init():
 *   VITE_SENTRY_DSN=https://public@o0.ingest.sentry.io/0 npm run build:spa
 *   npm run check:replay-suppression
 */

import { readdirSync, readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");
const distDir = resolve(root, "dist");

let foundSessionRateZero = false;
let foundErrorRateZero = false;
let foundPrivacyMasking = false;
let failures = 0;

console.log("Sentry Replay Suppression Check (MVP-SEC-06 / G7)");
console.log("=================================================\n");

// Check dist directory exists
try {
  readdirSync(distDir);
} catch {
  throw new Error(
    "dist/ directory not found. Run `VITE_SENTRY_DSN=https://public@o0.ingest.sentry.io/0 npm run build:spa` first.",
  );
}

const NON_ZERO_SESSION_RATE =
  /replaysSessionSampleRate\s*:\s*(?!0(?:\b|[^\d.]))[\d.]+/g;
const NON_ZERO_ERROR_RATE =
  /replaysOnErrorSampleRate\s*:\s*(?!0(?:\b|[^\d.]))[\d.]+/g;

// Walk dist/ to inspect first-party JS chunks (skip vendor chunks containing Sentry SDK internals)
function walkDir(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(fullPath);
    } else if (entry.name.endsWith(".js") && !entry.name.startsWith("vendor")) {
      const content = readFileSync(fullPath, "utf8");

      // Fail if any non-zero replay sample rate exists in first-party app code
      const nonZeroSession = content.match(NON_ZERO_SESSION_RATE);
      if (nonZeroSession) {
        console.error(
          `✗ NON-ZERO replay rate found in ${entry.name}: ${nonZeroSession.join(", ")}`,
        );
        failures++;
      }
      const nonZeroError = content.match(NON_ZERO_ERROR_RATE);
      if (nonZeroError) {
        console.error(
          `✗ NON-ZERO error replay rate found in ${entry.name}: ${nonZeroError.join(", ")}`,
        );
        failures++;
      }

      // Verify Phase A replay rates are explicitly 0
      if (/replaysSessionSampleRate\s*:\s*0(?:\b|[^\d.])/.test(content)) {
        console.log(
          `✓ Phase A session replay disabled (replaysSessionSampleRate:0) in ${entry.name}`,
        );
        foundSessionRateZero = true;
      }
      if (/replaysOnErrorSampleRate\s*:\s*0(?:\b|[^\d.])/.test(content)) {
        console.log(
          `✓ Phase A error replay disabled (replaysOnErrorSampleRate:0) in ${entry.name}`,
        );
        foundErrorRateZero = true;
      }

      // Verify consent-gated replay uses full masking
      if (
        /maskAllText\s*:\s*(?:!0|true)/.test(content) &&
        /blockAllMedia\s*:\s*(?:!0|true)/.test(content)
      ) {
        console.log(
          `✓ Phase B replay privacy masking (maskAllText + blockAllMedia) found in ${entry.name}`,
        );
        foundPrivacyMasking = true;
      }
    }
  }
}

walkDir(distDir);

if (!foundSessionRateZero) {
  console.error(
    "✗ replaysSessionSampleRate:0 NOT found in first-party dist/ chunks — ensure build ran with VITE_SENTRY_DSN set and Phase A replay is disabled",
  );
  failures++;
}

if (!foundErrorRateZero) {
  console.error(
    "✗ replaysOnErrorSampleRate:0 NOT found in first-party dist/ chunks — ensure Phase A error replay is disabled",
  );
  failures++;
}

if (!foundPrivacyMasking) {
  console.error(
    "✗ maskAllText/blockAllMedia NOT found in first-party dist/ chunks",
  );
  failures++;
}

console.log();
if (failures > 0) {
  throw new Error(`Replay suppression check FAILED (${failures} issue(s))`);
}
console.log(
  "PASSED — Sentry replay is disabled by default in the production build and privacy-masked when consent-gated.",
);
