import { describe, it, expect } from "@jest/globals";
import {
  WalletConnectionCancelledError,
  isWalletConnectionCancelled,
} from "./errors";

describe("wallet connection errors", () => {
  it("recognises a cancelled connection", () => {
    const error = new WalletConnectionCancelledError();
    expect(error.message).toBe("Connection request cancelled");
    expect(isWalletConnectionCancelled(error)).toBe(true);
  });

  it("recognises a cancellation by name after re-wrapping", () => {
    const wrapped = new Error("Connection request cancelled");
    wrapped.name = new WalletConnectionCancelledError().name;
    expect(isWalletConnectionCancelled(wrapped)).toBe(true);
  });

  it("does not treat other errors as cancellations", () => {
    expect(isWalletConnectionCancelled(new Error("User rejected"))).toBe(false);
    expect(isWalletConnectionCancelled("cancelled")).toBe(false);
    expect(isWalletConnectionCancelled(null)).toBe(false);
  });
});
