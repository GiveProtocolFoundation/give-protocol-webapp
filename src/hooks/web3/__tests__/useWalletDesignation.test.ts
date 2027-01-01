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
const mockSubmitSafeTxProof =
  jest.fn<(..._args: unknown[]) => Promise<unknown>>();
const mockRecheckSafeTxProof =
  jest.fn<(..._args: unknown[]) => Promise<unknown>>();
jest.unstable_mockModule("@/services/walletDesignationService", () => ({
  requestNonce: mockRequestNonce,
  submitSignature: mockSubmitSignature,
  submitSafeTxProof: mockSubmitSafeTxProof,
  recheckPending: mockRecheckPending,
  recheckSafeTxProof: mockRecheckSafeTxProof,
}));
const mockReadWalletKind =
  jest.fn<
    (
      _chainId: number | null,
      _address: string,
      _provider?: { getCode: (_a: string) => Promise<string> } | null,
    ) => Promise<"contract" | "eoa" | "unknown">
  >();
jest.unstable_mockModule("@/services/walletCodeReader", () => ({
  readWalletKind: mockReadWalletKind,
}));
const {
  useWalletDesignation,
  SIGNING_NOT_ALLOWED_MESSAGE,
  NO_SAFE_SIGNER_MESSAGE,
  PROOF_TRANSACTION_UNAVAILABLE_MESSAGE,
} = await import("@/hooks/web3/useWalletDesignation");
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
  send?: (_method: string, _params: unknown[]) => Promise<unknown>;
}): void {
  mockUseWeb3.mockReturnValue({
    address: SAFE,
    isConnected: true,
    chainId: opts.chainId,
    signer: { signMessage: jest.fn(opts.signMessage) },
    provider: {
      getCode: jest.fn(() => Promise.resolve(opts.code)),
      ...(opts.send ? { send: jest.fn(opts.send) } : {}),
    },
  } as unknown as ReturnType<typeof useWeb3>);
}

