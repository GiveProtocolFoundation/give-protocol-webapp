// Runs under Jest; the module has no Deno-specific imports.
import { describe, it, expect } from "@jest/globals";
import {
  allowedDesignationChainIds,
  resolveDesignationChainId,
  designationRpcUrl,
  safeMessagesUrl,
  findPreparedSafeSignature,
  utf8ToHex,
  isContractWalletCode,
  DEFAULT_DESIGNATION_CHAIN_ID,
} from "../../../supabase/functions/_shared/designation-chains.ts";
import { SAFE_DESIGNATION_CHAIN_IDS } from "../../utils/safeDesignation";

const SAFE = "0x0AAaF7A627D4529D5d5E77BCf369C4f29c4fAC02";

describe("allowedDesignationChainIds", () => {
  it("includes every launch chain", () => {
    const ids = allowedDesignationChainIds("");
    for (const id of [8453, 1, 42161, 137, 43114]) {
      expect(ids).toContain(id);
    }
  });

  it("adds extra chains from the env value and ignores junk", () => {
    const ids = allowedDesignationChainIds("84532, abc, ,-3");
    expect(ids).toContain(84532);
    expect(ids).not.toContain(-3);
  });

  it("matches the portal's list of Safe chains", () => {
    expect([...allowedDesignationChainIds(null)].sort()).toEqual(
      [...SAFE_DESIGNATION_CHAIN_IDS].sort(),
    );
  });
});

describe("resolveDesignationChainId", () => {
  const allowed = allowedDesignationChainIds("");

  it("defaults to Base for older clients", () => {
    const olderClientBody: { chainId?: number } = {};
    expect(resolveDesignationChainId(olderClientBody.chainId, allowed)).toEqual(
      {
        ok: true,
        chainId: DEFAULT_DESIGNATION_CHAIN_ID,
      },
    );
    expect(resolveDesignationChainId(null, allowed)).toEqual({
      ok: true,
      chainId: 8453,
    });
  });

  it("accepts a supported chain as number or string", () => {
    expect(resolveDesignationChainId(137, allowed)).toEqual({
      ok: true,
      chainId: 137,
    });
    expect(resolveDesignationChainId("42161", allowed)).toEqual({
      ok: true,
      chainId: 42161,
    });
  });

  it("rejects an unsupported chain with the list of networks", () => {
    const result = resolveDesignationChainId(56, allowed);
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining("Polygon"),
    });
    expect(JSON.stringify(result)).toContain("Arbitrum");
  });

  it("rejects a non-numeric chain", () => {
    expect(resolveDesignationChainId("base", allowed).ok).toBe(false);
    expect(resolveDesignationChainId(1.5, allowed).ok).toBe(false);
  });
});

describe("designationRpcUrl", () => {
  const env =
    (vars: Record<string, string>) =>
    (name: string): string | undefined =>
      vars[name];

  it("prefers the per-chain designation secret", () => {
    expect(
      designationRpcUrl(
        137,
        env({ DESIGNATION_RPC_URL_137: "https://paid/poly" }),
      ),
    ).toBe("https://paid/poly");
  });

  it("keeps using BASE_RPC_URL for Base", () => {
    expect(
      designationRpcUrl(8453, env({ BASE_RPC_URL: "https://paid/base" })),
    ).toBe("https://paid/base");
  });

  it("falls back to the wallet-auth secret, then the public RPC", () => {
    expect(
      designationRpcUrl(
        42161,
        env({ WALLET_AUTH_RPC_URL_42161: "https://wa/arb" }),
      ),
    ).toBe("https://wa/arb");
    expect(designationRpcUrl(43114, env({}))).toBe(
      "https://api.avax.network/ext/bc/C/rpc",
    );
  });

  it("returns undefined for an unknown chain", () => {
    expect(designationRpcUrl(999999, env({}))).toBeUndefined();
  });
});

describe("safeMessagesUrl", () => {
  it("builds the Safe Transaction Service URL for each launch chain", () => {
    expect(safeMessagesUrl(8453, SAFE)).toBe(
      `https://api.safe.global/tx-service/base/api/v1/safes/${SAFE}/messages/?ordering=-created&limit=20`,
    );
    expect(safeMessagesUrl(137, SAFE)).toContain("/tx-service/pol/");
    expect(safeMessagesUrl(42161, SAFE)).toContain("/tx-service/arb1/");
    expect(safeMessagesUrl(43114, SAFE)).toContain("/tx-service/avax/");
    expect(safeMessagesUrl(1, SAFE)).toContain("/tx-service/eth/");
  });

  it("returns null where Safe runs no service", () => {
    expect(safeMessagesUrl(999999, SAFE)).toBeNull();
  });
});

describe("findPreparedSafeSignature", () => {
  const message =
    "Give Protocol — Designate official charity wallet\n\nNonce: ab";

  it("finds the combined signature for the message as sent", () => {
    expect(
      findPreparedSafeSignature(
        [
          { message: "something else", preparedSignature: "0xother" },
          { message, preparedSignature: "0xcombined" },
        ],
        message,
      ),
    ).toBe("0xcombined");
  });

  it("matches the hex-encoded form of the message", () => {
    expect(
      findPreparedSafeSignature(
        [
          {
            message: utf8ToHex(message).toUpperCase().replace("0X", "0x"),
            preparedSignature: "0xhex",
          },
        ],
        message,
      ),
    ).toBe("0xhex");
  });

  it("ignores messages that are not fully signed yet", () => {
    expect(
      findPreparedSafeSignature(
        [
          { message, preparedSignature: null },
          { message, preparedSignature: "0x" },
        ],
        message,
      ),
    ).toBeNull();
  });

  it("ignores typed-data messages", () => {
    expect(
      findPreparedSafeSignature(
        [{ message: { types: {} }, preparedSignature: "0x1" }],
        message,
      ),
    ).toBeNull();
  });
});

describe("utf8ToHex", () => {
  it("encodes multi-byte characters", () => {
    expect(utf8ToHex("—")).toBe("0xe28094");
  });
});

describe("isContractWalletCode (server copy)", () => {
  it("matches the portal's rules", () => {
    expect(isContractWalletCode("0x")).toBe(false);
    expect(isContractWalletCode("0xef0100aa")).toBe(false);
    expect(isContractWalletCode("0x6080")).toBe(true);
  });
});
