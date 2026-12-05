import { jest } from "@jest/globals";
import {
  clearFeeConfigCache,
  decodeFeeUpdatedLogData,
  fetchAllChainFeeStatuses,
  fetchChainFeeStatus,
  MAX_FEE_RATE_SELECTOR,
  parseHexUint,
  PLATFORM_FEE_RATE_SELECTOR,
  PLATFORM_FEE_UPDATED_TOPIC,
} from "./adminFeeConfigService";
import {
  PLATFORM_FEE_BPS,
  PLATFORM_FEE_MAX_BPS,
  type MonitoredFeeContract,
} from "@/config/platformFee";

const TEST_CONTRACT: MonitoredFeeContract = {
  chainKey: "base",
  chainId: 8453,
  chainName: "Base",
  contractName: "DurationDonation",
  proxyAddress: "0x712461A7dFc0bf480023bbCB492F97F7c9d40A54",
  timelockAddress: "0xB08DC3A8D3d0a003a8cafC0a8b01ec7D024FDb74",
  proposerAddress: "0x47bC8683b0D86296Cd596BfD2c670C0eD6D2De81",
  executorAddress: "0x47bC8683b0D86296Cd596BfD2c670C0eD6D2De81",
  timelockDelaySeconds: 259_200,
  rpcUrls: [
    "https://rpc.example.test/primary",
    "https://rpc.example.test/backup",
  ],
  blockExplorerUrl: "https://basescan.org",
  opsHistory: [],
};

function toUint256Hex(value: number): string {
  return `0x${value.toString(16).padStart(64, "0")}`;
}

function makeJsonResponse(
  payload: unknown,
  ok = true,
  status = 200,
): Promise<Response> {
  return Promise.resolve({
    ok,
    status,
    statusText: ok ? "OK" : "Error",
    json: () => Promise.resolve(payload),
  } as Response);
}

