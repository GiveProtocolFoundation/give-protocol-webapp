import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** The marker that stands in for the real signing certificate until release. */
const PLACEHOLDER = "REPLACE_WITH_SIGNING_CERT_SHA256";
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

interface AssetLinkStatement {
  relation: string[];
  target: {
    namespace: string;
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

/**
 * Reads the Digital Asset Links file that the website serves.
 * @returns The parsed statements
 */
function loadStatements(): AssetLinkStatement[] {
  const file = resolve(process.cwd(), "public/.well-known/assetlinks.json");
  return JSON.parse(readFileSync(file, "utf8")) as AssetLinkStatement[];
}

describe("public/.well-known/assetlinks.json", () => {
  it("names the Android app for App Links and passkeys", () => {
    const [statement] = loadStatements();
    expect(statement.target.namespace).toBe("android_app");
    expect(statement.target.package_name).toBe("io.giveprotocol.app");
    expect(statement.relation).toEqual([
      "delegate_permission/common.handle_all_urls",
      "delegate_permission/common.get_login_creds",
    ]);
  });

  it("holds only real SHA-256 fingerprints or the explicit placeholder", () => {
    for (const { target } of loadStatements()) {
      expect(target.sha256_cert_fingerprints.length).toBeGreaterThan(0);
      for (const value of target.sha256_cert_fingerprints) {
        // The placeholder is not a valid fingerprint, so Android rejects the
        // statement: App Links and passkeys fail closed until a real one is set.
        expect(value === PLACEHOLDER || FINGERPRINT.test(value)).toBe(true);
      }
    }
  });
});
