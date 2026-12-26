import { describe, it, expect, jest } from "@jest/globals";
import type { Contract, Provider } from "ethers";
import {
  approveTokenExact,
  tryAtomicDonation,
} from "@/hooks/web3/useDonation.real";

const DONOR = "0x1111111111111111111111111111111111111111";
const SPENDER = "0x2222222222222222222222222222222222222222";
const CALLS = [{ to: SPENDER, data: "0x" }];

/**
 * Provider whose `send` behaves like a WalletConnect wallet.
 * @param handler - Response per RPC method
 * @returns Provider stub and its send mock
 */
function providerWith(handler: (_method: string) => Promise<unknown>): {
  provider: Provider;
  send: jest.Mock;
} {
  const send = jest.fn((method: string) => handler(method));
  return { provider: { send } as unknown as Provider, send };
}

describe("tryAtomicDonation fallback (wallets without EIP-5792)", () => {
  it("falls back when the wallet rejects wallet_getCapabilities", async () => {
    const { provider, send } = providerWith((method) =>
      method === "wallet_getCapabilities"
        ? Promise.reject(new Error("Method not supported"))
        : Promise.resolve(null),
    );

    await expect(tryAtomicDonation(provider, 8453, DONOR, CALLS)).resolves.toBe(
      false,
    );
    expect(send).not.toHaveBeenCalledWith(
      "wallet_sendCalls",
      expect.anything(),
    );
  });

  it("falls back when the chain has no atomic batch capability", async () => {
    const { provider } = providerWith(() => Promise.resolve({ "0x1": {} }));
    await expect(tryAtomicDonation(provider, 8453, DONOR, CALLS)).resolves.toBe(
      false,
    );
  });

  it("falls back when wallet_sendCalls is refused", async () => {
    const { provider } = providerWith((method) => {
      if (method === "wallet_getCapabilities") {
        return Promise.resolve({
          "0x2105": { atomicBatch: { supported: true } },
        });
      }
      return Promise.reject(new Error("wallet_sendCalls unsupported"));
    });
    await expect(tryAtomicDonation(provider, 8453, DONOR, CALLS)).resolves.toBe(
      false,
    );
  });

  /**
   * Provider that supports batching and answers the batch itself as given.
   * @param sendCalls - Answer to wallet_sendCalls
   * @param status - Answer to wallet_getCallsStatus
   * @returns Provider stub
   */
  function batchingProvider(
    sendCalls: () => Promise<unknown>,
    status: unknown = null,
  ): Provider {
    return providerWith((method) => {
      if (method === "wallet_getCapabilities") {
        return Promise.resolve({ "0x2105": { atomicBatch: true } });
      }
      return method === "wallet_sendCalls"
        ? sendCalls()
        : Promise.resolve({ status });
    }).provider;
  }

  it("stops, without a second attempt, when the donor declines", async () => {
    const provider = batchingProvider(() =>
      Promise.reject(Object.assign(new Error("denied"), { code: 4001 })),
    );
    await expect(
      tryAtomicDonation(provider, 8453, DONOR, CALLS),
    ).rejects.toThrow("You declined");
  });

  it("stops when the batch may have been sent", async () => {
    const lost = batchingProvider(() => Promise.reject(new Error("timeout")));
    await expect(tryAtomicDonation(lost, 8453, DONOR, CALLS)).rejects.toThrow(
      "Check your wallet's activity",
    );
    const noId = batchingProvider(() => Promise.resolve(null));
    await expect(tryAtomicDonation(noId, 8453, DONOR, CALLS)).rejects.toThrow(
      "Check your wallet's activity",
    );
  });

  /**
   * A wallet that accepts the batch, in the final EIP-5792 format.
   * @returns The bundle id object
   */
  function accepted(): Promise<unknown> {
    return Promise.resolve({ id: "0xabc" });
  }

  it("follows a batch in the final EIP-5792 format", async () => {
    await expect(
      tryAtomicDonation(batchingProvider(accepted, 200), 8453, DONOR, CALLS),
    ).resolves.toBe(true);
    await expect(
      tryAtomicDonation(batchingProvider(accepted, 500), 8453, DONOR, CALLS),
    ).rejects.toThrow("rejected the batched donation");
  });

  it("falls back when there is no provider", async () => {
    await expect(tryAtomicDonation(null, 8453, DONOR, CALLS)).resolves.toBe(
      false,
    );
  });
});

describe("approveTokenExact (two-step path)", () => {
  /**
   * Token contract stub recording approve calls.
   * @returns Contract stub and approve mock
   */
  function token(): { contract: Contract; approve: jest.Mock } {
    const approve = jest.fn(() =>
      Promise.resolve({ wait: () => Promise.resolve(null) }),
    );
    return { contract: { approve } as unknown as Contract, approve };
  }

  it("approves exactly the donation amount", async () => {
    const { contract, approve } = token();
    const setApproving = jest.fn();

    await approveTokenExact(
      contract,
      SPENDER,
      25_000_000n,
      false,
      setApproving,
    );

    expect(approve).toHaveBeenCalledTimes(1);
    expect(approve).toHaveBeenCalledWith(SPENDER, 25_000_000n);
    expect(setApproving).toHaveBeenNthCalledWith(1, true);
    expect(setApproving).toHaveBeenLastCalledWith(false);
  });

  it("resets a non-zero allowance to zero first, never approving more", async () => {
    const { contract, approve } = token();

    await approveTokenExact(contract, SPENDER, 5n, true, jest.fn());

    expect(approve.mock.calls).toEqual([
      [SPENDER, 0n],
      [SPENDER, 5n],
    ]);
  });
});
