import { describe, it, expect, jest, afterEach } from "@jest/globals";
import {
  waitForSignature,
  isContractWalletCode,
  isSafeDesignationChain,
  chainName,
  PENDING_SAFE_SIGNATURE,
  isJsonRpcSender,
  isSigningUnsupportedError,
  sendSafeProofTransaction,
} from "./safeDesignation";

describe("waitForSignature", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("returns the signature when it arrives in time", async () => {
    await expect(
      waitForSignature(Promise.resolve("0xsig"), 1000),
    ).resolves.toEqual({
      status: "signed",
      signature: "0xsig",
    });
  });

  it("reports waiting when the Safe is still collecting owners", async () => {
    jest.useFakeTimers();
    const never = new Promise<string>(() => {
      // Never settles: the other owners have not signed yet
    });
    const result = waitForSignature(never, 1000);
    jest.advanceTimersByTime(1000);
    await expect(result).resolves.toEqual({ status: "waiting" });
  });

  it("passes a rejection through", async () => {
    await expect(
      waitForSignature(Promise.reject(new Error("user rejected")), 1000),
    ).rejects.toThrow("user rejected");
  });
});

describe("isContractWalletCode", () => {
  it("treats empty code as an ordinary account", () => {
    expect(isContractWalletCode("0x")).toBe(false);
    expect(isContractWalletCode("0x0")).toBe(false);
    expect(isContractWalletCode(null)).toBe(false);
  });

  it("treats an EIP-7702 delegation as an ordinary account", () => {
    expect(
      isContractWalletCode("0xef01001234567890123456789012345678901234567890"),
    ).toBe(false);
  });

  it("treats Safe proxy bytecode as a contract wallet", () => {
    expect(isContractWalletCode("0x608060405273ffffffffffffffff")).toBe(true);
  });
});

describe("isSafeDesignationChain", () => {
  it("accepts the launch chains", () => {
    for (const id of [8453, 1, 42161, 137, 43114]) {
      expect(isSafeDesignationChain(id)).toBe(true);
    }
  });

  it("rejects other chains and a missing chain", () => {
    expect(isSafeDesignationChain(56)).toBe(false);
    expect(isSafeDesignationChain(null)).toBe(false);
  });

  it("uses 0x as the pending placeholder", () => {
    expect(PENDING_SAFE_SIGNATURE).toBe("0x");
  });
});

describe("chainName", () => {
  it("names every Safe designation chain", () => {
    expect(chainName(8453)).toBe("Base");
    expect(chainName(137)).toBe("Polygon");
  });

  it("returns null for an unknown or missing chain", () => {
    expect(chainName(56)).toBeNull();
    expect(chainName(null)).toBeNull();
  });
});

describe("isSigningUnsupportedError", () => {
  it("recognises wallets that cannot sign messages", () => {
    expect(
      isSigningUnsupportedError(
        new Error("Missing or invalid. request() method: personal_sign"),
      ),
    ).toBe(true);
    expect(isSigningUnsupportedError({ code: 5101 })).toBe(true);
    expect(isSigningUnsupportedError({ code: 4200 })).toBe(true);
    expect(isSigningUnsupportedError({ code: -32601 })).toBe(true);
    expect(isSigningUnsupportedError(new Error("Method not found"))).toBe(true);
    expect(isSigningUnsupportedError(new Error("Unsupported method"))).toBe(
      true,
    );
  });

  it("does not treat a declined request as unsupported", () => {
    expect(
      isSigningUnsupportedError(new Error("User rejected the request")),
    ).toBe(false);
    expect(isSigningUnsupportedError({ code: 4001 })).toBe(false);
    expect(isSigningUnsupportedError(null)).toBe(false);
  });
});

describe("sendSafeProofTransaction", () => {
  const tx = { to: "0xTarget", value: "0x0", data: "0xabcd" };

  it("sends eth_sendTransaction raw and returns the wallet's hash", async () => {
    const send = jest.fn((_m: string, _p: unknown[]) =>
      Promise.resolve<unknown>("0xhash"),
    );
    await expect(
      sendSafeProofTransaction({ send }, "0xSafe", tx),
    ).resolves.toBe("0xhash");
    expect(send).toHaveBeenCalledWith("eth_sendTransaction", [
      { from: "0xSafe", to: "0xTarget", value: "0x0", data: "0xabcd" },
    ]);
  });

  it("fails when the wallet returns no hash", async () => {
    const send = jest.fn((_m: string, _p: unknown[]) =>
      Promise.resolve<unknown>(null),
    );
    await expect(
      sendSafeProofTransaction({ send }, "0xSafe", tx),
    ).rejects.toThrow("did not return");
  });

  it("detects providers that can send raw requests", () => {
    expect(isJsonRpcSender({ send: () => Promise.resolve() })).toBe(true);
    expect(isJsonRpcSender({ getCode: () => Promise.resolve("0x") })).toBe(
      false,
    );
    expect(isJsonRpcSender(null)).toBe(false);
  });
});
