/**
 * Talks to one chain's CharityScheduledDistribution contract.
 * @module scheduled-gift-payouts/contract
 */

import { ethers } from "https://esm.sh/ethers@6.9.0";
import { type GiftContract, PayoutError } from "./handler.ts";

const ABI = [
  "function paused() view returns (bool)",
  "function nextScheduleId() view returns (uint256)",
  "function donationSchedules(uint256) view returns (address donor, address charity, address token, uint256 totalAmount, uint256 amountPerMonth, uint256 monthsRemaining, uint256 nextDistributionTimestamp, bool active)",
  "function verifiedCharities(address) view returns (bool)",
  "function executeDistributions(uint256[] scheduleIds)",
];

/** How long one request to the network may take */
const REQUEST_TIMEOUT_MS = 15_000;

/** How long to wait for a payment to be confirmed */
const CONFIRM_TIMEOUT_MS = 45_000;

const NO_FEE_MONEY =
  "The payout wallet has too little of the network's coin to pay the network fee";

/**
 * Check the wallet can pay the network fee, because networks word that refusal
 * differently
 * @param provider - Network access
 * @param address - Payout wallet
 * @param gasLimit - Gas the payment may use
 * @throws PayoutError when it cannot
 */
async function requireFeeMoney(
  provider: ethers.JsonRpcProvider,
  address: string,
  gasLimit: bigint,
): Promise<void> {
  const [balance, fees] = await Promise.all([
    provider.getBalance(address),
    provider.getFeeData(),
  ]);
  const price = fees.maxFeePerGas ?? fees.gasPrice ?? 0n;
  if (balance === 0n || balance < gasLimit * price) {
    throw new PayoutError(NO_FEE_MONEY, true);
  }
}

/**
 * Turn a failed payment into a line for administrators. Only ethers' short
 * texts are used: the full message can hold the RPC address and its key.
 * @param error - What ethers threw
 * @returns Error to report
 */
function toPayoutError(error: unknown): PayoutError {
  if (ethers.isError(error, "INSUFFICIENT_FUNDS")) {
    return new PayoutError(NO_FEE_MONEY, true);
  }
  if (ethers.isError(error, "TIMEOUT")) {
    return new PayoutError("A payout was sent but is not confirmed yet", true);
  }
  if (ethers.isError(error, "CALL_EXCEPTION")) {
    const reason = error.reason ?? "no reason given";
    return new PayoutError(`The contract refused the payment: ${reason}`);
  }
  const text = (error as { shortMessage?: string }).shortMessage;
  return new PayoutError(
    `The payment could not be sent: ${text ?? "unknown error"}`,
    true,
  );
}

/**
 * Connect to a chain's contract
 * @param rpcUrl - JSON-RPC address
 * @param chainId - EVM chain id
 * @param address - Contract address
 * @param privateKey - Wallet that pays the network fees; it needs no other rights
 * @returns Contract access for the payout job
 */
export function connectGiftContract(
  rpcUrl: string,
  chainId: number,
  address: string,
  privateKey: string,
): GiftContract {
  const request = new ethers.FetchRequest(rpcUrl);
  request.timeout = REQUEST_TIMEOUT_MS;
  const provider = new ethers.JsonRpcProvider(request, chainId, {
    staticNetwork: true,
    // Several public RPCs refuse batches.
    batchMaxCount: 1,
  });
  const wallet = new ethers.Wallet(privateKey, provider);
  const contract = new ethers.Contract(address, ABI, wallet);
  /** Counted here, because a public RPC can lag behind our last payment */
  let nextNonce: number | null = null;

  return {
    isPaused: () => contract.paused(),
    hasPendingTransaction: async () => {
      const [mined, pending] = await Promise.all([
        provider.getTransactionCount(wallet.address, "latest"),
        provider.getTransactionCount(wallet.address, "pending"),
      ]);
      nextNonce = mined;
      return pending > mined;
    },
    scheduleCount: async () => Number(await contract.nextScheduleId()),
    readSchedule: async (id) => {
      const schedule = await contract.donationSchedules(id);
      return {
        charity: schedule.charity,
        token: schedule.token,
        monthsRemaining: Number(schedule.monthsRemaining),
        nextPaymentAt: Number(schedule.nextDistributionTimestamp),
        active: schedule.active,
      };
    },
    now: async () => {
      const block = await provider.getBlock("latest");
      if (!block) throw new Error("No latest block");
      return block.timestamp;
    },
    isApprovedCharity: (charity) => contract.verifiedCharities(charity),
    pay: async (id) => {
      try {
        nextNonce ??= await provider.getTransactionCount(wallet.address);
        // Fails here, before anything is sent, when the contract would refuse.
        const gas = await contract.executeDistributions.estimateGas([id]);
        const gasLimit = (gas * 12n) / 10n;
        await requireFeeMoney(provider, wallet.address, gasLimit);
        const sent = await contract.executeDistributions([id], {
          nonce: nextNonce,
          gasLimit,
        });
        nextNonce += 1;
        // Not sent.wait(): on a contract call, ethers 6.9 ignores its timeout.
        const receipt = await provider.waitForTransaction(
          sent.hash,
          1,
          CONFIRM_TIMEOUT_MS,
        );
        if (receipt?.status === 0) {
          throw new PayoutError("The payment failed on the network");
        }
        // The contract skips a gift the donor cancelled a moment ago.
        if (!receipt || receipt.logs.length === 0) {
          throw new PayoutError("The gift was no longer due");
        }
      } catch (error) {
        throw error instanceof PayoutError ? error : toPayoutError(error);
      }
    },
  };
}
