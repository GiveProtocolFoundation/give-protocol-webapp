// Tests for the server-issued wallet challenge module (GP-47, GP-80).
// Runs under Jest; the module has no Deno-specific dependencies.

import { describe, it, expect } from "@jest/globals";
// Real ethers via subpath exports: the bare "ethers" specifier is mapped to a
// mock in jest.config.mjs, and these tests need genuine signatures.
import { Wallet } from "ethers/wallet";
import { verifyMessage } from "ethers/hash";
import {
  allowedChainIds,
  buildChallengeMessage,
  buildStatement,
  checkChallenge,
  generateNonce,
  isContractCode,
  MVP_CHAIN_IDS,
  parseOriginAllowlist,
  resolveOrigin,
  validateChallengeRequest,
  validateVerifyRequest,
  type ChallengeRow,
} from "../../../supabase/functions/_shared/wallet-auth-challenge.ts";

const ADDRESS = "0xAbCdEf0123456789AbCdEf0123456789AbCdEf01";
const NONCE = "a".repeat(64);

const baseInput = {
  domain: "giveprotocol.io",
  address: ADDRESS,
  uri: "https://giveprotocol.io",
  chainId: 8453,
  nonce: NONCE,
  issuedAt: "2026-11-30T03:00:00.000Z",
  expirationTime: "2026-11-30T03:05:00.000Z",
  purpose: "sign_in" as const,
};

describe("buildChallengeMessage", () => {
  it("produces the EIP-4361 layout, byte for byte", () => {
    expect(buildChallengeMessage(baseInput)).toBe(
      [
        "giveprotocol.io wants you to sign in with your Ethereum account:",
        ADDRESS,
        "",
        "Sign in to Give Protocol.",
        "",
        "URI: https://giveprotocol.io",
        "Version: 1",
        "Chain ID: 8453",
        `Nonce: ${NONCE}`,
        "Issued At: 2026-11-30T03:00:00.000Z",
        "Expiration Time: 2026-11-30T03:05:00.000Z",
      ].join("\n"),
    );
  });

  it("binds a link challenge to the account id", () => {
    const message = buildChallengeMessage({
      ...baseInput,
      purpose: "link",
      userId: "11111111-2222-3333-4444-555555555555",
    });
    expect(message).toContain(
      "Link this wallet to Give Protocol account 11111111-2222-3333-4444-555555555555.",
    );
  });

  it("refuses a link statement without an account id", () => {
    expect(() => buildStatement("link")).toThrow();
  });
});

describe("generateNonce", () => {
  it("returns 64 lowercase hex characters, different each time", () => {
    const first = generateNonce();
    const second = generateNonce();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });
});

describe("origin allowlist", () => {
  const allowlist = parseOriginAllowlist(
    " https://giveprotocol.io/ , https://www.giveprotocol.io,, ",
  );

  it("normalises entries", () => {
    expect(allowlist).toEqual([
      "https://giveprotocol.io",
      "https://www.giveprotocol.io",
    ]);
  });

  it("resolves an allowed origin to domain and uri", () => {
    expect(resolveOrigin("https://www.giveprotocol.io", allowlist)).toEqual({
      domain: "www.giveprotocol.io",
      uri: "https://www.giveprotocol.io",
    });
  });

  it("rejects other origins, look-alikes, and a missing header", () => {
    expect(resolveOrigin("https://evil.example", allowlist)).toBeNull();
    expect(
      resolveOrigin("https://giveprotocol.io.evil.example", allowlist),
    ).toBeNull();
    expect(resolveOrigin("http://giveprotocol.io", allowlist)).toBeNull();
    expect(resolveOrigin(null, allowlist)).toBeNull();
    expect(resolveOrigin("not a url", allowlist)).toBeNull();
  });

  it("allows nothing when the env value is empty", () => {
    expect(parseOriginAllowlist(null)).toEqual([]);
    expect(resolveOrigin("https://giveprotocol.io", [])).toBeNull();
  });
});

describe("allowedChainIds", () => {
  it("includes the MVP chains and parsed extras", () => {
    const ids = allowedChainIds("84532, junk, 11155420");
    for (const id of MVP_CHAIN_IDS) expect(ids).toContain(id);
    expect(ids).toContain(84532);
    expect(ids).toContain(11155420);
    expect(ids).not.toContain(10);
  });
});

describe("isContractCode", () => {
  it("treats empty code as an externally owned account", () => {
    expect(isContractCode("0x")).toBe(false);
    expect(isContractCode(null)).toBe(false);
  });

  it("treats EIP-7702 delegated accounts as externally owned", () => {
    expect(isContractCode(`0xef0100${"ab".repeat(20)}`)).toBe(false);
  });

  it("treats other bytecode as a contract wallet", () => {
    expect(isContractCode("0x6080604052")).toBe(true);
  });
});

