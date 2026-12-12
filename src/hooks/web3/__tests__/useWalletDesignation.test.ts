import {
  describe,
  it,
  expect,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { renderHook, act } from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";

const mockRequestNonce = jest.fn<(..._args: unknown[]) => Promise<unknown>>();
const mockSubmitSignature =
  jest.fn<(..._args: unknown[]) => Promise<unknown>>();
const mockRecheckPending = jest.fn<(..._args: unknown[]) => Promise<unknown>>();
jest.unstable_mockModule("@/services/walletDesignationService", () => ({
  requestNonce: mockRequestNonce,
  submitSignature: mockSubmitSignature,
  recheckPending: mockRecheckPending,
}));
const { useWalletDesignation } =
  await import("@/hooks/web3/useWalletDesignation");
const { SAFE_SIGNATURE_WAIT_MS } = await import("@/utils/safeDesignation");

const mockUseWeb3 = jest.mocked(useWeb3);
const SAFE = "0x0AAaF7A627D4529D5d5E77BCf369C4f29c4fAC02";
const PROFILE = "profile-1";

/**
 * Connect a mocked wallet.
 * @param opts - Bytecode at the address, chain, and signMessage behaviour
 */
function connect(opts: {
  code: string;
  chainId: number;
  signMessage: () => Promise<string>;
}): void {
  mockUseWeb3.mockReturnValue({
    address: SAFE,
    isConnected: true,
    chainId: opts.chainId,
    signer: { signMessage: jest.fn(opts.signMessage) },
    provider: { getCode: jest.fn(() => Promise.resolve(opts.code)) },
  } as unknown as ReturnType<typeof useWeb3>);
}

beforeEach(() => {
  mockRequestNonce.mockReset();
  mockSubmitSignature.mockReset();
  mockRecheckPending.mockReset();
  mockRequestNonce.mockResolvedValue({
    ok: true,
    data: { nonce: "n1", message: "Sign this", expiresAt: "x", chainId: 137 },
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useWalletDesignation with a standard wallet", () => {
  it("keeps the Base default and submits the signature", async () => {
    connect({
      code: "0x",
      chainId: 137,
      signMessage: () => Promise.resolve("0xeoa"),
    });
    mockSubmitSignature.mockResolvedValue({
      ok: true,
      data: { status: "pending_email_confirmation", candidateAddress: SAFE },
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    // A standard wallet sends no chain, so the server keeps its default.
    expect(mockRequestNonce.mock.calls[0]?.slice(0, 2)).toEqual([
      PROFILE,
      SAFE,
    ]);
    expect(mockRequestNonce.mock.calls[0]?.[2]).toBeUndefined();
    expect(mockSubmitSignature.mock.calls[0]?.slice(0, 2)).toEqual([
      "n1",
      "0xeoa",
    ]);
    expect(mockSubmitSignature.mock.calls[0]?.[2]).toBeUndefined();
    expect(result.current.phase).toBe("pending_email");
    expect(result.current.isContractWallet).toBe(false);
  });
});

describe("useWalletDesignation with a Safe", () => {
  it("sends the Safe's chain and submits a one-owner Safe's signature", async () => {
    connect({
      code: "0x6080",
      chainId: 137,
      signMessage: () => Promise.resolve("0xsafe"),
    });
    mockSubmitSignature.mockResolvedValue({
      ok: true,
      data: { status: "pending_email_confirmation", candidateAddress: SAFE },
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(mockRequestNonce).toHaveBeenCalledWith(PROFILE, SAFE, 137);
    expect(mockSubmitSignature).toHaveBeenCalledWith("n1", "0xsafe", 137);
    expect(result.current.isContractWallet).toBe(true);
    expect(result.current.designationChainId).toBe(137);
  });

  it("hands off to the server while other owners sign, then passes the late signature on", async () => {
    jest.useFakeTimers();
    let finishSigning: (_sig: string) => void = () => {
      // Replaced by the promise executor below
    };
    connect({
      code: "0x6080",
      chainId: 8453,
      signMessage: () =>
        new Promise<string>((resolve) => {
          finishSigning = resolve;
        }),
    });
    mockSubmitSignature.mockResolvedValue({
      ok: true,
      data: {
        status: "pending_signature_verification",
        candidateAddress: SAFE,
      },
    });
    mockRecheckPending.mockResolvedValue({
      ok: true,
      data: { results: [{ pendingId: "p1", outcome: "verified" }] },
    });
    const { result } = renderHook(() => useWalletDesignation());

    let started: Promise<void> = Promise.resolve();
    await act(async () => {
      started = result.current.start(PROFILE);
      await Promise.resolve();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(SAFE_SIGNATURE_WAIT_MS);
      await started;
    });

    expect(mockSubmitSignature).toHaveBeenCalledWith("n1", "0x", 8453);
    expect(result.current.phase).toBe("pending_safe");

    await act(async () => {
      finishSigning("0xcombined");
      await jest.runOnlyPendingTimersAsync();
    });

    expect(mockRecheckPending).toHaveBeenCalledWith(PROFILE, "0xcombined");
    expect(result.current.phase).toBe("pending_email");
  });

  it("refuses a Safe connected on an unsupported network", async () => {
    connect({
      code: "0x6080",
      chainId: 56,
      signMessage: () => Promise.resolve("0xsafe"),
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(result.current.phase).toBe("error");
    expect(result.current.error).toContain("Polygon");
    expect(mockRequestNonce).not.toHaveBeenCalled();
  });
});
