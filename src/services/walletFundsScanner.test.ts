import {
  describe,
  it,
  expect,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { ethers } from "ethers";
import {
  CHAIN_SCAN_TIMEOUT_MS,
  getRpcCandidates,
  readBalancesFromCandidates,
  readChainBalances,
  scanChainsForFunds,
  summarizeChainFunds,
  type ChainBalanceReader,
} from "./walletFundsScanner";
import { CHAIN_IDS, CHAIN_CONFIGS } from "@/config/contracts";
import { getDonatableTokens } from "@/utils/donationTokens";

const DONOR = "0x1111111111111111111111111111111111111111";
const PRICES = { ethereum: 3000, "usd-coin": 1, tether: 1, dai: 1 };

const mockedProvider = jest.mocked(ethers.JsonRpcProvider);
const mockedContract = jest.mocked(ethers.Contract);

describe("getRpcCandidates", () => {
  it("lists the chain's public https endpoints", () => {
    expect(getRpcCandidates(CHAIN_IDS.ETHEREUM)).toEqual(
      CHAIN_CONFIGS[CHAIN_IDS.ETHEREUM].rpcUrls,
    );
  });

  it("returns nothing for unknown chains", () => {
    expect(getRpcCandidates(999999)).toEqual([]);
  });
});

describe("summarizeChainFunds", () => {
  const tokens = getDonatableTokens(CHAIN_IDS.BASE, null);

  it("returns null when nothing is donatable", () => {
    expect(
      summarizeChainFunds(CHAIN_IDS.BASE, tokens, { ETH: 0.00001 }, PRICES),
    ).toBeNull();
  });

  it("lists donatable balances, largest value first, with ETH labels", () => {
    const funds = summarizeChainFunds(
      CHAIN_IDS.BASE,
      tokens,
      { ETH: 0.01, WETH: 0, USDC: 50, USDT: 0.5 },
      PRICES,
    );
    expect(funds?.chainName).toBe("Base");
    expect(funds?.hasGas).toBe(true);
    expect(funds?.balances.map((b) => b.displaySymbol)).toEqual([
      "USDC",
      "ETH",
    ]);
  });

  it("flags when there is no native coin for fees", () => {
    const funds = summarizeChainFunds(
      CHAIN_IDS.BASE,
      tokens,
      { USDC: 10 },
      PRICES,
    );
    expect(funds?.hasGas).toBe(false);
  });

  it("falls back to a generic chain name and no gas for chains without native", () => {
    const funds = summarizeChainFunds(
      424242,
      [
        {
          symbol: "USDC",
          name: "USD Coin",
          address: "0x1",
          decimals: 6,
          coingeckoId: "usd-coin",
          icon: "",
          isNative: false,
        },
      ],
      { USDC: 3 },
      {},
    );
    expect(funds?.chainName).toBe("Chain 424242");
    expect(funds?.hasGas).toBe(false);
  });
});

describe("scanChainsForFunds", () => {
  it("returns funded chains and collects failures without throwing", async () => {
    const read: ChainBalanceReader = jest.fn((chainId: number) => {
      if (chainId === CHAIN_IDS.ARBITRUM) {
        return Promise.reject(new Error("rpc down"));
      }
      if (chainId === CHAIN_IDS.BASE) return Promise.resolve({ USDC: 25 });
      return Promise.resolve({});
    });

    const result = await scanChainsForFunds({
      address: DONOR,
      chainIds: [CHAIN_IDS.BASE, CHAIN_IDS.ARBITRUM, CHAIN_IDS.OPTIMISM],
      supportedSymbols: null,
      prices: PRICES,
      read,
    });

    expect(result.funded.map((f) => f.chainId)).toEqual([CHAIN_IDS.BASE]);
    expect(result.failedChainIds).toEqual([CHAIN_IDS.ARBITRUM]);
  });

  it("only asks for tokens the contracts accept, plus wrappable native", async () => {
    const read = jest.fn<ChainBalanceReader>(() => Promise.resolve({}));
    await scanChainsForFunds({
      address: DONOR,
      chainIds: [CHAIN_IDS.POLYGON],
      supportedSymbols: null,
      prices: PRICES,
      read,
    });
    const asked = read.mock.calls[0][2].map((t) => t.symbol);
    expect(asked).not.toContain("POL");
    expect(asked).toContain("USDC");
  });

  it("skips chains with no donatable tokens", async () => {
    const read = jest.fn<ChainBalanceReader>(() => Promise.resolve({}));
    const result = await scanChainsForFunds({
      address: DONOR,
      chainIds: [999999],
      supportedSymbols: null,
      prices: PRICES,
      read,
    });
    expect(read).not.toHaveBeenCalled();
    expect(result).toEqual({ funded: [], failedChainIds: [] });
  });
});

describe("readChainBalances", () => {
  beforeEach(() => {
    mockedProvider.mockReset();
    mockedContract.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("reads native and ERC-20 balances read-only", async () => {
    const destroy = jest.fn();
    mockedProvider.mockImplementation(
      () =>
        ({
          getBalance: jest.fn(() => Promise.resolve(2n * 10n ** 18n)),
          destroy,
        }) as unknown as ethers.JsonRpcProvider,
    );
    mockedContract.mockImplementation(
      () =>
        ({
          balanceOf: jest.fn(() => Promise.resolve(12_500_000n)),
        }) as unknown as ethers.Contract,
    );
    const tokens = getDonatableTokens(CHAIN_IDS.BASE, ["USDC"]);

    const balances = await readChainBalances(CHAIN_IDS.BASE, DONOR, tokens);

    expect(balances).toEqual({ USDC: 12.5 });
    expect(destroy).toHaveBeenCalled();
    const withNative = await readChainBalances(
      CHAIN_IDS.BASE,
      DONOR,
      getDonatableTokens(CHAIN_IDS.BASE, ["WETH"]),
    );
    expect(withNative.ETH).toBe(2);
  });

  it("tries the next endpoint when the first fails", async () => {
    let call = 0;
    mockedProvider.mockImplementation(() => {
      call += 1;
      const failing = call === 1;
      return {
        getBalance: jest.fn(() => {
          if (failing) return Promise.reject(new Error("401 api key required"));
          return Promise.resolve(10n ** 17n);
        }),
      } as unknown as ethers.JsonRpcProvider;
    });
    const tokens = getDonatableTokens(CHAIN_IDS.ETHEREUM, ["WETH"]).filter(
      (t) => t.isNative,
    );

    const balances = await readBalancesFromCandidates(
      ["https://first.example", "https://second.example"],
      CHAIN_IDS.ETHEREUM,
      DONOR,
      tokens,
    );

    expect(balances.ETH).toBeCloseTo(0.1);
    expect(mockedProvider).toHaveBeenCalledTimes(2);
  });

  it("throws when every endpoint fails", async () => {
    mockedProvider.mockImplementation(
      () =>
        ({
          getBalance: jest.fn(() => Promise.reject(new Error("down"))),
        }) as unknown as ethers.JsonRpcProvider,
    );
    const tokens = getDonatableTokens(CHAIN_IDS.BASE, ["WETH"]).filter(
      (t) => t.isNative,
    );
    await expect(
      readChainBalances(CHAIN_IDS.BASE, DONOR, tokens),
    ).rejects.toThrow("down");
  });

  it("throws for chains without an endpoint", async () => {
    await expect(readChainBalances(999999, DONOR, [])).rejects.toThrow(
      "No RPC endpoint",
    );
  });

  it("gives up on an endpoint that does not answer in time", async () => {
    jest.useFakeTimers();
    mockedProvider.mockImplementation(
      () =>
        ({
          getBalance: jest.fn(
            () =>
              new Promise<bigint>(() => {
                // Never resolves
              }),
          ),
        }) as unknown as ethers.JsonRpcProvider,
    );
    const tokens = getDonatableTokens(CHAIN_IDS.BASE, ["WETH"]).filter(
      (t) => t.isNative,
    );
    const pending = readChainBalances(CHAIN_IDS.BASE, DONOR, tokens).catch(
      (err: Error) => err,
    );
    await jest.advanceTimersByTimeAsync(CHAIN_SCAN_TIMEOUT_MS + 1);
    const outcome = await pending;
    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toMatch("timed out");
  });
});
