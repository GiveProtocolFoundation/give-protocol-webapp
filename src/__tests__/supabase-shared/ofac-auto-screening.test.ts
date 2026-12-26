// Regression tests verifying automatic OFAC sanctions screening triggers
// across wallet attribution (MVP-CHR-07) and charity onboarding (MVP-CHR-01).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "@jest/globals";

const FUNCTIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../supabase/functions",
);

function readFunction(relativePath: string): string {
  return fs.readFileSync(path.join(FUNCTIONS_DIR, relativePath), "utf8");
}

describe("Automatic OFAC screening triggers (MVP-CHR-01 / MVP-CHR-07)", () => {
  describe("_shared/ofac-screening.ts", () => {
    it("exports screenAndRecordSanctions and collectOfficerNames", () => {
      const src = readFunction("_shared/ofac-screening.ts");
      expect(src).toContain("export function collectOfficerNames");
      expect(src).toContain("export async function screenAndRecordSanctions");
      expect(src).toContain('.from("charity_sanctions_screens")');
    });
  });

  describe("wallet-designation-submit (W1 fail-closed)", () => {
    const src = readFunction("wallet-designation-submit/index.ts");

    it("screens candidate wallet and officers via screenAndRecordSanctions", () => {
      expect(src).toContain("screenAndRecordSanctions");
      expect(src).toContain('flow: "wallet_attribution"');
      expect(src).toContain("wallets: [nonce.candidate_address]");
      expect(src).toContain("profile.authorized_signer_name");
      expect(src).toContain("profile.second_contact_name");
    });

    it("fails closed on flagged (403) and unavailable/unrecorded (503) before persisting or emailing", () => {
      const screenIndex = src.indexOf("screenAndRecordSanctions(");
      const pendingSigIndex = src.indexOf(
        "wallet_designation_pending_contract_sigs",
      );
      const promoteIndex = src.indexOf("promoteToPendingEmail(");

      expect(screenIndex).toBeGreaterThan(0);
      expect(screenIndex).toBeLessThan(pendingSigIndex);
      expect(screenIndex).toBeLessThan(promoteIndex);

      expect(src).toContain('code: "sanctions_flagged"');
      expect(src).toContain("403");
      expect(src).toContain('code: "sanctions_unavailable"');
      expect(src).toContain("503");
    });
  });

  describe("wallet-designation-promote-cooldown (W1 cooldown re-check)", () => {
    const src = readFunction("wallet-designation-promote-cooldown/index.ts");

    it("re-screens pending_wallet_address before promoting to active and skips on flag/unavailable", () => {
      const screenIndex = src.indexOf("screenAndRecordSanctions(");
      const promoteUpdateIndex = src.indexOf(
        "wallet_address: profile.pending_wallet_address",
      );

      expect(screenIndex).toBeGreaterThan(0);
      expect(screenIndex).toBeLessThan(promoteUpdateIndex);
      expect(src).toContain('flow: "wallet_attribution"');
      expect(src).toContain("wallets: [profile.pending_wallet_address]");
      expect(src).toContain('reason: "sanctions_flagged"');
      expect(src).toContain('reason: "sanctions_unavailable"');
    });
  });

  describe("charity-claim (O2 server-side onboarding screen)", () => {
    const src = readFunction("charity-claim/index.ts");

    it("claims for the authenticated user through the service role and screens via screenAndRecordSanctions", () => {
      expect(src).toContain('serviceClient.rpc(\n    "claim_charity_profile"');
      expect(src).toContain("p_user_id: user.id");
      expect(src).toContain("screenAndRecordSanctions");
      expect(src).toContain('flow: "charity_onboarding"');
      expect(src).toContain(
        "collectOfficerNames(body.signerName, body.secondContactName)",
      );
    });

    it("refuses non-charity accounts and second organizations before claiming", () => {
      const claimIndex = src.indexOf(
        'serviceClient.rpc(\n    "claim_charity_profile"',
      );
      expect(src.indexOf('account.data?.type !== "charity"')).toBeGreaterThan(
        0,
      );
      expect(src.indexOf('account.data?.type !== "charity"')).toBeLessThan(
        claimIndex,
      );
      expect(src.indexOf("heldProfiles.length > 0")).toBeLessThan(claimIndex);
    });
  });

  describe("ofac-screen", () => {
    it("delegates recording to the shared screenAndRecordSanctions helper", () => {
      const src = readFunction("ofac-screen/index.ts");
      expect(src).toContain("screenAndRecordSanctions");
    });
  });
});
