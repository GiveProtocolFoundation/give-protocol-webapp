// Regression tests for attest-fiat-donation environment validation and
// Moonbase/Moonbeam removal across Supabase Edge Functions.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll, jest } from "@jest/globals";
import {
  SUPPORTED_ATTESTATION_CHAINS,
  loadAttestationEnvConfig,
} from "../../../supabase/functions/_shared/attestation-config.ts";

const FUNCTIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../supabase/functions",
);

/** Minimal Headers polyfill for Jest environments without Fetch globals. */
class SimpleHeaders {
  private readonly map = new Map<string, string>();
  constructor(init: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(init)) {
      this.map.set(k.toLowerCase(), v);
    }
  }
  get(name: string): string | null {
    return this.map.get(name.toLowerCase()) ?? null;
  }
}

/** Minimal Response polyfill for Jest environments without Fetch globals. */
class MockResponse {
  readonly status: number;
  readonly headers: SimpleHeaders;
  private readonly rawBody: string;
  constructor(
    body: string,
    init?: { status?: number; headers?: Record<string, string> },
  ) {
    this.rawBody = body;
    this.status = init?.status ?? 200;
    this.headers = new SimpleHeaders(init?.headers ?? {});
  }
  json(): Promise<unknown> {
    return Promise.resolve(JSON.parse(this.rawBody) as unknown);
  }
}

beforeAll(() => {
  if (typeof globalThis.Response === "undefined") {
    (globalThis as unknown as { Response: unknown }).Response = MockResponse;
  }
});

const BASE_VALID_ENV: Record<string, string> = {
  SUPABASE_URL: "https://example.supabase.co", // skipcq: SCT-A000 - Test placeholder URL, not a real endpoint
  SUPABASE_SERVICE_ROLE_KEY: "mock-service-role-key", // skipcq: SCT-A000 - Test placeholder, not a real secret
  ATTESTATION_RPC_URL: "https://mainnet.base.org",
  ATTESTATION_CONTRACT_ADDRESS: "0x1111111111111111111111111111111111111111", // skipcq: SCT-A000 - Test placeholder address, not a real secret
  ATTESTER_PRIVATE_KEY: "mock-attester-key", // skipcq: SCT-A000 - Test placeholder, not a real secret
  ATTESTATION_CHAIN: "base",
};

function makeEnvReader(
  overrides: Record<string, string> = {},
  omitKeys: string[] = [],
): (key: string) => string | undefined {
  const envMap = new Map<string, string>(
    Object.entries({ ...BASE_VALID_ENV, ...overrides }),
  );
  for (const key of omitKeys) {
    envMap.delete(key);
  }
  return (key: string) => envMap.get(key);
}

