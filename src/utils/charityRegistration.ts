/**
 * Pre-flight check that a charity can receive donations on the connected
 * chain, run before the donor approves or wraps any tokens.
 *
 * The donation contract only pays charity wallets that the protocol owner
 * has registered on that chain (registerCharity, behind the timelock). An
 * unregistered address makes processDonation revert with
 * CharityNotRegistered(address) (selector 0xf5bf2ccd), which used to surface
 * only at gas estimation, after the donor had already approved the token.
 */

/** The part of the donation contract this check uses. */
export interface CharityInfoReader {
  getFunction: (_name: string) => (..._args: unknown[]) => Promise<unknown>;
}

/** Why a charity cannot receive donations on this chain. */
export type CharityNotReadyReason = "not_registered" | "inactive";

/** Outcome of the pre-flight check. */
export type CharityRegistrationCheck =
  | { ok: true }
  | { ok: false; reason: CharityNotReadyReason };

interface CharityInfoResult {
  isRegistered?: unknown;
  isActive?: unknown;
  0?: unknown;
  3?: unknown;
}

/**
 * Reads getCharityInfo for the charity on the connected chain.
 * @param contract - Donation contract bound to the connected chain
 * @param charityAddress - Checksummed charity wallet
 * @returns The check result, or null when the contract could not be read
 *   (the donation then proceeds and the contract stays the final judge)
 */
export async function checkCharityRegistration(
  contract: CharityInfoReader,
  charityAddress: string,
): Promise<CharityRegistrationCheck | null> {
  try {
    const info = (await contract.getFunction("getCharityInfo")(
      charityAddress,
    )) as CharityInfoResult;
    const isRegistered = info.isRegistered ?? info[0];
    const isActive = info.isActive ?? info[3];
    if (typeof isRegistered !== "boolean") return null;
    if (!isRegistered) return { ok: false, reason: "not_registered" };
    if (isActive === false) return { ok: false, reason: "inactive" };
    return { ok: true };
  } catch {
    return null;
  }
}

/**
 * Message shown to the donor when the charity cannot receive on this chain.
 * @param reason - Why the check failed
 * @param chainName - Connected network name, if known
 * @returns A plain-language explanation
 */
export function charityNotReadyMessage(
  reason: CharityNotReadyReason,
  chainName?: string | null,
): string {
  const where = chainName ? ` on ${chainName}` : " on this network";
  if (reason === "inactive") {
    return `This charity's wallet is paused${where}, so it can't receive crypto donations right now. Nothing was sent.`;
  }
  return `This charity's wallet isn't set up to receive crypto donations${where} yet. Nothing was sent. Try another network, or donate by card.`;
}
