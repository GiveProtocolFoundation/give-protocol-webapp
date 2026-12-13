import { describe, it, expect, jest, afterEach } from "@jest/globals";
import { classifyWalletCode } from "./walletCodeReader";

describe("classifyWalletCode", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("reports a contract wallet from the first source that answers", async () => {
    const kind = await classifyWalletCode([() => Promise.resolve("0x6080")]);
    expect(kind).toBe("contract");
  });

  it("reports an ordinary account for empty code", async () => {
    const kind = await classifyWalletCode([() => Promise.resolve("0x")]);
    expect(kind).toBe("eoa");
  });

  it("moves on when a source fails", async () => {
    const kind = await classifyWalletCode([
      () => Promise.reject(new Error("rpc down")),
      () => Promise.resolve("0x6080"),
    ]);
    expect(kind).toBe("contract");
  });

  it("moves on when a source never answers", async () => {
    jest.useFakeTimers();
    const hanging = new Promise<string>(() => {
      // Never settles, like an unanswered WalletConnect request
    });
    const result = classifyWalletCode(
      [() => hanging, () => Promise.resolve("0x6080")],
      1000,
    );
    await jest.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe("contract");
  });

  it("returns unknown when every source fails", async () => {
    const kind = await classifyWalletCode([
      () => Promise.reject(new Error("rpc down")),
    ]);
    expect(kind).toBe("unknown");
  });
});
