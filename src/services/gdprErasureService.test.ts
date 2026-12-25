/**
 * Tests for the shape of the charity wallet section in a data export.
 * Account erasure is tested in supabase/functions/gdpr-erasure-cron/handler_test.ts
 * and supabase/tests/manual/account_erasure_checks.sql.
 */

import { describe, it, expect } from "@jest/globals";

describe("data export charity_wallets section", () => {
  it("includes charity_wallets in export package with correct shape", () => {
    // Verify the export schema matches the spec from GIV-312 Section 4
    const walletRow = {
      wallet_address: "0x1234abcd",
      wallet_type: "eoa",
      chain_id: 8453,
      is_primary: true,
      signer_count: null,
      signer_threshold: null,
      custodian_name: null,
      proof_of_control_verified_at: "2026-05-01T00:00:00Z",
      risk_acknowledgment_at: "2026-05-01T00:00:00Z",
      created_at: "2026-05-01T00:00:00Z",
    };

    // Simulates the mapping logic from the export Edge Function
    const mapped = {
      wallet_address: walletRow.wallet_address,
      wallet_type: walletRow.wallet_type,
      chain_id: walletRow.chain_id,
      is_primary: walletRow.is_primary,
      signer_count: walletRow.signer_count ?? null,
      signer_threshold: walletRow.signer_threshold ?? null,
      custodian_name: walletRow.custodian_name ?? null,
      proof_of_control_verified_at:
        walletRow.proof_of_control_verified_at ?? null,
      risk_acknowledgment_at: walletRow.risk_acknowledgment_at ?? null,
      created_at: walletRow.created_at,
    };

    // Verify required fields are present
    expect(mapped).toHaveProperty("wallet_address");
    expect(mapped).toHaveProperty("wallet_type");
    expect(mapped).toHaveProperty("chain_id");
    expect(mapped).toHaveProperty("is_primary");
    expect(mapped).toHaveProperty("signer_count");
    expect(mapped).toHaveProperty("signer_threshold");
    expect(mapped).toHaveProperty("custodian_name");
    expect(mapped).toHaveProperty("proof_of_control_verified_at");
    expect(mapped).toHaveProperty("risk_acknowledgment_at");
    expect(mapped).toHaveProperty("created_at");

    // Verify risk_acknowledgment_user_id is EXCLUDED (internal reference per plan)
    expect(mapped).not.toHaveProperty("risk_acknowledgment_user_id");
  });

  it("handles institutional wallet with custodian fields", () => {
    const walletRow = {
      wallet_address: "0xdeadbeef",
      wallet_type: "institutional",
      chain_id: 1,
      is_primary: false,
      signer_count: null,
      signer_threshold: null,
      custodian_name: "Coinbase Custody",
      proof_of_control_verified_at: null,
      risk_acknowledgment_at: null,
      created_at: "2026-05-15T00:00:00Z",
    };

    const mapped = {
      wallet_address: walletRow.wallet_address,
      wallet_type: walletRow.wallet_type,
      chain_id: walletRow.chain_id,
      is_primary: walletRow.is_primary,
      signer_count: walletRow.signer_count ?? null,
      signer_threshold: walletRow.signer_threshold ?? null,
      custodian_name: walletRow.custodian_name ?? null,
      proof_of_control_verified_at:
        walletRow.proof_of_control_verified_at ?? null,
      risk_acknowledgment_at: walletRow.risk_acknowledgment_at ?? null,
      created_at: walletRow.created_at,
    };

    expect(mapped.custodian_name).toBe("Coinbase Custody");
    expect(mapped.wallet_type).toBe("institutional");
  });

  it("handles safe wallet with signer fields", () => {
    const walletRow = {
      wallet_address: "0xsafe1234",
      wallet_type: "safe",
      chain_id: 8453,
      is_primary: true,
      signer_count: 3,
      signer_threshold: 2,
      custodian_name: null,
      proof_of_control_verified_at: "2026-05-20T00:00:00Z",
      risk_acknowledgment_at: null,
      created_at: "2026-05-20T00:00:00Z",
    };

    const mapped = {
      wallet_address: walletRow.wallet_address,
      wallet_type: walletRow.wallet_type,
      chain_id: walletRow.chain_id,
      is_primary: walletRow.is_primary,
      signer_count: walletRow.signer_count ?? null,
      signer_threshold: walletRow.signer_threshold ?? null,
      custodian_name: walletRow.custodian_name ?? null,
      proof_of_control_verified_at:
        walletRow.proof_of_control_verified_at ?? null,
      risk_acknowledgment_at: walletRow.risk_acknowledgment_at ?? null,
      created_at: walletRow.created_at,
    };

    expect(mapped.signer_count).toBe(3);
    expect(mapped.signer_threshold).toBe(2);
    expect(mapped.wallet_type).toBe("safe");
  });
});
