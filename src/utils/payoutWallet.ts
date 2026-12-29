/**
 * Checks on a charity's payout wallet before a donor sends to it.
 * @module utils/payoutWallet
 */

import { supabase } from "@/lib/supabase";

/** The one provider method the check needs. */
export interface CodeReader {
  getCode(_address: string): Promise<string>;
}

/**
 * Refuses a gift to a smart-contract wallet that does not exist on the donor's
 * network. A charity proves control of its wallet on one network, and a Safe
 * created there may not exist elsewhere: money sent to the same address on
 * another network could not be moved by anyone.
 *
 * @param address - The charity's payout address
 * @param provider - Provider on the network the donor is sending from
 * @param chainName - Name of that network, for the message
 * @throws When the wallet is a contract with no code on this network, or the
 * wallet type cannot be read
 */
export async function assertPayoutWalletOnChain(
  address: string,
  provider: CodeReader,
  chainName?: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("charity_profiles")
    .select("wallet_kind")
    .ilike("wallet_address", address)
    .eq("wallet_kind", "contract")
    .limit(1);
  if (error) {
    throw new Error(
      "We could not check this charity's wallet. Please try again.",
    );
  }
  if (!data?.length) return;

  const code = await provider.getCode(address);
  if (code === "0x") {
    throw new Error(
      `This charity's wallet is not set up on ${chainName ?? "this network"}. Please switch to another network.`,
    );
  }
}
