import { jest } from "@jest/globals";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  clearFeeConfigCache,
  MAX_FEE_RATE_SELECTOR,
  PLATFORM_FEE_RATE_SELECTOR,
} from "@/services/adminFeeConfigService";
import {
  PLATFORM_FEE_BPS,
  PLATFORM_FEE_DECISION_ID,
} from "@/config/platformFee";
import AdminFeeSettings from "./AdminFeeSettings";

function toUint256Hex(value: number): string {
  return `0x${value.toString(16).padStart(64, "0")}`;
}

function makeRpcMock(rateByHost: Record<string, number | "error">) {
  return jest.fn<typeof fetch>((url, init) => {
    const urlStr = String(url);
    const matchedEntry = Object.entries(rateByHost).find(([host]) =>
      urlStr.includes(host),
    );
    const behavior = matchedEntry ? matchedEntry[1] : PLATFORM_FEE_BPS;

    if (behavior === "error") {
      throw new Error("RPC connection refused");
    }

    const body = JSON.parse(String(init?.body)) as {
      method: string;
      params: Array<{ data?: string }>;
    };

    if (body.method === "eth_blockNumber") {
      return Promise.resolve({
        ok: true,
        status: 200,
        statusText: "OK",
        json: () => Promise.resolve({ result: "0x123456" }),
      } as Response);
    }

    if (
      body.method === "eth_call" &&
      body.params[0]?.data === PLATFORM_FEE_RATE_SELECTOR
    ) {
      return Promise.resolve({
        ok: true,
        status: 200,
        statusText: "OK",
        json: () => Promise.resolve({ result: toUint256Hex(behavior) }),
      } as Response);
    }

    if (
      body.method === "eth_call" &&
      body.params[0]?.data === MAX_FEE_RATE_SELECTOR
    ) {
      return Promise.resolve({
        ok: true,
        status: 200,
        statusText: "OK",
        json: () => Promise.resolve({ result: toUint256Hex(500) }),
      } as Response);
    }

    return Promise.resolve({
      ok: true,
      status: 200,
      statusText: "OK",
      json: () => Promise.resolve({ result: [] }),
    } as Response);
  });
}

function renderPage() {
  return render(
    <MemoryRouter>
      <AdminFeeSettings />
    </MemoryRouter>,
  );
}

describe("AdminFeeSettings", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearFeeConfigCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("displays the single recorded fee rate, decision ID, and all-match status when on-chain agrees", async () => {
    globalThis.fetch = makeRpcMock({});

    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("fee-row-base")).toBeInTheDocument(),
    );

    expect(screen.getByTestId("recorded-fee-value")).toHaveTextContent("0.5%");
    expect(screen.getByTestId("recorded-fee-value")).toHaveTextContent(
      `(${PLATFORM_FEE_BPS} bps)`,
    );
    expect(screen.getByText(PLATFORM_FEE_DECISION_ID)).toBeInTheDocument();
    expect(screen.queryByTestId("fee-mismatch-alert")).not.toBeInTheDocument();
    expect(screen.getAllByText("Match")).toHaveLength(5);
    expect(screen.getByText("Timelock Change Path")).toBeInTheDocument();
    expect(
      screen.getByText(/This page has no write path/i),
    ).toBeInTheDocument();
  });

  it("shows a prominent MISMATCH warning when live on-chain fee differs from recorded rate", async () => {
    globalThis.fetch = makeRpcMock({
      "mainnet.base.org": 100,
      "polygon-bor-rpc.publicnode.com": 100,
      "eth.drpc.org": 100,
      "arb1.arbitrum.io": 100,
      "api.avax.network": 100,
    });

    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("fee-mismatch-alert")).toBeInTheDocument(),
    );

    expect(screen.getByTestId("fee-mismatch-alert")).toHaveTextContent(
      "On-chain fee mismatch detected on 5 of 5 chains",
    );
    expect(screen.getAllByTestId("fee-mismatch-badge")).toHaveLength(5);
    expect(screen.getAllByText("(100 bps)").length).toBeGreaterThanOrEqual(5);
  });

  it("surfaces RPC errors honestly without treating failed reads as matching", async () => {
    globalThis.fetch = makeRpcMock({
      "mainnet.base.org": "error",
    });

    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("fee-rpc-error-alert")).toBeInTheDocument(),
    );

    expect(screen.getByTestId("fee-rpc-error-alert")).toHaveTextContent(
      "Could not verify on-chain fee on 1 of 5 chains",
    );
    expect(screen.getByTestId("fee-row-base")).toHaveTextContent("RPC Error");
    expect(screen.getByTestId("fee-row-base")).toHaveTextContent(
      "Config fallback",
    );
  });

  it("re-queries RPC endpoints when Refresh On-Chain Reads is clicked", async () => {
    const fetchMock = makeRpcMock({});
    globalThis.fetch = fetchMock;

    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId("fee-row-base")).toBeInTheDocument(),
    );

    const callsBeforeRefresh = fetchMock.mock.calls.length;
    fireEvent.click(
      screen.getByRole("button", { name: /Refresh On-Chain Reads/i }),
    );

    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforeRefresh),
    );
  });
});
