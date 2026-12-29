import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import { assertPayoutWalletOnChain } from "./payoutWallet";

const ADDRESS = "0x000000000000000000000000000000000000dEaD";

/** Makes the charity_profiles lookup answer with the given result. */
function answerWith(result: { data: unknown; error: unknown }): void {
  const query = {
    select: () => query,
    ilike: () => query,
    eq: () => query,
    limit: () => Promise.resolve(result),
  };
  jest.mocked(supabase.from).mockReturnValue(query as never);
}

const provider = (code: string) => ({
  getCode: jest.fn(() => Promise.resolve(code)),
});

describe("assertPayoutWalletOnChain", () => {
  beforeEach(() => jest.clearAllMocks());

  it("lets an ordinary wallet through without reading the chain", async () => {
    answerWith({ data: [], error: null });
    const chain = provider("0x");
    await assertPayoutWalletOnChain(ADDRESS, chain, "Base");
    expect(chain.getCode).not.toHaveBeenCalled();
  });

  it("lets a contract wallet through where it is deployed", async () => {
    answerWith({ data: [{ wallet_kind: "contract" }], error: null });
    await expect(
      assertPayoutWalletOnChain(ADDRESS, provider("0x60"), "Base"),
    ).resolves.toBeUndefined();
  });

  it("refuses a contract wallet that is missing on this network", async () => {
    answerWith({ data: [{ wallet_kind: "contract" }], error: null });
    await expect(
      assertPayoutWalletOnChain(ADDRESS, provider("0x"), "Arbitrum"),
    ).rejects.toThrow("not set up on Arbitrum");
  });

  it("refuses when the wallet type cannot be read", async () => {
    answerWith({ data: null, error: new Error("down") });
    await expect(
      assertPayoutWalletOnChain(ADDRESS, provider("0x60")),
    ).rejects.toThrow("could not check");
  });
});
