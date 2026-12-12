import { describe, it, expect, jest } from "@jest/globals";
import {
  checkCharityRegistration,
  charityNotReadyMessage,
  type CharityInfoReader,
} from "./charityRegistration";

/**
 * Builds a donation-contract stub whose getCharityInfo returns `result`.
 * @param result - Value (or rejection) for getCharityInfo
 * @returns The stub and the inner call mock
 */
function stubContract(result: unknown, reject = false) {
  const call = jest.fn<(..._args: unknown[]) => Promise<unknown>>(() =>
    reject ? Promise.reject(result) : Promise.resolve(result),
  );
  const contract: CharityInfoReader = {
    getFunction: jest.fn(
      () => call,
    ) as unknown as CharityInfoReader["getFunction"],
  };
  return { contract, call };
}

const CHARITY = "0x1111111111111111111111111111111111111111";

describe("checkCharityRegistration", () => {
  it("passes a registered, active charity", async () => {
    const { contract, call } = stubContract({
      isRegistered: true,
      isActive: true,
    });
    await expect(checkCharityRegistration(contract, CHARITY)).resolves.toEqual({
      ok: true,
    });
    expect(call).toHaveBeenCalledWith(CHARITY);
  });

  it("flags an unregistered charity (the CharityNotRegistered revert)", async () => {
    const { contract } = stubContract({ isRegistered: false, isActive: false });
    await expect(checkCharityRegistration(contract, CHARITY)).resolves.toEqual({
      ok: false,
      reason: "not_registered",
    });
  });

  it("flags a registered but paused charity", async () => {
    const { contract } = stubContract({ isRegistered: true, isActive: false });
    await expect(checkCharityRegistration(contract, CHARITY)).resolves.toEqual({
      ok: false,
      reason: "inactive",
    });
  });

  it("reads positional tuple results", async () => {
    const { contract } = stubContract([false, CHARITY, 0n, false]);
    await expect(checkCharityRegistration(contract, CHARITY)).resolves.toEqual({
      ok: false,
      reason: "not_registered",
    });
  });

  it("returns null when the contract cannot be read", async () => {
    const { contract } = stubContract(new Error("call exception"), true);
    await expect(
      checkCharityRegistration(contract, CHARITY),
    ).resolves.toBeNull();
  });

  it("returns null for an unexpected result shape", async () => {
    const { contract } = stubContract({});
    await expect(
      checkCharityRegistration(contract, CHARITY),
    ).resolves.toBeNull();
  });
});

describe("charityNotReadyMessage", () => {
  it("names the network for an unregistered charity", () => {
    expect(charityNotReadyMessage("not_registered", "Polygon")).toContain(
      "on Polygon",
    );
  });

  it("falls back to 'this network'", () => {
    expect(charityNotReadyMessage("inactive")).toContain("on this network");
  });
});
