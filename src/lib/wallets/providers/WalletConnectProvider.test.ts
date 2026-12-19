import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import {
  WalletConnectProvider,
  createWalletConnectProvider,
  getWalletConnectChainIds,
  type WalletConnectEthereumProvider,
  type WalletConnectFactory,
  type WalletConnectModal,
  PAIRING_LINK_TIMEOUT_MS,
  PAIRING_LINK_TIMEOUT_MESSAGE,
  SIGNING_NOT_APPROVED_MESSAGE,
  sessionAllowsSigning,
  sessionIsUsable,
  buildMetadata,
} from "./WalletConnectProvider";
import { BrowserProvider } from "ethers";
import { isWalletConnectionCancelled } from "../errors";

const ACCOUNT = "0x1111111111111111111111111111111111111111";

interface FakeSetup {
  provider: WalletConnectEthereumProvider & { session?: unknown };
  modal: WalletConnectModal & { emit: (_open: boolean) => void };
  factory: WalletConnectFactory;
  requests: Array<{ method: string; params?: unknown[] }>;
}

/**
 * Build a fake WalletConnect provider and modal.
 * @param options - Behaviour switches for the fake
 * @returns Fakes and the factory that returns them
 */
function setup(
  options: {
    existingSession?: boolean;
    rejectSwitch?: number;
    existingMethods?: string[];
    pairedMethods?: string[];
  } = {},
): FakeSetup {
  const requests: Array<{ method: string; params?: unknown[] }> = [];
  let chainId = 8453;
  /**
   * Build a fake session, with namespaces when methods are given.
   * @param methods - Methods the wallet approved
   * @returns Fake session
   */
  const makeSession = (methods?: string[]) =>
    methods
      ? {
          topic: "t",
          namespaces: {
            eip155: { accounts: [`eip155:1:${ACCOUNT}`], methods },
          },
        }
      : { topic: "t" };
  const provider = {
    session: options.existingSession
      ? makeSession(options.existingMethods)
      : undefined,
    signer: { abortPairingAttempt: jest.fn() },
    on: jest.fn(),
    removeListener: jest.fn(),
    connect: jest.fn(() => {
      provider.session = makeSession(options.pairedMethods);
      return Promise.resolve();
    }),
    disconnect: jest.fn(() => {
      provider.session = undefined;
      return Promise.resolve();
    }),
    request: jest.fn((args: { method: string; params?: unknown[] }) => {
      requests.push(args);
      switch (args.method) {
        case "eth_requestAccounts":
        case "eth_accounts":
          return Promise.resolve([ACCOUNT]);
        case "eth_chainId":
          return Promise.resolve(`0x${chainId.toString(16)}`);
        case "wallet_switchEthereumChain": {
          if (options.rejectSwitch !== undefined) {
            return Promise.reject(
              Object.assign(new Error("switch failed"), {
                code: options.rejectSwitch,
              }),
            );
          }
          const [{ chainId: hex }] = args.params as [{ chainId: string }];
          chainId = Number.parseInt(hex, 16);
          return Promise.resolve(null);
        }
        case "wallet_addEthereumChain":
          return Promise.resolve(null);
        case "personal_sign":
          return Promise.resolve("0xsigned");
        default:
          return Promise.resolve(null);
      }
    }),
  } as unknown as FakeSetup["provider"];

  let listener: ((_s: { open: boolean }) => void) | null = null;
  const modal = {
    open: jest.fn(() => {
      listener?.({ open: true });
    }),
    close: jest.fn(() => Promise.resolve()),
    subscribeState: jest.fn((cb: (_s: { open: boolean }) => void) => {
      listener = cb;
      return () => {
        listener = null;
      };
    }),
    emit: (open: boolean) => listener?.({ open }),
  } as unknown as FakeSetup["modal"];

  const factory: WalletConnectFactory = {
    createProvider: jest.fn(() => Promise.resolve(provider)),
    createModal: jest.fn(() => Promise.resolve(modal)),
  };
  return { provider, modal, factory, requests };
}

const mockSignMessage = jest.fn(() => Promise.resolve("0xsigned"));

