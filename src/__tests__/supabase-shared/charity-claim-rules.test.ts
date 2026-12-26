// The claim rules must hold in the database, not only in the edge function.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "@jest/globals";

const migrationSql = fs.readFileSync(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../supabase/migrations/20261226190000_enforce_charity_claim_rules.sql",
  ),
  "utf8",
);

describe("charity claim rules in the database", () => {
  it("drops the version that any signed-in account could call", () => {
    expect(migrationSql).toContain(
      "DROP FUNCTION IF EXISTS public.claim_charity_profile(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);",
    );
  });

  it("lets only the service role claim", () => {
    expect(migrationSql).toMatch(
      /REVOKE ALL ON FUNCTION public\.claim_charity_profile\([^)]*\) FROM PUBLIC, anon, authenticated;/,
    );
    const grants = migrationSql.match(/^GRANT .*$/gm) ?? [];
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatch(/ TO service_role;$/);
  });

  it("holds each account to one organization", () => {
    expect(migrationSql).toMatch(
      /CREATE UNIQUE INDEX \w+\s+ON public\.charity_profiles \(claimed_by\);/,
    );
  });

  it("requires a charity account and locks it for the claim", () => {
    expect(migrationSql).toMatch(
      /p\.user_id = p_user_id AND p\.type = 'charity'\s+FOR UPDATE;/,
    );
  });

  it("claims only a row that is still unclaimed", () => {
    expect(migrationSql).toMatch(
      /WHERE cp\.id = v_profile_id\s+AND cp\.status = 'unclaimed'\s+AND cp\.claimed_by IS NULL;/,
    );
  });

  it("returns no signer or second contact columns", () => {
    const returned = migrationSql.match(
      /RETURNS TABLE \(([\s\S]*?)\)\s*LANGUAGE/,
    );
    expect(returned?.[1]).toContain("claimed_by");
    expect(returned?.[1]).not.toMatch(/authorized_signer|second_contact/);
  });
});
