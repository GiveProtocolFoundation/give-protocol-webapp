/**
 * The DonationV3 steps of the donation flow, used by useDonation.
 */

import { ZeroAddress, ZeroHash, type Contract } from "ethers";
import {
  DONATIONS_PAUSED_MESSAGE,
  describeDonationV3Refusal,
  findLimitProblem,
  limitProblemMessage,
  readDonationLimits,
  type MessageToken,
} from "@/utils/donationV3";
import { Logger } from "@/utils/logger";

/** Cause id for a general donation to the charity. */
export const GENERAL_CAUSE_ID = ZeroHash;

/** What a DonationV3 donation needs. */
export interface DonationV3Request {
  contract: Contract;
  charityAddress: string;
  /** Token address, or the zero address for the native coin */
  tokenAddress: string;
  /** Raw amount; the 0.5% fee is taken from it by the contract */
  amount: bigint;
  /** bytes32 cause id; GENERAL_CAUSE_ID when the gift has no specific cause */
  causeId: string;
  token: MessageToken;
  chainName?: string;
}

/**
 * Stop before the donor signs anything if the contract is paused or the amount
 * breaks a limit. If the contract cannot be read, the donation goes on and the
 * contract decides.
 * @param request - The donation
 * @throws With a message for the donor when the contract would refuse
 */
export async function assertDonationV3Accepts(
  request: DonationV3Request,
): Promise<void> {
  const { contract, tokenAddress, amount, token } = request;
  const [paused, limits] = await Promise.all([
    contract
      .getFunction("paused")()
      .catch(() => false),
    readDonationLimits(contract, tokenAddress).catch(() => null),
  ]);
  if (paused === true) throw new Error(DONATIONS_PAUSED_MESSAGE);
  const problem = limits ? findLimitProblem(amount, limits) : null;
  if (problem) throw new Error(limitProblemMessage(problem, token));
}

/**
 * The contract call for a donation.
 * @param request - The donation
 * @returns Function name, arguments and the native value to send
 */
function getDonationCall(request: DonationV3Request): {
  name: "donateNative" | "processDonation";
  args: unknown[];
  overrides: { value?: bigint };
} {
  const { charityAddress, tokenAddress, amount, causeId } = request;
  if (tokenAddress === ZeroAddress) {
    return {
      name: "donateNative",
      args: [charityAddress, 0n, causeId],
      overrides: { value: amount },
    };
  }
  return {
    name: "processDonation",
    args: [charityAddress, tokenAddress, amount, 0n, causeId],
    overrides: {},
  };
}

/**
 * Encode a token donation for an EIP-5792 batch.
 * @param request - The donation
 * @returns Call data
 */
export function encodeDonationV3(request: DonationV3Request): string {
  const { name, args } = getDonationCall(request);
  return request.contract.interface.encodeFunctionData(name, args);
}

/**
 * Send the donation and wait for it to confirm. A dry run comes first, because
 * wallets show a contract's refusal as an unreadable error. Only refusals
 * raised by DonationV3 stop the donation there: right after an approval, some
 * RPC nodes still report the old allowance.
 * @param request - The donation
 * @throws With a message for the donor when the contract refuses
 */
export async function sendDonationV3(
  request: DonationV3Request,
): Promise<void> {
  const { contract, token, chainName } = request;
  const { name, args, overrides } = getDonationCall(request);
  const donate = contract.getFunction(name);
  try {
    await donate.staticCall(...args, overrides);
  } catch (err) {
    const refusal = describeDonationV3Refusal(err, token, chainName);
    if (refusal) throw new Error(refusal);
    Logger.warn("DonationV3 dry run failed without a contract refusal", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  const tx = await donate(...args, overrides);
  await tx.wait();
}
