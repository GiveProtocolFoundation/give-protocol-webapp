// The 72-hour hold must be enforced in the database and applied by a job.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "@jest/globals";

const supabaseDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../supabase",
);
const migrationSql = fs.readFileSync(
  path.join(
    supabaseDir,
    "migrations/20261228220000_extend_payout_change_hold.sql",
  ),
  "utf8",
);
const configToml = fs.readFileSync(
  path.join(supabaseDir, "config.toml"),
  "utf8",
);
const cancelSource = fs.readFileSync(
  path.join(supabaseDir, "functions/wallet-designation-cancel/index.ts"),
  "utf8",
);
const confirmSource = fs.readFileSync(
  path.join(supabaseDir, "functions/wallet-designation-confirm/index.ts"),
  "utf8",
);

describe("72-hour payout hold", () => {
  it("rejects a contact hold shorter than 72 hours", () => {
    expect(migrationSql).toContain(
      "effective_at >= hold_started_at + interval '72 hours'",
    );
  });

  it("keeps contact changes away from the browser roles", () => {
    expect(migrationSql).toContain(
      "REVOKE ALL ON public.charity_contact_changes FROM anon, authenticated;",
    );
    expect(migrationSql).toContain(
      "REVOKE ALL ON FUNCTION public.apply_charity_contact_change(UUID) FROM PUBLIC, anon, authenticated;",
    );
  });

  it("limits contact requests in the database, one request at a time", () => {
    expect(migrationSql).toMatch(
      /FOR NO KEY UPDATE;\s+IF \(SELECT count\(\*\)[\s\S]+?>= 5 THEN/,
    );
    expect(migrationSql).toContain(
      "BEFORE INSERT ON public.charity_contact_changes",
    );
  });

  it("lets the web app call confirm and cancel from the email link", () => {
    // supabase-js sends these headers; the browser blocks the call when the
    // function does not allow every one of them.
    for (const source of [confirmSource, cancelSource]) {
      expect(source).toMatch(
        /"Access-Control-Allow-Headers":\s+"authorization, x-client-info, apikey, content-type"/,
      );
    }
  });

  it("does not use up a cancel link before the cancel succeeds", () => {
    expect(cancelSource).not.toContain("used_at: ");
  });

  it("never activates a wallet on the email click", () => {
    expect(confirmSource).toContain('"pending_initial_cooldown"');
    expect(confirmSource).not.toMatch(/wallet_designation_status: "active"/);
    expect(confirmSource).not.toContain("wallet_address: confirmation");
  });

  it.each([
    "wallet-designation-promote-cooldown",
    "wallet-designation-recheck",
  ])("schedules %s, which the gateway lets the job reach", (name) => {
    expect(migrationSql).toContain(`'${name}'`);
    const section = configToml.split(`[functions.${name}]`)[1] ?? "";
    expect(section.split("[functions.")[0]).toContain("verify_jwt = false");
  });
});
