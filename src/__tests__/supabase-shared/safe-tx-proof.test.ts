// Runs under Jest; the module has no Deno-specific imports.
import { describe, it, expect } from "@jest/globals";
// The real ethers (the bare "ethers" import is mocked for component tests).
import { getAddress } from "ethers/address";
import { ZeroAddress } from "ethers/constants";
import { id } from "ethers/hash";
import { keccak256 } from "ethers/crypto";
import { toUtf8Bytes, toUtf8String } from "ethers/utils";
import {
  SAFE_TX_PROOF_TARGET,
  SAFE_EXECUTION_SUCCESS_TOPIC,
  buildSafeTxProofCall,
  buildSafeTxProofText,
  executedSafeTxHashes,
  isHash32,
  matchesSafeTxProof,
  parseClientGatewayTx,
  parseServiceMultisigTx,
  safeClientGatewayTxUrl,
  safeServiceProofListUrl,
  safeServiceTxUrl,
  safeTxProofSignature,
} from "../../../supabase/functions/_shared/safe-tx-proof.ts";

const SAFE = "0x0AAaF7A627D4529D5d5E77BCf369C4f29c4fAC02";
const INPUT = {
  charityProfileId: "6f1c1b5e-0000-4000-8000-000000000001",
  candidateAddress: SAFE,
  chainId: 8453,
  nonce: "ab".repeat(32),
};
const SAFE_TX_HASH = `0x${"11".repeat(32)}`;
const TX_HASH = `0x${"22".repeat(32)}`;

describe("SAFE_TX_PROOF_TARGET", () => {
  it("is derived from the documented label and has a valid checksum", () => {
    const derived = getAddress(
      `0x${keccak256(
        toUtf8Bytes("give-protocol:wallet-designation-proof:v1"),
      ).slice(-40)}`,
    );
    expect(SAFE_TX_PROOF_TARGET).toBe(derived);
  });

  it("matches the ExecutionSuccess event topic", () => {
    expect(SAFE_EXECUTION_SUCCESS_TOPIC).toBe(
      id("ExecutionSuccess(bytes32,uint256)"),
    );
  });
});

describe("buildSafeTxProofCall", () => {
  it("binds profile, wallet, chain and nonce, with no personal data", () => {
    const text = buildSafeTxProofText(INPUT);
    expect(text).toContain(INPUT.charityProfileId);
    expect(text).toContain(SAFE);
    expect(text).toContain("Chain: 8453");
    expect(text).toContain(INPUT.nonce);
    expect(text).not.toContain("@");
  });

  it("is a zero-value call to the target carrying the text as UTF-8", () => {
    const call = buildSafeTxProofCall(INPUT);
    expect(call.to).toBe(SAFE_TX_PROOF_TARGET);
    expect(call.value).toBe("0x0");
    expect(toUtf8String(call.data)).toBe(buildSafeTxProofText(INPUT));
  });

  it("changes with the nonce", () => {
    const other = buildSafeTxProofCall({ ...INPUT, nonce: "cd".repeat(32) });
    expect(other.data).not.toBe(buildSafeTxProofCall(INPUT).data);
  });
});

describe("matchesSafeTxProof", () => {
  const { data } = buildSafeTxProofCall(INPUT);
  const exec = {
    to: SAFE_TX_PROOF_TARGET.toLowerCase(),
    value: "0",
    data: data.toUpperCase().replace("0X", "0x"),
    operation: 0,
  };

  it("accepts the proof call regardless of hex case", () => {
    expect(matchesSafeTxProof(exec, data)).toBe(true);
  });

  it("rejects another target, a value, a delegatecall or other data", () => {
    expect(matchesSafeTxProof({ ...exec, to: SAFE }, data)).toBe(false);
    expect(matchesSafeTxProof({ ...exec, value: "1" }, data)).toBe(false);
    expect(matchesSafeTxProof({ ...exec, operation: 1 }, data)).toBe(false);
    expect(matchesSafeTxProof({ ...exec, data: "0x" }, data)).toBe(false);
  });
});

describe("hash helpers", () => {
  it("recognises 32-byte hashes only", () => {
    expect(isHash32(SAFE_TX_HASH)).toBe(true);
    expect(isHash32("0x1234")).toBe(false);
    expect(isHash32(undefined)).toBe(false);
  });

  it("formats the audit signature", () => {
    expect(
      safeTxProofSignature(TX_HASH.toUpperCase().replace("0X", "0x")),
    ).toBe(`safe-tx:${TX_HASH}`);
  });
});

