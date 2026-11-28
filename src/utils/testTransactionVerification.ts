/**
 * Pure on-chain test-transaction receipt verification helpers.
 * Mirrors the validation logic in `supabase/functions/verify-test-transaction/index.ts`
 * so the receipt/log matching rules are covered by Jest unit tests.
 */

/** Standard ERC-20 `Transfer(address,address,uint256)` event topic0. */
export const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export interface ReceiptLogLike {
  address: string;
  topics: readonly string[];
  data: string;
}

export interface VerifyTestTransactionInput {
  expectedRecipient: string;
  expectedTokenAddress: string | null;
  expectedMinAmountRaw: bigint;
  receipt: {
    status: number | null;
    logs: readonly ReceiptLogLike[];
  };
  tx: {
    to: string | null;
    value: bigint;
  };
}

export type VerifyTestTransactionResult =
  | { valid: true; recipient: string; amountRaw: bigint }
  | { valid: false; reason: string };

/**
 * Whether `tokenAddress` represents the chain's native gas token rather than an ERC-20 contract.
 * @param tokenAddress - Token contract address or null/empty/"native"/zero address.
 * @returns True if this is a native transfer.
 */
export function isNativeTokenAddress(tokenAddress: string | null): boolean {
  if (!tokenAddress) return true;
  const normalized = tokenAddress.trim().toLowerCase();
  return (
    normalized === "" || normalized === "native" || normalized === ZERO_ADDRESS
  );
}

/** Extract the 20-byte lowercase Ethereum address from a 32-byte indexed topic. */
function topicToAddress(topic: string): string {
  const clean = topic.toLowerCase().replace(/^0x/, "");
  return `0x${clean.slice(-40)}`;
}

/**
 * Verify that an on-chain transaction receipt represents a successful transfer
 * of at least `expectedMinAmountRaw` to `expectedRecipient` (native or ERC-20).
 * @param input - Expected recipient, token, minimum raw amount, and fetched tx + receipt.
 * @returns Verification result with matched recipient/amount or failure reason.
 */
export function verifyTestTransactionReceipt(
  input: VerifyTestTransactionInput,
): VerifyTestTransactionResult {
  const {
    expectedRecipient,
    expectedTokenAddress,
    expectedMinAmountRaw,
    receipt,
    tx,
  } = input;

  if (receipt.status !== 1) {
    return { valid: false, reason: "Transaction did not succeed on-chain" };
  }

  const normalizedRecipient = expectedRecipient.toLowerCase();

  if (isNativeTokenAddress(expectedTokenAddress)) {
    const actualRecipient = tx.to?.toLowerCase() ?? "";
    if (actualRecipient !== normalizedRecipient) {
      return {
        valid: false,
        reason: "Transaction recipient does not match charity wallet address",
      };
    }
    if (tx.value <= 0n || tx.value < expectedMinAmountRaw) {
      return {
        valid: false,
        reason: "Transaction value is below the expected test amount",
      };
    }
    return {
      valid: true,
      recipient: actualRecipient,
      amountRaw: tx.value,
    };
  }

  const normalizedToken = (expectedTokenAddress ?? "").toLowerCase();
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== normalizedToken) continue;
    if (log.topics.length < 3) continue;
    if (log.topics[0].toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;

    const toAddress = topicToAddress(log.topics[2]);
    if (toAddress !== normalizedRecipient) continue;

    let amountRaw: bigint;
    try {
      amountRaw = BigInt(log.data);
    } catch {
      continue;
    }

    if (amountRaw > 0n && amountRaw >= expectedMinAmountRaw) {
      return {
        valid: true,
        recipient: toAddress,
        amountRaw,
      };
    }
  }

  return {
    valid: false,
    reason:
      "No matching ERC-20 Transfer event to charity wallet with sufficient amount",
  };
}
