import { getTransactionExplorerUrl } from "../explorer";

describe("getTransactionExplorerUrl", () => {
  const hash = "0xabc123";

  it("resolves explorer URLs for all six MVP EVM mainnets", () => {
    expect(getTransactionExplorerUrl(hash, 1)).toBe(
      "https://etherscan.io/tx/0xabc123",
    );
    expect(getTransactionExplorerUrl(hash, 8453)).toBe(
      "https://basescan.org/tx/0xabc123",
    );
    expect(getTransactionExplorerUrl(hash, 10)).toBe(
      "https://optimistic.etherscan.io/tx/0xabc123",
    );
    expect(getTransactionExplorerUrl(hash, 42161)).toBe(
      "https://arbiscan.io/tx/0xabc123",
    );
    expect(getTransactionExplorerUrl(hash, 137)).toBe(
      "https://polygonscan.com/tx/0xabc123",
    );
    expect(getTransactionExplorerUrl(hash, 43114)).toBe(
      "https://snowtrace.io/tx/0xabc123",
    );
  });

  it("falls back to BaseScan when chainId is omitted or unknown", () => {
    expect(getTransactionExplorerUrl(hash)).toBe(
      "https://basescan.org/tx/0xabc123",
    );
    expect(getTransactionExplorerUrl(hash, null)).toBe(
      "https://basescan.org/tx/0xabc123",
    );
    expect(getTransactionExplorerUrl(hash, 999999)).toBe(
      "https://basescan.org/tx/0xabc123",
    );
  });
});
