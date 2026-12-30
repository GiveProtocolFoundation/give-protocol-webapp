import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { renderHook, waitFor } from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";
import { getDonationDeployment } from "@/config/contracts";
import { useContract } from "../useContract";

const BASE = 8453;
const OPTIMISM = 10;
const ADDRESS = "0x2222222222222222222222222222222222222222";
const provider = { getCode: jest.fn(() => Promise.resolve("0x60")) };

/** Connect the wallet to a chain. */
function connect(chainId: number) {
  jest.mocked(useWeb3).mockReturnValue({
    provider,
    signer: null,
    chainId,
  } as unknown as ReturnType<typeof useWeb3>);
}

describe("useContract", () => {
  beforeEach(() => {
    jest
      .mocked(getDonationDeployment)
      .mockImplementation((chainId) =>
        chainId === BASE ? { version: "v3", address: ADDRESS, chainId } : null,
      );
  });

  it("drops the contract when the donor moves to a network without one", async () => {
    connect(BASE);
    const { result, rerender } = renderHook(() => useContract("donation"));
    await waitFor(() => expect(result.current.contract).not.toBeNull());
    expect(result.current.deployment?.address).toBe(ADDRESS);

    connect(OPTIMISM);
    rerender();
    await waitFor(() => expect(result.current.contract).toBeNull());
    expect(result.current.deployment).toBeNull();
    expect(result.current.error?.message).toBe(
      "This network does not take donations yet",
    );
  });
});
