// Regression tests for GIV-1112 (GIV-398 / GIV-1050 follow-up):
// Ensures charity_profiles SECURITY DEFINER RPCs never return full table rows
// or authorized_signer_* / second_contact_* PII to anon or authenticated callers.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import { getCharityProfileByEin } from "../../services/charityProfileService";

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../supabase/migrations",
);
const GIV1112_MIGRATION =
  "20261204000000_giv1112_charity_profiles_rpc_pii_projection.sql";

const PII_COLUMNS = [
  "authorized_signer_name",
  "authorized_signer_title",
  "authorized_signer_email",
  "authorized_signer_phone",
  "second_contact_name",
  "second_contact_email",
  "second_contact_verified_at",
] as const;

describe("GIV-1112: charity_profiles SECURITY DEFINER RPC PII protection", () => {
  const migrationSql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, GIV1112_MIGRATION),
    "utf8",
  );

  it("does not define any RETURNS SETOF charity_profiles function in the GIV-1112 migration", () => {
    expect(migrationSql).not.toMatch(
      /RETURNS\s+SETOF\s+(?:public\.)?charity_profiles/i,
    );
  });

  it("drops and recreates all three charity_profiles RPCs with explicit RETURNS TABLE projections", () => {
    const rpcs = [
      "get_or_create_charity_profile",
      "claim_charity_profile",
      "claim_charity_profile_by_signer_email",
    ];

    for (const rpc of rpcs) {
      expect(migrationSql).toMatch(
        new RegExp(
          `DROP\\s+FUNCTION\\s+IF\\s+EXISTS\\s+public\\.${rpc}\\(`,
          "i",
        ),
      );
      expect(migrationSql).toMatch(
        new RegExp(
          `CREATE\\s+FUNCTION\\s+public\\.${rpc}\\([\\s\\S]*?RETURNS\\s+TABLE\\s*\\(`,
          "i",
        ),
      );
    }
  });

  it("excludes all authorized_signer_* and second_contact_* PII columns from every RETURNS TABLE block", () => {
    const returnsTableBlocks = [
      ...migrationSql.matchAll(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/gi),
    ];

    expect(returnsTableBlocks).toHaveLength(3);

    for (const match of returnsTableBlocks) {
      const columnsBlock = match[1];
      for (const piiCol of PII_COLUMNS) {
        expect(columnsBlock).not.toMatch(new RegExp(`\\b${piiCol}\\b`, "i"));
      }
    }
  });

  it("excludes all PII columns from every RETURN QUERY SELECT projection", () => {
    const returnQueryBlocks = [
      ...migrationSql.matchAll(
        /RETURN\s+QUERY\s+SELECT([\s\S]*?)FROM\s+charity_profiles/gi,
      ),
    ];

    expect(returnQueryBlocks).toHaveLength(3);

    for (const match of returnQueryBlocks) {
      const selectList = match[1];
      for (const piiCol of PII_COLUMNS) {
        expect(selectList).not.toMatch(new RegExp(`\\b${piiCol}\\b`, "i"));
      }
    }
  });

  it("revokes PUBLIC EXECUTE on all three RPCs and keeps anon off claim_* RPCs", () => {
    expect(migrationSql).toMatch(
      /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.get_or_create_charity_profile\(TEXT\)\s+FROM\s+PUBLIC;/i,
    );
    expect(migrationSql).toMatch(
      /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.claim_charity_profile\(TEXT,\s*TEXT,\s*TEXT,\s*TEXT,\s*TEXT,\s*TEXT,\s*TEXT\)\s+FROM\s+PUBLIC,\s*anon;/i,
    );
    expect(migrationSql).toMatch(
      /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.claim_charity_profile_by_signer_email\(\)\s+FROM\s+PUBLIC,\s*anon;/i,
    );
  });

  it("includes migration-time assertions for table/column PII grants and full-row SECURITY DEFINER RPCs", () => {
    expect(migrationSql).toMatch(/has_table_privilege\(/);
    expect(migrationSql).toMatch(/has_column_privilege\(/);
    expect(migrationSql).toMatch(/has_function_privilege\(/);
    expect(migrationSql).toMatch(
      /prorettype\s*=\s*'public\.charity_profiles'::regtype/,
    );
    for (const piiCol of PII_COLUMNS) {
      expect(migrationSql).toContain(`'${piiCol}'`);
    }
  });

  it("ensures no migration after GIV-1112 re-introduces RETURNS SETOF charity_profiles", () => {
    const laterMigrations = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((name) => name.endsWith(".sql") && name > GIV1112_MIGRATION)
      .sort();

    for (const file of laterMigrations) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      expect(sql).not.toMatch(
        /RETURNS\s+SETOF\s+(?:public\.)?charity_profiles/i,
      );
    }
  });

  describe("anon call path via getCharityProfileByEin", () => {
    beforeEach(() => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockReset();
    });

    it("returns the public projection without authorized_signer_* or second_contact_* keys", async () => {
      const publicProjectionRow = {
        id: "cp-giv1112",
        ein: "99-9991112",
        name: "Public Charity",
        mission: "Public mission",
        location: "Austin, TX",
        website: "https://example.org",
        logo_url: null,
        banner_image_url: null,
        photo_1_url: null,
        photo_2_url: null,
        photo_urls: [],
        ntee_code: "B20",
        founded: null,
        irs_status: "501(c)(3)",
        employees: null,
        status: "unclaimed",
        nominations_count: 0,
        interested_donors_count: 0,
        public_contact_email: "info@example.org",
        public_contact_phone: null,
        claimed_by: null,
        claimed_at: null,
        verified_at: null,
        created_at: "2026-12-04T00:00:00Z",
        updated_at: "2026-12-04T00:00:00Z",
        wallet_address: null,
        wallet_type: null,
        wallet_kind: null,
        payment_processor: null,
        wallet_designation_status: "unset",
        wallet_designated_at: null,
        pending_wallet_address: null,
        pending_wallet_kind: null,
        pending_wallet_started_at: null,
        pending_wallet_effective_at: null,
        pending_wallet_reminder_24h_at: null,
        pending_wallet_reminder_48h_at: null,
      };

      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: [publicProjectionRow],
        error: null,
      });

      const profile = await getCharityProfileByEin("99-9991112");

      expect(supabase.rpc).toHaveBeenCalledWith(
        "get_or_create_charity_profile",
        { lookup_ein: "99-9991112" },
      );
      expect(profile).not.toBeNull();
      expect(profile?.ein).toBe("99-9991112");
      expect(profile?.public_contact_email).toBe("info@example.org");

      for (const piiCol of PII_COLUMNS) {
        expect(profile).not.toHaveProperty(piiCol);
      }
    });
  });
});