describe("adminFeeConfigService", () => {
  beforeEach(() => {
    clearFeeConfigCache();
  });

  describe("hex parsing helpers", () => {
    it("parses valid hex uints", () => {
      expect(parseHexUint("0x32")).toBe(50);
      expect(parseHexUint(toUint256Hex(100))).toBe(100);
    });

    it("throws on malformed hex uints", () => {
      expect(() => parseHexUint("not-hex")).toThrow(/Invalid hex uint/);
    });

    it("decodes PlatformFeeRateUpdated(oldRate, newRate) log data", () => {
      const data = `0x${(100).toString(16).padStart(64, "0")}${(50).toString(16).padStart(64, "0")}`;
      expect(decodeFeeUpdatedLogData(data)).toEqual({
        oldRateBps: 100,
        newRateBps: 50,
      });
    });
  });

  describe("fetchChainFeeStatus", () => {
    it("reports match when on-chain platformFeeRate() equals PLATFORM_FEE_BPS", async () => {
      const mockFetch = jest.fn<typeof fetch>((_url, init) => {
        const body = JSON.parse(String(init?.body)) as {
          method: string;
          params: Array<{ data?: string }>;
        };
        if (body.method === "eth_blockNumber") {
          return makeJsonResponse({ result: "0x100" });
        }
        if (
          body.method === "eth_call" &&
          body.params[0]?.data === PLATFORM_FEE_RATE_SELECTOR
        ) {
          return makeJsonResponse({ result: toUint256Hex(PLATFORM_FEE_BPS) });
        }
        if (
          body.method === "eth_call" &&
          body.params[0]?.data === MAX_FEE_RATE_SELECTOR
        ) {
          return makeJsonResponse({
            result: toUint256Hex(PLATFORM_FEE_MAX_BPS),
          });
        }
        if (body.method === "eth_getLogs") {
          const eventData = `0x${(100).toString(16).padStart(64, "0")}${(50).toString(16).padStart(64, "0")}`;
          return makeJsonResponse({
            result: [
              {
                blockNumber: "0xff",
                transactionHash:
                  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                data: eventData,
                topics: [PLATFORM_FEE_UPDATED_TOPIC],
              },
            ],
          });
        }
        throw new Error(`Unexpected RPC method: ${body.method}`);
      });

      const result = await fetchChainFeeStatus(TEST_CONTRACT, {
        fetchImpl: mockFetch,
      });

      expect(result.status).toBe("match");
      expect(result.source).toBe("on-chain");
      expect(result.effectiveFeeBps).toBe(PLATFORM_FEE_BPS);
      expect(result.recordedFeeBps).toBe(PLATFORM_FEE_BPS);
      expect(result.blockNumber).toBe(256);
      expect(result.rpcError).toBeNull();
      expect(result.eventsStatus).toBe("loaded");
      expect(result.onChainEvents).toEqual([
        {
          chainKey: "base",
          chainName: "Base",
          blockNumber: 255,
          transactionHash:
            "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          oldRateBps: 100,
          newRateBps: 50,
        },
      ]);
    });

    it("reports mismatch honestly when on-chain rate differs from recorded rate", async () => {
      const mockFetch = jest.fn<typeof fetch>((_url, init) => {
        const body = JSON.parse(String(init?.body)) as {
          method: string;
          params: Array<{ data?: string }>;
        };
        if (body.method === "eth_blockNumber") {
          return makeJsonResponse({ result: "0x3f672fe" });
        }
        if (
          body.method === "eth_call" &&
          body.params[0]?.data === PLATFORM_FEE_RATE_SELECTOR
        ) {
          return makeJsonResponse({ result: toUint256Hex(100) });
        }
        if (
          body.method === "eth_call" &&
          body.params[0]?.data === MAX_FEE_RATE_SELECTOR
        ) {
          return makeJsonResponse({ result: toUint256Hex(500) });
        }
        if (body.method === "eth_getLogs") {
          return makeJsonResponse({
            error: { code: -32005, message: "block range limit exceeded" },
          });
        }
        throw new Error(`Unexpected RPC method: ${body.method}`);
      });

      const result = await fetchChainFeeStatus(TEST_CONTRACT, {
        fetchImpl: mockFetch,
      });

      expect(result.status).toBe("mismatch");
      expect(result.source).toBe("on-chain");
      expect(result.effectiveFeeBps).toBe(100);
      expect(result.recordedFeeBps).toBe(50);
      expect(result.eventsStatus).toBe("unavailable");
      expect(result.eventsNote).toContain("block range limit exceeded");
      expect(result.onChainEvents).toEqual([]);
    });

    it("reports error and config source when all RPC endpoints fail", async () => {
      const mockFetch = jest.fn<typeof fetch>(() => {
        throw new Error("network unreachable");
      });

      const result = await fetchChainFeeStatus(TEST_CONTRACT, {
        fetchImpl: mockFetch,
      });

      expect(result.status).toBe("error");
      expect(result.source).toBe("config");
      expect(result.effectiveFeeBps).toBeNull();
      expect(result.blockNumber).toBeNull();
      expect(result.rpcError).toBe("network unreachable");
      expect(result.eventsStatus).toBe("unavailable");
    });

    it("falls back to secondary RPC when primary fails", async () => {
      const mockFetch = jest.fn<typeof fetch>((url, init) => {
        if (String(url).includes("primary")) {
          return makeJsonResponse({}, false, 503);
        }
        const body = JSON.parse(String(init?.body)) as {
          method: string;
          params: Array<{ data?: string }>;
        };
        if (body.method === "eth_blockNumber") {
          return makeJsonResponse({ result: "0x10" });
        }
        if (body.method === "eth_call") {
          return makeJsonResponse({ result: toUint256Hex(PLATFORM_FEE_BPS) });
        }
        return makeJsonResponse({ result: [] });
      });

      const result = await fetchChainFeeStatus(TEST_CONTRACT, {
        fetchImpl: mockFetch,
      });

      expect(result.status).toBe("match");
      expect(result.rpcUrlUsed).toBe("https://rpc.example.test/backup");
    });
  });

  describe("fetchAllChainFeeStatuses", () => {
    it("aggregates hasMismatch and hasError across chains", async () => {
      const contracts: MonitoredFeeContract[] = [
        TEST_CONTRACT,
        {
          ...TEST_CONTRACT,
          chainKey: "polygon",
          chainId: 137,
          chainName: "Polygon PoS",
          rpcUrls: ["https://rpc.example.test/polygon"],
        },
      ];

      const mockFetch = jest.fn<typeof fetch>((url, init) => {
        if (String(url).includes("polygon")) {
          throw new Error("timeout");
        }
        const body = JSON.parse(String(init?.body)) as {
          method: string;
          params: Array<{ data?: string }>;
        };
        if (body.method === "eth_blockNumber") {
          return makeJsonResponse({ result: "0x20" });
        }
        if (
          body.method === "eth_call" &&
          body.params[0]?.data === PLATFORM_FEE_RATE_SELECTOR
        ) {
          return makeJsonResponse({ result: toUint256Hex(100) });
        }
        if (body.method === "eth_call") {
          return makeJsonResponse({ result: toUint256Hex(500) });
        }
        return makeJsonResponse({ result: [] });
      });

      const snapshot = await fetchAllChainFeeStatuses({
        contracts,
        fetchImpl: mockFetch,
      });

      expect(snapshot.recordedFeeBps).toBe(PLATFORM_FEE_BPS);
      expect(snapshot.hasMismatch).toBe(true);
      expect(snapshot.hasError).toBe(true);
      expect(snapshot.chains).toHaveLength(2);
      expect(snapshot.chains[0].status).toBe("mismatch");
      expect(snapshot.chains[1].status).toBe("error");
    });
  });
});