describe("Safe API URLs", () => {
  it("builds Transaction Service and Client Gateway URLs", () => {
    expect(safeServiceTxUrl(8453, SAFE_TX_HASH)).toBe(
      `https://api.safe.global/tx-service/base/api/v1/multisig-transactions/${SAFE_TX_HASH}/`,
    );
    expect(safeServiceProofListUrl(8453, SAFE)).toContain(
      `/base/api/v1/safes/${SAFE}/multisig-transactions/?to=${SAFE_TX_PROOF_TARGET}&executed=true`,
    );
    expect(safeClientGatewayTxUrl(8453, SAFE_TX_HASH)).toBe(
      `https://safe-client.safe.global/v1/chains/8453/transactions/${SAFE_TX_HASH}`,
    );
  });

  it("returns null for chains without a Transaction Service", () => {
    expect(safeServiceTxUrl(999, SAFE_TX_HASH)).toBeNull();
    expect(safeServiceProofListUrl(999, SAFE)).toBeNull();
  });
});

describe("parseServiceMultisigTx", () => {
  const raw = {
    safeTxHash: SAFE_TX_HASH,
    transactionHash: TX_HASH,
    to: SAFE_TX_PROOF_TARGET,
    value: "0",
    data: "0xabcd",
    operation: 0,
    safeTxGas: 0,
    baseGas: 0,
    gasPrice: "0",
    gasToken: ZeroAddress,
    refundReceiver: ZeroAddress,
    nonce: 7,
    isExecuted: true,
    isSuccessful: true,
  };

  it("reads an executed, successful transaction", () => {
    expect(parseServiceMultisigTx(raw)).toMatchObject({
      safeTxHash: SAFE_TX_HASH,
      transactionHash: TX_HASH,
      data: "0xabcd",
      safeTxGas: "0",
      nonce: "7",
    });
  });

  it("ignores queued or failed transactions and junk", () => {
    expect(parseServiceMultisigTx({ ...raw, isExecuted: false })).toBeNull();
    expect(parseServiceMultisigTx({ ...raw, isSuccessful: false })).toBeNull();
    expect(
      parseServiceMultisigTx({ ...raw, transactionHash: null }),
    ).toBeNull();
    expect(parseServiceMultisigTx(null)).toBeNull();
  });
});

describe("parseClientGatewayTx", () => {
  const raw = {
    txStatus: "SUCCESS",
    txHash: TX_HASH,
    txData: {
      to: { value: SAFE_TX_PROOF_TARGET },
      value: "0",
      hexData: "0xabcd",
      operation: 0,
    },
    detailedExecutionInfo: {
      safeTxHash: SAFE_TX_HASH,
      safeTxGas: "0",
      baseGas: "0",
      gasPrice: "0",
      gasToken: ZeroAddress,
      refundReceiver: { value: ZeroAddress },
      nonce: 3,
    },
  };

  it("reads an executed, successful transaction", () => {
    expect(parseClientGatewayTx(raw)).toMatchObject({
      safeTxHash: SAFE_TX_HASH,
      transactionHash: TX_HASH,
      to: SAFE_TX_PROOF_TARGET,
      data: "0xabcd",
      refundReceiver: ZeroAddress,
      nonce: "3",
    });
  });

  it("ignores transactions that are not executed yet", () => {
    expect(
      parseClientGatewayTx({ ...raw, txStatus: "AWAITING_CONFIRMATIONS" }),
    ).toBeNull();
    expect(parseClientGatewayTx({ ...raw, txHash: null })).toBeNull();
  });
});

describe("executedSafeTxHashes", () => {
  const payment = "00".repeat(32);

  it("reads txHash from data (Safe 1.3) and from topics (Safe 1.4.1+)", () => {
    const logs = [
      {
        address: SAFE.toLowerCase(),
        topics: [SAFE_EXECUTION_SUCCESS_TOPIC],
        data: `0x${"aa".repeat(32)}${payment}`,
      },
      {
        address: SAFE,
        topics: [SAFE_EXECUTION_SUCCESS_TOPIC, `0x${"bb".repeat(32)}`],
        data: `0x${payment}`,
      },
    ];
    expect(executedSafeTxHashes(logs, SAFE)).toEqual([
      `0x${"aa".repeat(32)}`,
      `0x${"bb".repeat(32)}`,
    ]);
  });

  it("ignores logs from other contracts and other events", () => {
    const logs = [
      {
        address: SAFE_TX_PROOF_TARGET,
        topics: [SAFE_EXECUTION_SUCCESS_TOPIC, `0x${"cc".repeat(32)}`],
        data: `0x${payment}`,
      },
      {
        address: SAFE,
        topics: [id("ExecutionFailure(bytes32,uint256)")],
        data: `0x${"dd".repeat(32)}${payment}`,
      },
    ];
    expect(executedSafeTxHashes(logs, SAFE)).toEqual([]);
  });
});