beforeEach(() => {
  // Classify from the mocked wallet's code, like the real reader's fallback.
  mockReadWalletKind.mockImplementation(async (_chainId, address, provider) => {
    const code = await provider?.getCode(address);
    if (code === undefined) return "unknown";
    return code === "0x" ? "eoa" : "contract";
  });
  mockRequestNonce.mockReset();
  mockSubmitSignature.mockReset();
  mockRecheckPending.mockReset();
  mockSubmitSafeTxProof.mockReset();
  mockRecheckSafeTxProof.mockReset();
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

describe("useWalletDesignation when the wallet type can't be read", () => {
  it("still hands off to the server instead of waiting forever", async () => {
    jest.useFakeTimers();
    mockReadWalletKind.mockResolvedValue("unknown");
    connect({
      code: "0x",
      chainId: 1,
      signMessage: () =>
        new Promise<string>(() => {
          // Safe owners have not signed yet
        }),
    });
    mockSubmitSignature.mockResolvedValue({
      ok: true,
      data: {
        status: "pending_signature_verification",
        candidateAddress: SAFE,
      },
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

    expect(mockRequestNonce).toHaveBeenCalledWith(PROFILE, SAFE, 1);
    expect(mockSubmitSignature).toHaveBeenCalledWith("n1", "0x", 1);
    expect(result.current.phase).toBe("pending_safe");
  });
});

describe("useWalletDesignation when the wallet connection cannot sign", () => {
  it("explains how to reconnect instead of showing the raw error", async () => {
    connect({
      code: "0x",
      chainId: 1,
      signMessage: () =>
        Promise.reject(
          new Error(
            'could not coalesce error (error={ "message": "Missing or invalid. request() method: personal_sign" })',
          ),
        ),
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(result.current.phase).toBe("error");
    expect(result.current.error).toBe(SIGNING_NOT_ALLOWED_MESSAGE);
    expect(mockSubmitSignature).not.toHaveBeenCalled();
  });
});

/**
 * signMessage of a wallet that cannot sign (the Safe{Wallet} phone app).
 * @returns A rejection like WalletConnect's
 */
function UNSUPPORTED(): Promise<string> {
  return Promise.reject(
    new Error("Missing or invalid. request() method: personal_sign"),
  );
}
const PROOF_TX = {
  to: "0xb2d1c44CE4bcF6067B3fFeBe49cE3Dc78b38e232",
  value: "0x0",
  data: "0x4769766550726f746f636f6c",
};
const SAFE_TX_HASH = `0x${"ab".repeat(32)}`;

describe("useWalletDesignation with a Safe that cannot sign (phone app)", () => {
  beforeEach(() => {
    mockRequestNonce.mockResolvedValue({
      ok: true,
      data: {
        nonce: "n1",
        message: "Sign this",
        expiresAt: "x",
        chainId: 8453,
        proofTransaction: PROOF_TX,
      },
    });
  });

  it("asks the Safe for the proof transaction and submits its safeTxHash", async () => {
    const send = jest.fn((_method: string, _params: unknown[]) =>
      Promise.resolve<unknown>(SAFE_TX_HASH),
    );
    connect({
      code: "0x6080",
      chainId: 8453,
      signMessage: UNSUPPORTED,
      send,
    });
    mockSubmitSafeTxProof.mockResolvedValue({
      ok: true,
      data: {
        status: "pending_signature_verification",
        candidateAddress: SAFE,
        proofMethod: "safe_tx",
      },
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(send).toHaveBeenCalledWith("eth_sendTransaction", [
      { from: SAFE, ...PROOF_TX },
    ]);
    expect(mockSubmitSafeTxProof).toHaveBeenCalledWith(
      "n1",
      8453,
      SAFE_TX_HASH,
    );
    expect(mockSubmitSignature).not.toHaveBeenCalled();
    expect(result.current.phase).toBe("pending_safe");
    expect(result.current.proofMethod).toBe("transaction");
  });

  it("goes straight to the email step when a one-owner Safe already executed it", async () => {
    connect({
      code: "0x6080",
      chainId: 8453,
      signMessage: UNSUPPORTED,
      send: () => Promise.resolve(SAFE_TX_HASH),
    });
    mockSubmitSafeTxProof.mockResolvedValue({
      ok: true,
      data: {
        status: "pending_email_confirmation",
        candidateAddress: SAFE,
        sentToEmail: "a@b.org",
      },
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(result.current.phase).toBe("pending_email");
    expect(result.current.sentToEmail).toBe("a@b.org");
  });

  it("hands off without the hash when the Safe is slow, then passes it on", async () => {
    jest.useFakeTimers();
    let created: (_hash: string) => void = () => {
      // Replaced by the promise executor below
    };
    connect({
      code: "0x6080",
      chainId: 8453,
      signMessage: UNSUPPORTED,
      send: () =>
        new Promise<unknown>((resolve) => {
          created = resolve;
        }),
    });
    mockSubmitSafeTxProof.mockResolvedValue({
      ok: true,
      data: {
        status: "pending_signature_verification",
        candidateAddress: SAFE,
      },
    });
    mockRecheckSafeTxProof.mockResolvedValue({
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

    expect(mockSubmitSafeTxProof.mock.calls[0]?.slice(0, 2)).toEqual([
      "n1",
      8453,
    ]);
    expect(mockSubmitSafeTxProof.mock.calls[0]?.[2]).toBeUndefined();
    expect(result.current.phase).toBe("pending_safe");

    await act(async () => {
      created(SAFE_TX_HASH);
      await jest.runOnlyPendingTimersAsync();
    });

    expect(mockRecheckSafeTxProof).toHaveBeenCalledWith(PROFILE, {
      safeTxHash: SAFE_TX_HASH,
    });
    expect(result.current.phase).toBe("pending_email");
  });

  it("reports a rejected transaction without submitting", async () => {
    connect({
      code: "0x6080",
      chainId: 8453,
      signMessage: UNSUPPORTED,
      send: () => Promise.reject(new Error("User rejected the request")),
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(result.current.phase).toBe("error");
    expect(result.current.error).toBe(
      "The confirmation transaction was rejected",
    );
    expect(mockSubmitSafeTxProof).not.toHaveBeenCalled();
  });

  it.each([
    ["signing", "signature"],
    ["sending the transaction", "transaction"],
  ])("explains a Safe with no owner connected when %s", async (_name, step) => {
    const noSigner = (): Promise<string> =>
      Promise.reject(new Error("No signer attached to this Safe"));
    connect({
      code: "0x6080",
      chainId: 8453,
      signMessage: step === "signature" ? noSigner : UNSUPPORTED,
      send: noSigner,
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(result.current.phase).toBe("error");
    expect(result.current.error).toBe(NO_SAFE_SIGNER_MESSAGE);
    expect(mockSubmitSafeTxProof).not.toHaveBeenCalled();
  });

  it("explains when the server sent no proof transaction", async () => {
    mockRequestNonce.mockResolvedValue({
      ok: true,
      data: {
        nonce: "n1",
        message: "Sign this",
        expiresAt: "x",
        chainId: 8453,
      },
    });
    connect({
      code: "0x6080",
      chainId: 8453,
      signMessage: UNSUPPORTED,
      send: () => Promise.resolve(SAFE_TX_HASH),
    });
    const { result } = renderHook(() => useWalletDesignation());

    await act(async () => {
      await result.current.start(PROFILE);
    });

    expect(result.current.error).toBe(PROOF_TRANSACTION_UNAVAILABLE_MESSAGE);
    expect(mockSubmitSafeTxProof).not.toHaveBeenCalled();
  });
});
