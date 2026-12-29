/**
 * Checks for scheduled crypto gifts, run before the donor wraps or approves
 * anything, and the exact approval the schedule needs.
 *
 * CharityScheduledDistribution has its own address on each chain, holds the
 * whole gift, and takes the token price from the caller. It stores no price
 * from us, so its $10 minimum is only as honest as the price we send.
 */

import { ethers } from "ethers";
import { tryGetContractAddress, type ChainId } from "@/config/contracts";
import CharityScheduledDistributionABI from "@/contracts/CharityScheduledDistribution.sol/CharityScheduledDistribution.json";

/** Smallest scheduled gift in USD, the same as the contract's MIN_DONATION_USD. */
export const MINIMUM_SCHEDULE_USD = 10;

/** USD prices are sent to the contract with 8 decimals. */
const PRICE_DECIMALS = 8;

/** The contract divides `amount * price` by this, whatever the token's decimals. */
const CONTRACT_AMOUNT_UNIT = 10n ** 18n;

/** Why a schedule cannot be created. */
export type ScheduleProblem =
  | "unavailable"
  | "wrong_network"
  | "unverified"
  | "paused"
  | "charity_not_ready"
  | "price_unavailable"
  | "below_minimum";

/** Raised before the donor signs anything; the form turns it into a message. */
export class ScheduleProblemError extends Error {
  readonly problem: ScheduleProblem;

  /**
   * @param problem - Why the schedule cannot be created
   */
  constructor(problem: ScheduleProblem) {
    super(problem);
    this.name = "ScheduleProblemError";
    this.problem = problem;
  }
}

/**
 * The USD price to send to the contract. The contract assumes every token has
 * 18 decimals, so for USDC and other tokens with fewer the price is scaled up
 * by the missing decimals; its $10 check then works on the real value.
 * @param priceUsd - Price of one token in USD
 * @param tokenDecimals - Token decimals (18 or fewer)
 * @returns The price argument for createSchedule
 */
export function toContractTokenPrice(
  priceUsd: number,
  tokenDecimals: number,
): bigint {
  const price = BigInt(Math.floor(priceUsd * 10 ** PRICE_DECIMALS));
  return price * 10n ** BigInt(18 - tokenDecimals);
}

/**
 * Work out the price argument and refuse gifts under the minimum.
 * @param rawAmount - Total gift in the token's smallest unit
 * @param priceUsd - Current price of one token in USD
 * @param tokenDecimals - Token decimals
 * @returns The price argument for createSchedule
 * @throws ScheduleProblemError when there is no price or the gift is too small
 */
export function getCheckedTokenPrice(
  rawAmount: bigint,
  priceUsd: number | undefined,
  tokenDecimals: number,
): bigint {
  if (
    priceUsd === undefined ||
    !Number.isFinite(priceUsd) ||
    priceUsd * 10 ** PRICE_DECIMALS < 1
  ) {
    throw new ScheduleProblemError("price_unavailable");
  }
  const contractPrice = toContractTokenPrice(priceUsd, tokenDecimals);
  const minimum = BigInt(MINIMUM_SCHEDULE_USD) * 10n ** BigInt(PRICE_DECIMALS);
  if ((rawAmount * contractPrice) / CONTRACT_AMOUNT_UNIT < minimum) {
    throw new ScheduleProblemError("below_minimum");
  }
  return contractPrice;
}

/**
 * Wait for a chain read, and refuse the schedule if it fails.
 * @param read - The pending read
 * @returns What was read
 * @throws ScheduleProblemError when the chain cannot be read
 */
async function readOrRefuse<Result>(read: Promise<Result>): Promise<Result> {
  try {
    return await read;
  } catch {
    throw new ScheduleProblemError("unverified");
  }
}

/**
 * Find the distribution contract of the connected chain and make sure it is
 * deployed there, is running, and accepts the charity. Fails closed: when the
 * contract cannot be read, the donor is not asked to approve it.
 * @param provider - Wallet provider
 * @param chainId - Chain the form is showing
 * @param charityAddress - Charity wallet
 * @returns The contract address to approve and call
 * @throws ScheduleProblemError when the schedule could not be created
 */
export async function getReadyDistributionAddress(
  provider: ethers.Provider,
  chainId: number | null,
  charityAddress: string,
): Promise<string> {
  // Without a chain, tryGetContractAddress would fall back to Base.
  const address =
    chainId === null
      ? undefined
      : tryGetContractAddress("DISTRIBUTION", chainId as ChainId);
  if (!address) throw new ScheduleProblemError("unavailable");

  const contract = new ethers.Contract(
    address,
    CharityScheduledDistributionABI.abi,
    provider,
  );
  const [network, code] = await readOrRefuse(
    Promise.all([provider.getNetwork(), provider.getCode(address)]),
  );
  if (Number(network.chainId) !== chainId) {
    throw new ScheduleProblemError("wrong_network");
  }
  if (code === "0x") throw new ScheduleProblemError("unavailable");

  const [paused, charityReady] = await readOrRefuse(
    Promise.all([
      contract.paused(),
      contract.verifiedCharities(charityAddress),
    ]),
  );
  if (paused) throw new ScheduleProblemError("paused");
  if (!charityReady) throw new ScheduleProblemError("charity_not_ready");
  return address;
}

/**
 * Make the allowance exactly the gift amount. A different leftover allowance,
 * including the unlimited one this form used to ask for, is cleared first
 * (Ethereum USDT also requires that).
 * @param tokenContract - ERC-20 contract connected to the donor's signer
 * @param owner - Donor address
 * @param spender - Distribution contract address
 * @param amount - Total gift in the token's smallest unit
 */
export async function approveExactAmount(
  tokenContract: ethers.Contract,
  owner: string,
  spender: string,
  amount: bigint,
): Promise<void> {
  const allowance: bigint = await tokenContract.allowance(owner, spender);
  if (allowance === amount) return;
  if (allowance > 0n) {
    const resetTx = await tokenContract.approve(spender, 0n);
    await resetTx.wait();
  }
  const approveTx = await tokenContract.approve(spender, amount);
  await approveTx.wait();
}
