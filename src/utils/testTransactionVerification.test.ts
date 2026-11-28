import { describe, it, expect } from "@jest/globals";
import {
  ERC20_TRANSFER_TOPIC,
  isNativeTokenAddress,
  verifyTestTransactionReceipt,
} from "./testTransactionVerification";

const CHARITY_WALLET = "0xABCDEF1234567890abcdef1234567890ABCDEF12";
const OTHER_WALLET = "0x1111111111111111111111111111111111111111";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

function padAddressTopic(address: string): string {
  return `0x${address.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
}

function encodeUint256(value: bigint): string {
  return `0x${value.toString(16).padStart(64, "0")}`;
}

describe("isNativeTokenAddress", () => {
  it("treats null, empty, 'native', and zero address as native", () => {
    expect(isNativeTokenAddress(null)).toBe(true);
    expect(isNativeTokenAddress("")).toBe(true);
    expect(isNativeTokenAddress("native")).toBe(true);
    expect(
      isNativeTokenAddress("0x0000000000000000000000000000000000000000"),
    ).toBe(true);
  });

  it("treats an ERC-20 contract address as non-native", () => {
    expect(isNativeTokenAddress(USDC_BASE)).toBe(false);
  });
});

describe("verifyTestTransactionReceipt", () => {
  it("rejects reverted transactions (status !== 1)", () => {
    const result = verifyTestTransactionReceipt({
      expectedRecipient: CHARITY_WALLET,
      expectedTokenAddress: null,
      expectedMinAmountRaw: 1000n,
      receipt: { status: 0, logs: [] },
      tx: { to: CHARITY_WALLET, value: 1000n },
    });

    expect(result.valid).toBe(false);
  });

  it("verifies a native transfer matching recipient and minimum amount", () => {
    const result = verifyTestTransactionReceipt({
      expectedRecipient: CHARITY_WALLET,
      expectedTokenAddress: null,
      expectedMinAmountRaw: 1_000_000_000_000_000n,
      receipt: { status: 1, logs: [] },
      tx: {
        to: CHARITY_WALLET.toLowerCase(),
        value: 1_000_000_000_000_000n,
      },
    });

    expect(result).toEqual({
      valid: true,
      recipient: CHARITY_WALLET.toLowerCase(),
      amountRaw: 1_000_000_000_000_000n,
    });
  });

  it("rejects a native transfer to the wrong recipient", () => {
    const result = verifyTestTransactionReceipt({
      expectedRecipient: CHARITY_WALLET,
      expectedTokenAddress: null,
      expectedMinAmountRaw: 1000n,
      receipt: { status: 1, logs: [] },
      tx: { to: OTHER_WALLET, value: 1000n },
    });

    expect(result.valid).toBe(false);
  });

  it("rejects a native transfer below the expected minimum amount", () => {
    const result = verifyTestTransactionReceipt({
      expectedRecipient: CHARITY_WALLET,
      expectedTokenAddress: null,
      expectedMinAmountRaw: 1000n,
      receipt: { status: 1, logs: [] },
      tx: { to: CHARITY_WALLET, value: 999n },
    });

    expect(result.valid).toBe(false);
  });

  it("verifies an ERC-20 Transfer log matching token, recipient, and amount", () => {
    const result = verifyTestTransactionReceipt({
      expectedRecipient: CHARITY_WALLET,
      expectedTokenAddress: USDC_BASE,
      expectedMinAmountRaw: 1_000_000n,
      receipt: {
        status: 1,
        logs: [
          {
            address: USDC_BASE.toLowerCase(),
            topics: [
              ERC20_TRANSFER_TOPIC,
              padAddressTopic(OTHER_WALLET),
              padAddressTopic(CHARITY_WALLET),
            ],
            data: encodeUint256(1_000_000n),
          },
        ],
      },
      tx: { to: USDC_BASE, value: 0n },
    });

    expect(result).toEqual({
      valid: true,
      recipient: CHARITY_WALLET.toLowerCase(),
      amountRaw: 1_000_000n,
    });
  });

  it("rejects when ERC-20 Transfer log goes to a different recipient", () => {
    const result = verifyTestTransactionReceipt({
      expectedRecipient: CHARITY_WALLET,
      expectedTokenAddress: USDC_BASE,
      expectedMinAmountRaw: 1_000_000n,
      receipt: {
        status: 1,
        logs: [
          {
            address: USDC_BASE,
            topics: [
              ERC20_TRANSFER_TOPIC,
              padAddressTopic(OTHER_WALLET),
              padAddressTopic(OTHER_WALLET),
            ],
            data: encodeUint256(1_000_000n),
          },
        ],
      },
      tx: { to: USDC_BASE, value: 0n },
    });

    expect(result.valid).toBe(false);
  });
});
