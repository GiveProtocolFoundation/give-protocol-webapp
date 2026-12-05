import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PLATFORM_FEE_BPS, PLATFORM_FEE_PERCENT } from "./platformFee";

/**
 * Guard test (GIV-1057 / ac-4):
 * Fails if any i18n locale file or `src/` source file states a hardcoded
 * platform/protocol fee percentage that conflicts with the single source of
 * truth in `src/config/platformFee.ts`.
 */

const currentFile = fileURLToPath(import.meta.url);
const currentDir = dirname(currentFile);
const srcDir = resolve(currentDir, "..");
const localesDir = resolve(srcDir, "i18n/resources");

/** Recursively collects non-test `.ts`/`.tsx` files under `dir`. */
function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === "node_modules" ||
        entry.name === "__tests__" ||
        entry.name === "test-utils"
      ) {
        continue;
      }
      results.push(...collectSourceFiles(fullPath));
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".test.tsx") &&
      !entry.name.endsWith(".spec.ts") &&
      !entry.name.endsWith(".spec.tsx")
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Matches any numeric percentage adjacent to platform/protocol fee terminology
 * across English and translated locale strings (e.g. `0% platform fee`,
 * `1% protocol fee`, `2.5% platform fee`, `0% Plattformgebühr`,
 * `平台费用为0%`, `プラットフォーム手数料は0%`).
 */
const CONFLICTING_FEE_PATTERNS: readonly RegExp[] = [
  /(\d+(?:\.\d+)?)\s*%\s*(?:platform|protocol)\s+fee/giu,
  /(?:platform|protocol)\s+fee[^.\n]{0,30}?(\d+(?:\.\d+)?)\s*%/giu,
  /(\d+(?:\.\d+)?)\s*%\s*(?:Plattformgebühr|de\s+tarifa\s+de\s+plataforma|de\s+frais\s+de\s+plateforme|प्लेटफ़ॉर्म\s+शुल्क)/giu,
  /(?:رسوم\s+منصة|プラットフォーム手数料は|플랫폼\s+수수료|ค่าธรรมเนียมแพลตฟอร์ม|Phí\s+nền\s+tảng|平台费用为|平台手續費為)\s*(\d+(?:\.\d+)?)\s*%/giu,
];

describe("Platform fee single-source-of-truth guard", () => {
  it("exports a valid recorded rate matching governance decision dec_0mw1jr9sb5ar650jkt4qrgn2m", () => {
    expect(PLATFORM_FEE_BPS).toBe(50);
    expect(PLATFORM_FEE_PERCENT).toBe(0.5);
  });

  it("has no locale file stating a literal platform fee percentage different from PLATFORM_FEE_PERCENT", () => {
    const localeFiles = readdirSync(localesDir)
      .filter((f) => f.endsWith(".ts") && f !== "index.ts")
      .sort();

    expect(localeFiles.length).toBeGreaterThanOrEqual(12);

    const violations: string[] = [];

    for (const file of localeFiles) {
      const content = readFileSync(join(localesDir, file), "utf-8");
      for (const pattern of CONFLICTING_FEE_PATTERNS) {
        pattern.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(content)) !== null) {
          const numericPct = Number(match[1]);
          if (numericPct !== PLATFORM_FEE_PERCENT) {
            violations.push(
              `src/i18n/resources/${file}: "${match[0]}" (found ${numericPct}%, expected {{percentage}}% / ${PLATFORM_FEE_PERCENT}%)`,
            );
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("has no src/ file stating a hardcoded platform/protocol fee percentage different from PLATFORM_FEE_PERCENT", () => {
    const files = collectSourceFiles(srcDir);
    const violations: string[] = [];

    for (const fullPath of files) {
      const rel = relative(srcDir, fullPath).split(sep).join("/");
      // Skip the config module itself (its doc comments explain formatting examples).
      if (rel === "config/platformFee.ts") continue;

      const content = readFileSync(fullPath, "utf-8");
      for (const pattern of CONFLICTING_FEE_PATTERNS) {
        pattern.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(content)) !== null) {
          const numericPct = Number(match[1]);
          if (numericPct !== PLATFORM_FEE_PERCENT) {
            violations.push(
              `src/${rel}: "${match[0]}" (found ${numericPct}%, expected ${PLATFORM_FEE_PERCENT}%)`,
            );
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
