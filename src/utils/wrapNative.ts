import type { Contract } from "ethers";
import { getWrapShortfall } from "@/utils/donationTokens";

/** WETH9-style fragments shared by WETH and WAVAX. */
export const WRAPPED_NATIVE_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
  "function deposit() payable",
];

/**
 * How much native coin must be wrapped so the donor's wrapped balance covers
 * the donation.
 * @param wrappedContract - Wrapped-native token contract (needs balanceOf)
 * @param owner - Donor address
 * @param requiredAmount - Donation amount in raw units
 * @returns Raw amount to wrap (0n when no wrap is needed)
 */
export async function getRequiredWrapAmount(
  wrappedContract: Contract,
  owner: string,
  requiredAmount: bigint,
): Promise<bigint> {
  const balance: bigint = await wrappedContract.balanceOf(owner);
  return getWrapShortfall(requiredAmount, balance);
}

/**
 * Wrap native coin into the wrapped-native token by calling deposit(), and
 * wait for confirmation. The donor signs this transaction in their wallet.
 * @param wrappedContract - Wrapped-native token contract connected to a signer
 * @param amount - Raw amount of native coin to wrap
 * @param setWrapping - Optional progress setter
 */
export async function wrapNative(
  wrappedContract: Contract,
  amount: bigint,
  setWrapping?: (_value: boolean) => void,
): Promise<void> {
  if (amount <= 0n) return;
  setWrapping?.(true);
  try {
    const tx = await wrappedContract.deposit({ value: amount });
    await tx.wait();
  } finally {
    setWrapping?.(false);
  }
}