describe("attest-fiat-donation: loadAttestationEnvConfig", () => {
  it("returns 503 and logs ATTESTATION_CHAIN when ATTESTATION_CHAIN is unset", async () => {
    const errorSpy = jest.fn();
    const result = loadAttestationEnvConfig(
      makeEnvReader({}, ["ATTESTATION_CHAIN"]),
      { logger: { error: errorSpy } },
    );

    expect(result).toBeInstanceOf(Response);
    const res = result as Response;
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({
      success: false,
      error: "Attestation service not configured",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("ATTESTATION_CHAIN"),
    );
  });

  it.each(["", "   "])(
    "returns 503 and logs ATTESTATION_CHAIN when ATTESTATION_CHAIN is blank (%j)",
    async (blankValue) => {
      const errorSpy = jest.fn();
      const result = loadAttestationEnvConfig(
        makeEnvReader({ ATTESTATION_CHAIN: blankValue }),
        { logger: { error: errorSpy } },
      );

      expect(result).toBeInstanceOf(Response);
      const res = result as Response;
      expect(res.status).toBe(503);
      await expect(res.json()).resolves.toEqual({
        success: false,
        error: "Attestation service not configured",
      });
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("ATTESTATION_CHAIN"),
      );
    },
  );

  it.each([
    "moonbase",
    "moonbeam",
    "MOONBASE",
    "Moonbeam",
    "polkadot",
    "solana",
    "unknown-chain",
  ])(
    "returns 503 and rejects unsupported ATTESTATION_CHAIN %s",
    async (badChain) => {
      const errorSpy = jest.fn();
      const result = loadAttestationEnvConfig(
        makeEnvReader({ ATTESTATION_CHAIN: badChain }),
        { logger: { error: errorSpy } },
      );

      expect(result).toBeInstanceOf(Response);
      const res = result as Response;
      expect(res.status).toBe(503);
      await expect(res.json()).resolves.toEqual({
        success: false,
        error: "Attestation service not configured",
      });
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("ATTESTATION_CHAIN"),
      );
    },
  );

  it.each([...SUPPORTED_ATTESTATION_CHAINS])(
    "proceeds and returns normalized config for supported EVM chain %s",
    (chain) => {
      const errorSpy = jest.fn();
      const result = loadAttestationEnvConfig(
        makeEnvReader({ ATTESTATION_CHAIN: chain }),
        { logger: { error: errorSpy } },
      );

      expect(result).not.toBeInstanceOf(Response);
      expect(result).toEqual({
        supabaseUrl: BASE_VALID_ENV.SUPABASE_URL,
        supabaseKey: BASE_VALID_ENV.SUPABASE_SERVICE_ROLE_KEY,
        rpcUrl: BASE_VALID_ENV.ATTESTATION_RPC_URL,
        contractAddress: BASE_VALID_ENV.ATTESTATION_CONTRACT_ADDRESS,
        privateKey: BASE_VALID_ENV.ATTESTER_PRIVATE_KEY,
        chain,
      });
      expect(errorSpy).not.toHaveBeenCalled();
    },
  );

  it("normalizes surrounding whitespace and uppercase on valid ATTESTATION_CHAIN values", () => {
    const result = loadAttestationEnvConfig(
      makeEnvReader({ ATTESTATION_CHAIN: "  Polygon  " }),
    );

    expect(result).not.toBeInstanceOf(Response);
    expect((result as { chain: string }).chain).toBe("polygon");
  });

  it("does not include moonbase or moonbeam in SUPPORTED_ATTESTATION_CHAINS", () => {
    expect(SUPPORTED_ATTESTATION_CHAINS.has("moonbase")).toBe(false);
    expect(SUPPORTED_ATTESTATION_CHAINS.has("moonbeam")).toBe(false);
    expect(SUPPORTED_ATTESTATION_CHAINS.has("base")).toBe(true);
    expect(SUPPORTED_ATTESTATION_CHAINS.has("polygon")).toBe(true);
    expect(SUPPORTED_ATTESTATION_CHAINS.has("ethereum")).toBe(true);
    expect(SUPPORTED_ATTESTATION_CHAINS.has("arbitrum")).toBe(true);
    expect(SUPPORTED_ATTESTATION_CHAINS.has("avalanche")).toBe(true);
  });

  it("continues failing closed with 503 when other required secrets are missing", async () => {
    const errorSpy = jest.fn();
    const missingRpc = loadAttestationEnvConfig(
      makeEnvReader({}, ["ATTESTATION_RPC_URL"]),
      { logger: { error: errorSpy } },
    );

    expect(missingRpc).toBeInstanceOf(Response);
    expect((missingRpc as Response).status).toBe(503);
    await expect((missingRpc as Response).json()).resolves.toEqual({
      success: false,
      error: "Attestation service not configured",
    });

    const missingSupabase = loadAttestationEnvConfig(
      makeEnvReader({}, ["SUPABASE_URL"]),
      { logger: { error: errorSpy } },
    );
    expect(missingSupabase).toBeInstanceOf(Response);
    expect((missingSupabase as Response).status).toBe(503);
    await expect((missingSupabase as Response).json()).resolves.toEqual({
      success: false,
      error: "Service unavailable",
    });
  });
});

describe("Edge Function Moonbase/Moonbeam cleanup contracts", () => {
  it("attest-fiat-donation delegates env loading to _shared/attestation-config.ts without a moonbase fallback", () => {
    const source = fs.readFileSync(
      path.join(FUNCTIONS_DIR, "attest-fiat-donation", "index.ts"),
      "utf8",
    );
    expect(source).toMatch(
      /from\s+['"]\.\.\/_shared\/attestation-config\.ts['"]/,
    );
    expect(source).toContain("loadAttestationEnvConfig(");
    expect(source).not.toMatch(/moonbase|moonbeam/i);
  });

  it("verify-wallet-control removes Moonbeam (1284) and Moonbase (1287) RPC entries and rejects unsupported chains cleanly", () => {
    const source = fs.readFileSync(
      path.join(FUNCTIONS_DIR, "verify-wallet-control", "index.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/\b1284\b/);
    expect(source).not.toMatch(/\b1287\b/);
    expect(source).not.toMatch(/moonbase|moonbeam/i);
    expect(source).toContain('code: "UNSUPPORTED_CHAIN"');
    expect(source).toContain("is not supported");
    expect(source).toContain("body.chain_id");
  });

  it("wallet-designation-recheck skips pending rows on unsupported (legacy Moonbase) chains and checks the rest on their own chain", () => {
    const source = fs.readFileSync(
      path.join(FUNCTIONS_DIR, "wallet-designation-recheck", "index.ts"),
      "utf8",
    );
    expect(source).toContain("if (!allowedChains.includes(pending.chain_id))");
    expect(source).toContain("chainId: pending.chain_id");
    expect(source).toContain('outcome: "skipped"');
    expect(source).toContain('reason: "unsupported_chain"');
  });
});

describe("attest-fiat-donation caller check", () => {
  it("refuses callers other than our own before reading or signing anything", () => {
    const source = fs.readFileSync(
      path.join(FUNCTIONS_DIR, "attest-fiat-donation/index.ts"),
      "utf8",
    );
    const check = source.indexOf("isScheduledCall(req, env.supabaseKey)");
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(source.indexOf("await fetchPendingDonations("));
  });
});