describe("validateChallengeRequest", () => {
  const ids = allowedChainIds(null);

  it("accepts an EVM address on an MVP chain, defaulting to sign_in", () => {
    expect(
      validateChallengeRequest({ address: ADDRESS, chainId: 8453 }, ids),
    ).toEqual({
      ok: true,
      value: { address: ADDRESS, chainId: 8453, purpose: "sign_in" },
    });
  });

  it("rejects non-EVM addresses with a message about Polkadot and Solana", () => {
    const result = validateChallengeRequest(
      {
        address: "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY",
        chainId: 1,
      },
      ids,
    );
    expect(result).toEqual({
      ok: false,
      error: expect.stringMatching(/Polkadot and Solana/),
    });
  });

  it("rejects unsupported chains and purposes", () => {
    expect(
      validateChallengeRequest({ address: ADDRESS, chainId: 10 }, ids).ok,
    ).toBe(false);
    expect(
      validateChallengeRequest(
        { address: ADDRESS, chainId: 1, purpose: "admin" },
        ids,
      ).ok,
    ).toBe(false);
  });
});

describe("validateVerifyRequest", () => {
  it("accepts nonce and signature only", () => {
    expect(
      validateVerifyRequest({ nonce: NONCE, signature: "0xdead" }).ok,
    ).toBe(true);
  });

  it("rejects any request that carries a client-built message (legacy format)", () => {
    const result = validateVerifyRequest({
      nonce: NONCE,
      signature: "0xdead",
      message:
        "Sign in to Give Protocol.\n\nNonce: x\nTimestamp: 2099-01-01T00:00:00Z",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects malformed nonces and signatures", () => {
    expect(
      validateVerifyRequest({ nonce: "short", signature: "0xdead" }).ok,
    ).toBe(false);
    expect(validateVerifyRequest({ nonce: NONCE, signature: "dead" }).ok).toBe(
      false,
    );
    expect(validateVerifyRequest(null).ok).toBe(false);
  });
});

describe("checkChallenge", () => {
  // Fixed throwaway keys keep the test deterministic. Never use them for funds.
  const wallet = new Wallet(`0x${"11".repeat(32)}`);
  const other = new Wallet(`0x${"22".repeat(32)}`);
  const now = new Date("2026-11-30T03:01:00.000Z");

  const makeRow = (overrides: Partial<ChallengeRow> = {}): ChallengeRow => {
    const message = buildChallengeMessage({
      ...baseInput,
      address: wallet.address,
    });
    return {
      nonce: NONCE,
      purpose: "sign_in",
      address: wallet.address.toLowerCase(),
      chain_id: 8453,
      domain: "giveprotocol.io",
      user_id: null,
      message,
      issued_at: baseInput.issuedAt,
      expires_at: baseInput.expirationTime,
      consumed_at: now.toISOString(),
      ...overrides,
    };
  };

  it("accepts the wallet's signature over the stored message", async () => {
    const row = makeRow();
    const signature = await wallet.signMessage(row.message);
    expect(
      checkChallenge(
        row,
        signature,
        { purpose: "sign_in" },
        verifyMessage,
        now,
      ),
    ).toBeNull();
  });

  it("rejects a signature from another key", async () => {
    const row = makeRow();
    const signature = await other.signMessage(row.message);
    expect(
      checkChallenge(
        row,
        signature,
        { purpose: "sign_in" },
        verifyMessage,
        now,
      ),
    ).toBe("Signature verification failed");
  });

  it("rejects a signature over any text the server did not issue", async () => {
    const row = makeRow();
    // The old client format, with a far-future timestamp (the GP-47 attack).
    const forged = `Sign in to Give Protocol.\n\nNonce: ${NONCE}\nTimestamp: 2099-01-01T00:00:00.000Z`;
    const signature = await wallet.signMessage(forged);
    expect(
      checkChallenge(
        row,
        signature,
        { purpose: "sign_in" },
        verifyMessage,
        now,
      ),
    ).toBe("Signature verification failed");
  });

  it("rejects an expired challenge", async () => {
    const row = makeRow();
    const signature = await wallet.signMessage(row.message);
    const later = new Date("2026-11-30T03:06:00.000Z");
    expect(
      checkChallenge(
        row,
        signature,
        { purpose: "sign_in" },
        verifyMessage,
        later,
      ),
    ).toMatch(/expired/);
  });

  it("does not let a link challenge be used to sign in", async () => {
    const row = makeRow({ purpose: "link", user_id: "user-a" });
    const signature = await wallet.signMessage(row.message);
    expect(
      checkChallenge(
        row,
        signature,
        { purpose: "sign_in" },
        verifyMessage,
        now,
      ),
    ).toBe("Invalid challenge");
  });

  it("does not let another account use a link challenge", async () => {
    const row = makeRow({ purpose: "link", user_id: "user-a" });
    const signature = await wallet.signMessage(row.message);
    expect(
      checkChallenge(
        row,
        signature,
        { purpose: "link", userId: "user-b" },
        verifyMessage,
        now,
      ),
    ).toBe("Invalid challenge");
    expect(
      checkChallenge(
        row,
        signature,
        { purpose: "link", userId: "user-a" },
        verifyMessage,
        now,
      ),
    ).toBeNull();
  });

  it("treats a recovery error as a failed signature", () => {
    const row = makeRow();
    expect(
      checkChallenge(row, "0xdead", { purpose: "sign_in" }, verifyMessage, now),
    ).toBe("Signature verification failed");
  });
});
