import { describe, it, expect } from "@jest/globals";
import { classifyBatchFailure } from "./walletBatchError";

describe("classifyBatchFailure", () => {
  it.each([
    [{ code: 4001 }],
    [{ code: "ACTION_REJECTED", message: "user rejected action" }],
    [{ code: "UNKNOWN_ERROR", error: { code: 4001 } }],
    [{ code: "ACTION_REJECTED", info: { error: { code: 4001 } } }],
  ])("recognises a declined request: %j", (error) => {
    expect(classifyBatchFailure(error)).toBe("declined");
  });

  it.each([
    [{ code: "UNKNOWN_ERROR", error: { code: -32601 } }],
    [{ code: "UNKNOWN_ERROR", error: { code: 5760 } }],
    [{ code: "UNSUPPORTED_OPERATION" }],
    [new Error("wallet_sendCalls is not supported")],
  ])("recognises a wallet that cannot batch: %j", (error) => {
    expect(classifyBatchFailure(error)).toBe("cannotBatch");
  });

  it.each([
    [new Error("request timed out")],
    [{ code: "UNKNOWN_ERROR", error: { code: -32603, message: "internal" } }],
    [null],
  ])("treats anything else as uncertain: %j", (error) => {
    expect(classifyBatchFailure(error)).toBe("uncertain");
  });
});
