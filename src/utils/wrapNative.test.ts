import { describe, it, expect, jest } from "@jest/globals";
import type { Contract } from "ethers";
import { getRequiredWrapAmount, wrapNative } from "./wrapNative";

const DONOR = "0x1111111111111111111111111111111111111111";

/**
 * WETH stub with a fixed balance and a recording deposit().
 * @param balance - Wrapped balance in raw units
 * @returns Contract stub and deposit mock
 */
function weth(balance: bigint): { contract: Contract; deposit: jest.Mock } {
  const deposit = jest.fn(() =>
    Promise.resolve({ wait: () => Promise.resolve(null) }),
  );
  const contract = {
    balanceOf: jest.fn(() => Promise.resolve(balance)),
    deposit,
  } as unknown as Contract;
  return { contract, deposit };
}

describe("getRequiredWrapAmount", () => {
  it("returns the shortfall between the donation and the WETH balance", async () => {
    const { contract } = weth(3n);
    await expect(getRequiredWrapAmount(contract, DONOR, 10n)).resolves.toBe(7n);
  });

  it("returns zero when WETH already covers the donation", async () => {
    const { contract } = weth(10n);
    await expect(getRequiredWrapAmount(contract, DONOR, 10n)).resolves.toBe(0n);
  });
});

describe("wrapNative", () => {
  it("deposits exactly the amount as native value and reports progress", async () => {
    const { contract, deposit } = weth(0n);
    const setWrapping = jest.fn();
    await wrapNative(contract, 7n, setWrapping);
    expect(deposit).toHaveBeenCalledWith({ value: 7n });
    expect(setWrapping).toHaveBeenNthCalledWith(1, true);
    expect(setWrapping).toHaveBeenLastCalledWith(false);
  });

  it("does nothing when there is nothing to wrap", async () => {
    const { contract, deposit } = weth(0n);
    await wrapNative(contract, 0n);
    expect(deposit).not.toHaveBeenCalled();
  });

  it("clears progress when the donor rejects the wrap", async () => {
    const deposit = jest.fn(() => Promise.reject(new Error("User rejected")));
    const contract = { deposit } as unknown as Contract;
    const setWrapping = jest.fn();
    await expect(wrapNative(contract, 5n, setWrapping)).rejects.toThrow(
      "User rejected",
    );
    expect(setWrapping).toHaveBeenLastCalledWith(false);
  });
});