describe("WalletConnectProvider", () => {
  beforeEach(() => {
    // The global ethers mock has no network; give the adapter one
    (BrowserProvider as unknown as jest.Mock).mockImplementation(() => ({
      getNetwork: () => Promise.resolve({ chainId: 8453n }),
      getSigner: () => Promise.resolve({ signMessage: mockSignMessage }),
    }));
    mockSignMessage.mockClear();
  });

  it("is hidden when no project id is configured", () => {
    expect(createWalletConnectProvider()).toBeNull();
    expect(createWalletConnectProvider("")).toBeNull();
    expect(new WalletConnectProvider("").isInstalled()).toBe(false);
  });

  it("is available and shared when a project id is configured", () => {
    const first = createWalletConnectProvider("project-id");
    expect(first).not.toBeNull();
    expect(first?.isInstalled()).toBe(true);
    expect(createWalletConnectProvider("project-id")).toBe(first);
  });

  it("refuses to connect without a project id", async () => {
    const { factory } = setup();
    const wc = new WalletConnectProvider("", factory);
    await expect(wc.connect()).rejects.toThrow("not configured");
    expect(factory.createProvider).not.toHaveBeenCalled();
  });

  it("pairs through the modal and returns the wallet's accounts", async () => {
    const { factory, modal, provider } = setup();
    const wc = new WalletConnectProvider("project-id", factory);

    const accounts = await wc.connect("evm");

    expect(modal.open).toHaveBeenCalled();
    expect(provider.connect).toHaveBeenCalled();
    expect(modal.close).toHaveBeenCalled();
    expect(accounts[0].address).toBe(ACCOUNT);
    expect(accounts[0].chainType).toBe("evm");
    expect(wc.providers.evm).toBe(provider);
    await expect(wc.getAccounts()).resolves.toHaveLength(1);
  });

  it("reuses an existing session without opening the modal", async () => {
    const { factory, modal } = setup({ existingSession: true });
    const wc = new WalletConnectProvider("project-id", factory);

    await wc.connect();

    expect(modal.open).not.toHaveBeenCalled();
    expect(factory.createModal).not.toHaveBeenCalled();
  });

  it("restores a stored session without opening the modal", async () => {
    const { factory, modal, provider } = setup({ existingSession: true });
    const wc = new WalletConnectProvider("project-id", factory);

    const accounts = await wc.restoreSession();

    expect(accounts).toHaveLength(1);
    expect(accounts[0].address.toLowerCase()).toBe(ACCOUNT);
    expect(wc.providers.evm).toBe(provider);
    expect(modal.open).not.toHaveBeenCalled();
    expect(factory.createModal).not.toHaveBeenCalled();
    expect(provider.connect).not.toHaveBeenCalled();
  });

  it("restores nothing when no session is stored", async () => {
    const { factory, provider } = setup();
    const wc = new WalletConnectProvider("project-id", factory);

    await expect(wc.restoreSession()).resolves.toEqual([]);
    expect(factory.createModal).not.toHaveBeenCalled();
    expect(provider.connect).not.toHaveBeenCalled();
    expect(provider.request).not.toHaveBeenCalled();
  });

  it("restores nothing without a project id", async () => {
    const { factory } = setup({ existingSession: true });
    const wc = new WalletConnectProvider("", factory);

    await expect(wc.restoreSession()).resolves.toEqual([]);
    expect(factory.createProvider).not.toHaveBeenCalled();
  });

  it("aborts pairing when the donor closes the modal", async () => {
    const { factory, modal, provider } = setup();
    (provider.connect as jest.Mock).mockImplementation(() => {
      modal.emit(false);
      return new Promise(() => {
        // Never settles: the donor closed the modal before approving
      });
    });
    const wc = new WalletConnectProvider("project-id", factory);

    const error = await wc.connect().catch((err: unknown) => err);
    expect(isWalletConnectionCancelled(error)).toBe(true);
    expect((error as Error).message).toMatch(/cancelled/);
    expect(provider.signer.abortPairingAttempt).toHaveBeenCalled();
  });

  it("gives up with a clear message when no pairing link arrives", async () => {
    jest.useFakeTimers();
    try {
      const { factory, provider } = setup();
      (provider.connect as jest.Mock).mockImplementation(
        () =>
          new Promise(() => {
            // Never settles: no pairing link, as in a blocked in-app browser
          }),
      );
      const wc = new WalletConnectProvider("project-id", factory);

      const result = wc.connect().catch((error: Error) => error);
      await jest.advanceTimersByTimeAsync(PAIRING_LINK_TIMEOUT_MS);
      await expect(result).resolves.toHaveProperty(
        "message",
        PAIRING_LINK_TIMEOUT_MESSAGE,
      );
      expect(provider.signer.abortPairingAttempt).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps waiting once a pairing link has arrived", async () => {
    jest.useFakeTimers();
    try {
      const { factory, provider } = setup();
      let resolveConnect: (() => void) | null = null;
      (provider.on as jest.Mock).mockImplementation((...args: unknown[]) => {
        if (args[0] === "display_uri") (args[1] as () => void)();
      });
      (provider.connect as jest.Mock).mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveConnect = () => {
              (provider as { session?: unknown }).session = { topic: "t" };
              resolve();
            };
          }),
      );
      const wc = new WalletConnectProvider("project-id", factory);

      const result = wc.connect();
      await jest.advanceTimersByTimeAsync(PAIRING_LINK_TIMEOUT_MS * 2);
      resolveConnect?.();

      await expect(result).resolves.toHaveLength(1);
      expect(provider.signer.abortPairingAttempt).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("switches chain with wallet_switchEthereumChain", async () => {
    const { factory, requests } = setup();
    const wc = new WalletConnectProvider("project-id", factory);
    await wc.connect();

    await wc.switchChain(42161, "evm");

    expect(requests).toContainEqual({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xa4b1" }],
    });
  });

  it("adds the chain when the wallet does not know it", async () => {
    const { factory, requests } = setup({ rejectSwitch: 4902 });
    const wc = new WalletConnectProvider("project-id", factory);
    await wc.connect();

    await wc.switchChain(137, "evm");

    expect(requests.some((r) => r.method === "wallet_addEthereumChain")).toBe(
      true,
    );
  });

  it("reports a refused chain switch", async () => {
    const { factory } = setup({ rejectSwitch: 4001 });
    const wc = new WalletConnectProvider("project-id", factory);
    await wc.connect();

    await expect(wc.switchChain(137, "evm")).rejects.toThrow("Please switch");
  });

  it("signs messages through the connected wallet", async () => {
    const { factory } = setup();
    const wc = new WalletConnectProvider("project-id", factory);
    await wc.connect();

    await expect(wc.signMessage("hello", "evm")).resolves.toBe("0xsigned");
    expect(mockSignMessage).toHaveBeenCalledWith("hello");
  });

  it("ends the WalletConnect session on disconnect", async () => {
    const { factory, provider } = setup();
    const wc = new WalletConnectProvider("project-id", factory);
    await wc.connect();

    await wc.disconnect();

    expect(provider.disconnect).toHaveBeenCalled();
    await expect(wc.getAccounts()).resolves.toEqual([]);
    await expect(wc.signMessage("x", "evm")).rejects.toThrow("not connected");
  });

  it("rejects calls before connecting", async () => {
    const wc = new WalletConnectProvider("project-id", setup().factory);
    await expect(wc.switchChain(1, "evm")).rejects.toThrow("not connected");
    await expect(
      wc.signTransaction({ chainType: "evm" } as never),
    ).rejects.toThrow("only supports EVM");
  });
});

describe("WalletConnect sessions that cannot sign", () => {
  beforeEach(() => {
    (BrowserProvider as unknown as jest.Mock).mockImplementation(() => ({
      getNetwork: () => Promise.resolve({ chainId: 8453n }),
      getSigner: () => Promise.resolve({ signMessage: mockSignMessage }),
    }));
  });

  it("drops a stored session that can neither sign nor transact", async () => {
    const { provider, factory } = setup({
      existingSession: true,
      existingMethods: ["eth_chainId"],
    });
    const wc = new WalletConnectProvider("project-id", factory);

    await expect(wc.restoreSession()).resolves.toEqual([]);
    expect(provider.disconnect).toHaveBeenCalled();
  });

  it("pairs afresh when the stored session can neither sign nor transact", async () => {
    const { provider, modal, factory } = setup({
      existingSession: true,
      existingMethods: ["eth_chainId"],
      pairedMethods: ["personal_sign", "eth_sendTransaction"],
    });
    const wc = new WalletConnectProvider("project-id", factory);

    const accounts = await wc.connect("evm");

    expect(provider.disconnect).toHaveBeenCalled();
    expect(modal.open).toHaveBeenCalled();
    expect(accounts[0]?.address).toBe(ACCOUNT);
  });

  it("keeps a transaction-only session (Safe{Wallet} phone app)", async () => {
    const { provider, factory } = setup({
      pairedMethods: ["eth_sendTransaction", "wallet_sendCalls"],
    });
    const wc = new WalletConnectProvider("project-id", factory);

    const accounts = await wc.connect("evm");

    expect(accounts[0]?.address).toBe(ACCOUNT);
    expect(provider.disconnect).not.toHaveBeenCalled();
  });

  it("closes a new session that can neither sign nor transact and says why", async () => {
    const { provider, factory } = setup({
      pairedMethods: ["eth_chainId"],
    });
    const wc = new WalletConnectProvider("project-id", factory);

    await expect(wc.connect("evm")).rejects.toThrow(
      SIGNING_NOT_APPROVED_MESSAGE,
    );
    expect(provider.disconnect).toHaveBeenCalled();
  });
});

describe("sessionIsUsable", () => {
  /**
   * A session whose one account may use the given methods.
   * @param methods - Allowed methods
   * @returns The session
   */
  function session(methods: string[]): unknown {
    return {
      namespaces: { eip155: { accounts: ["eip155:8453:0xabc"], methods } },
    };
  }

  it("accepts signing sessions and transaction-only sessions", () => {
    expect(sessionIsUsable(session(["personal_sign"]))).toBe(true);
    expect(sessionIsUsable(session(["eth_sendTransaction"]))).toBe(true);
  });

  it("refuses a session that can do neither", () => {
    expect(sessionIsUsable(session(["eth_chainId"]))).toBe(false);
  });
});

describe("sessionAllowsSigning", () => {
  it("allows sessions whose accounts may use personal_sign", () => {
    expect(
      sessionAllowsSigning({
        namespaces: {
          eip155: { accounts: ["eip155:1:0xabc"], methods: ["personal_sign"] },
        },
      }),
    ).toBe(true);
  });

  it("refuses a session whose account namespace leaves personal_sign out", () => {
    expect(
      sessionAllowsSigning({
        namespaces: {
          eip155: { accounts: ["eip155:1:0xabc"], methods: ["eth_sign"] },
        },
      }),
    ).toBe(false);
  });

  it("allows sessions without namespace details", () => {
    expect(sessionAllowsSigning({ topic: "t" })).toBe(true);
    expect(
      sessionAllowsSigning({ namespaces: { eip155: { accounts: [] } } }),
    ).toBe(true);
  });
});

describe("getWalletConnectChainIds", () => {
  it("lists the default chain first and only configured EVM chains", () => {
    const ids = getWalletConnectChainIds();
    expect(ids[0]).toBe(8453);
    expect(ids).toEqual(expect.arrayContaining([1, 10, 137, 42161, 43114]));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("buildMetadata", () => {
  it("uses the page origin on the website, with no redirect", () => {
    const metadata = buildMetadata(false);
    expect(metadata.url).toBe(window.location.origin);
    expect(metadata.icons).toEqual([
      `${window.location.origin}/icons/favicon.ico`,
    ]);
    expect(metadata.redirect).toBeUndefined();
  });

  it("names the public site inside the app shell, not https://localhost", () => {
    const metadata = buildMetadata(true);
    expect(metadata.url).toBe("https://giveprotocol.io");
    expect(metadata.icons).toEqual([
      "https://giveprotocol.io/icons/favicon.ico",
    ]);
  });

  it("tells the wallet how to return to the app", () => {
    expect(buildMetadata(true).redirect).toEqual({
      native: "giveprotocol://wc",
      universal: "https://giveprotocol.io/wc",
    });
  });

  it("defaults to the website metadata outside the app shell", () => {
    expect(buildMetadata().redirect).toBeUndefined();
  });
});
