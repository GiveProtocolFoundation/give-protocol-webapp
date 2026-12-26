import { describe, it, expect, jest } from "@jest/globals";
import {
  computeSpendableBalance,
  getDisplaySymbol,
  getDonatableTokens,
  getNativeToken,
  getWrapShortfall,
  getWrappedNativeToken,
  hideWrappedNative,
  isDonatableBalance,
  isWrappedNativeToken,
  toDisplayToken,
} from "./donationTokens";
import { CHAIN_IDS, getDonationDeployment } from "@/config/contracts";
import { ETHEREUM_TOKENS, POLYGON_TOKENS } from "@/config/tokens";

const ETH_WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const POLYGON_WETH = "0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619";

describe("getWrappedNativeToken", () => {
  it("returns WETH on chains whose native coin is ETH", () => {
    expect(getWrappedNativeToken(CHAIN_IDS.ETHEREUM)?.address).toBe(ETH_WETH);
    expect(getWrappedNativeToken(CHAIN_IDS.BASE)?.symbol).toBe("WETH");
    expect(getWrappedNativeToken(CHAIN_IDS.ARBITRUM)?.symbol).toBe("WETH");
    expect(getWrappedNativeToken(CHAIN_IDS.OPTIMISM)?.symbol).toBe("WETH");
  });

  it("returns WAVAX on Avalanche", () => {
    expect(getWrappedNativeToken(CHAIN_IDS.AVALANCHE)?.symbol).toBe("WAVAX");
  });

  it("returns nothing on Polygon, where WETH is bridged ETH and not wrapped POL", () => {
    expect(getWrappedNativeToken(CHAIN_IDS.POLYGON)).toBeUndefined();
  });

  it("returns nothing for unknown or missing chains", () => {
    expect(getWrappedNativeToken(999999)).toBeUndefined();
    expect(getWrappedNativeToken(null)).toBeUndefined();
  });
});

describe("getNativeToken", () => {
  it("finds the native coin", () => {
    expect(getNativeToken(CHAIN_IDS.POLYGON)?.symbol).toBe("POL");
    expect(getNativeToken(null)).toBeUndefined();
  });
});

describe("isWrappedNativeToken", () => {
  it("matches the wrapped native token case-insensitively", () => {
    expect(
      isWrappedNativeToken(
        { address: ETH_WETH.toLowerCase() },
        CHAIN_IDS.ETHEREUM,
      ),
    ).toBe(true);
  });

  it("rejects other tokens, Polygon WETH and missing tokens", () => {
    const usdc = ETHEREUM_TOKENS.find((t) => t.symbol === "USDC");
    expect(isWrappedNativeToken(usdc, CHAIN_IDS.ETHEREUM)).toBe(false);
    expect(
      isWrappedNativeToken({ address: POLYGON_WETH }, CHAIN_IDS.POLYGON),
    ).toBe(false);
    expect(isWrappedNativeToken(null, CHAIN_IDS.ETHEREUM)).toBe(false);
  });
});

describe("display symbols", () => {
  it("shows ETH for WETH and AVAX for WAVAX, and leaves others alone", () => {
    expect(getDisplaySymbol({ symbol: "WETH" })).toBe("ETH");
    expect(getDisplaySymbol({ symbol: "WAVAX" })).toBe("AVAX");
    expect(getDisplaySymbol({ symbol: "USDC" })).toBe("USDC");
  });

  it("toDisplayToken relabels a copy and keeps the address", () => {
    const weth = POLYGON_TOKENS.find((t) => t.symbol === "WETH");
    if (!weth) throw new Error("fixture missing");
    const shown = toDisplayToken(weth);
    expect(shown.symbol).toBe("ETH");
    expect(shown.address).toBe(weth.address);
    expect(weth.symbol).toBe("WETH");
  });

  it("toDisplayToken returns the same object when nothing changes", () => {
    const usdc = { symbol: "USDC", decimals: 6 };
    expect(toDisplayToken(usdc)).toBe(usdc);
  });
});

describe("getWrapShortfall", () => {
  it("wraps only the part not covered by WETH", () => {
    expect(getWrapShortfall(100n, 30n)).toBe(70n);
  });

  it("needs no wrap when WETH covers the amount", () => {
    expect(getWrapShortfall(100n, 100n)).toBe(0n);
    expect(getWrapShortfall(100n, 250n)).toBe(0n);
  });
});

describe("computeSpendableBalance", () => {
  it("is unknown while the token balance is unknown", () => {
    expect(computeSpendableBalance(null, 1, 0)).toBeNull();
  });

  it("is the token balance when native does not apply", () => {
    expect(computeSpendableBalance(5, null, 0.1)).toBe(5);
  });

  it("adds native minus the gas reserve, never below zero", () => {
    expect(computeSpendableBalance(0.5, 1, 0.25)).toBeCloseTo(1.25);
    expect(computeSpendableBalance(0.5, 0.1, 0.25)).toBe(0.5);
    expect(computeSpendableBalance(0, 1, -3)).toBe(1);
  });
});

describe("getDonatableTokens", () => {
  it("includes native ETH on Ethereum because it can be wrapped", () => {
    const symbols = getDonatableTokens(CHAIN_IDS.ETHEREUM, null).map(
      (t) => t.symbol,
    );
    expect(symbols[0]).toBe("ETH");
    expect(symbols).toEqual(expect.arrayContaining(["WETH", "USDC", "USDT"]));
  });

  it("excludes native POL on Polygon, which the contracts cannot take", () => {
    const symbols = getDonatableTokens(CHAIN_IDS.POLYGON, null).map(
      (t) => t.symbol,
    );
    expect(symbols).not.toContain("POL");
    expect(symbols).toContain("WETH");
  });

  it("respects the admin-enabled list, dropping native ETH when WETH is off", () => {
    const symbols = getDonatableTokens(CHAIN_IDS.ETHEREUM, ["USDC"]).map(
      (t) => t.symbol,
    );
    expect(symbols).toEqual(["USDC"]);
  });

  it("returns nothing for unknown chains", () => {
    expect(getDonatableTokens(999999, null)).toEqual([]);
  });
});

describe("isDonatableBalance", () => {
  it("uses minDonation when the token has one", () => {
    expect(isDonatableBalance({ minDonation: 1 }, 0.5, 1)).toBe(false);
    expect(isDonatableBalance({ minDonation: 1 }, 1, 1)).toBe(true);
  });

  it("uses the price when there is no minDonation", () => {
    expect(isDonatableBalance({}, 0.0001, 3000)).toBe(false);
    expect(isDonatableBalance({}, 0.001, 3000)).toBe(true);
  });

  it("accepts any positive balance when no price is known", () => {
    const noPrices: Record<string, number> = {};
    expect(isDonatableBalance({}, 0.0000001, noPrices.ethereum)).toBe(true);
    expect(isDonatableBalance({}, 0.0000001, 0)).toBe(true);
  });

  it("rejects zero, negative and NaN balances", () => {
    expect(isDonatableBalance({}, 0, 1)).toBe(false);
    expect(isDonatableBalance({}, -1, 1)).toBe(false);
    expect(isDonatableBalance({}, Number.NaN, 1)).toBe(false);
  });
});

describe("native coin on DonationV3", () => {
  it("hides WETH only when ETH itself is offered", () => {
    const symbols = hideWrappedNative(ETHEREUM_TOKENS, CHAIN_IDS.ETHEREUM).map(
      (token) => token.symbol,
    );
    expect(symbols).toContain("ETH");
    expect(symbols).not.toContain("WETH");
    const erc20 = ETHEREUM_TOKENS.filter((token) => !token.isNative);
    expect(hideWrappedNative(erc20, CHAIN_IDS.ETHEREUM)).toEqual(erc20);
  });

  it("offers POL on Polygon, which has no wrapped version configured", () => {
    jest.mocked(getDonationDeployment).mockReturnValueOnce({
      version: "v3",
      address: ETH_WETH,
      chainId: CHAIN_IDS.POLYGON,
    });
    expect(getDonatableTokens(CHAIN_IDS.POLYGON, ["USDC"])[0].symbol).toBe(
      "POL",
    );
  });
});
