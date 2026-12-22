/**
 * WalletConnect Provider
 * Connects phone and desktop wallets through the WalletConnect protocol (Reown).
 * Exposes a standard EIP-1193 provider, so the rest of the app (Web3Context,
 * useDonation, wallet sign-in) works with it exactly as with an injected wallet.
 */

import { Logger } from "@/utils/logger";
import { getEnv } from "@/config/env";
import {
  EVM_CHAIN_CONFIGS,
  DEFAULT_EVM_CHAIN_ID,
  type EVMChainId,
} from "@/config/chains/evm";
import type {
  ChainType,
  UnifiedAccount,
  UnifiedWalletProvider,
  UnifiedTransactionRequest,
  WalletCategory,
} from "@/types/wallet";
import { EVMAdapter } from "../adapters/EVMAdapter";
import { WalletConnectionCancelledError } from "../errors";
import {
  isNativeApp,
  getNativeScheme,
  NATIVE_APP_SITE_URL,
} from "@/lib/platform";

/** Minimal shape of the WalletConnect EIP-1193 provider used here. */
export interface WalletConnectEthereumProvider {
  request: (_args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on: (_event: string, _handler: (..._args: unknown[]) => void) => unknown;
  removeListener: (
    _event: string,
    _handler: (..._args: unknown[]) => void,
  ) => unknown;
  connect: (_opts?: { chains?: number[] }) => Promise<void>;
  disconnect: () => Promise<void>;
  session?: unknown;
  signer: {
    abortPairingAttempt: () => void;
  };
}

/** Minimal shape of the Reown modal used here. */
export interface WalletConnectModal {
  open: () => Promise<void> | void;
  close: () => Promise<void> | void;
  subscribeState: (_cb: (_state: { open: boolean }) => void) => () => void;
}

/** Factory signature, injectable for tests. */
export interface WalletConnectFactory {
  createProvider: (
    _projectId: string,
  ) => Promise<WalletConnectEthereumProvider>;
  createModal: (
    _provider: WalletConnectEthereumProvider,
    _projectId: string,
  ) => Promise<WalletConnectModal>;
}

/** How long to wait for WalletConnect to hand back a pairing link. */
export const PAIRING_LINK_TIMEOUT_MS = 15_000;

/** Shown when no pairing link arrives, e.g. in some in-app browser windows. */
export const PAIRING_LINK_TIMEOUT_MESSAGE =
  "Could not reach WalletConnect from this browser window. Open this page in Chrome or Safari and try again.";

/**
 * Shown when the wallet approved a session that can neither sign messages nor
 * send transactions. (The Safe{Wallet} phone app only sends transactions;
 * that is enough, because a Safe can prove control with a transaction.)
 */
export const SIGNING_NOT_APPROVED_MESSAGE =
  "Your wallet connected without permission to sign messages or send transactions, so the connection was closed. Connect the wallet again and approve the new connection request.";

/** Session namespace fields read here. */
interface SessionNamespace {
  accounts?: unknown;
  methods?: unknown;
}

/**
 * Whether one session namespace allows personal_sign for its accounts.
 * @param ns - Session namespace
 * @returns True when it has no accounts or lists personal_sign
 */
function namespaceAllowsSigning(ns: SessionNamespace): boolean {
  const hasAccounts = Array.isArray(ns.accounts) && ns.accounts.length > 0;
  if (!hasAccounts) return true;
  return Array.isArray(ns.methods) && ns.methods.includes("personal_sign");
}

/**
 * Whether a WalletConnect session lets the app ask for personal_sign on every
 * account it exposes. A session without namespace details counts as allowed.
 * @param session - The provider's current session
 * @returns False only when an account's namespace leaves personal_sign out
 */
export function sessionAllowsSigning(session: unknown): boolean {
  if (typeof session !== "object" || session === null) return true;
  const { namespaces } = session as { namespaces?: unknown };
  if (typeof namespaces !== "object" || namespaces === null) return true;
  return Object.values(namespaces as Record<string, SessionNamespace>).every(
    namespaceAllowsSigning,
  );
}

/**
 * Whether one session namespace allows eth_sendTransaction for its accounts.
 * @param ns - Session namespace
 * @returns True when it has no accounts or lists eth_sendTransaction
 */
function namespaceAllowsTransactions(ns: SessionNamespace): boolean {
  const hasAccounts = Array.isArray(ns.accounts) && ns.accounts.length > 0;
  if (!hasAccounts) return true;
  return (
    Array.isArray(ns.methods) && ns.methods.includes("eth_sendTransaction")
  );
}

/**
 * Whether a WalletConnect session is usable: it can sign messages, or at
 * least send transactions (the Safe{Wallet} phone app, which refuses every
 * signing method; its Safe proves control with a transaction instead).
 * @param session - The provider's current session
 * @returns False only when it can do neither
 */
export function sessionIsUsable(session: unknown): boolean {
  if (sessionAllowsSigning(session)) return true;
  const { namespaces } = session as { namespaces?: unknown };
  return Object.values(namespaces as Record<string, SessionNamespace>).every(
    namespaceAllowsTransactions,
  );
}

/**
 * Read the WalletConnect (Reown Cloud) project id from the environment.
 * @returns The project id, or an empty string when unset
 */
export function getWalletConnectProjectId(): string {
  return (getEnv("VITE_WALLETCONNECT_PROJECT_ID") ?? "").trim();
}

/**
 * All supported EVM chain ids, default chain first.
 * @returns Chain ids for the WalletConnect session
 */
export function getWalletConnectChainIds(): number[] {
  const ids = Object.keys(EVM_CHAIN_CONFIGS).map(Number);
  return [
    DEFAULT_EVM_CHAIN_ID,
    ...ids.filter((id) => id !== DEFAULT_EVM_CHAIN_ID),
  ];
}

/**
 * Build the RPC map handed to WalletConnect for read calls.
 * @returns Map of chain id to RPC URL
 */
function buildRpcMap(): Record<number, string> {
  const map: Record<number, string> = {};
  for (const id of getWalletConnectChainIds()) {
    const config = EVM_CHAIN_CONFIGS[id as EVMChainId];
    if (config?.rpcUrls[0]) {
      map[id] = config.rpcUrls[0];
    }
  }
  return map;
}

/** Site metadata shown inside the donor's wallet app. */
export interface WalletConnectMetadata {
  name: string;
  description: string;
  url: string;
  icons: string[];
  /** Where the wallet sends the donor back after approving (app shell only). */
  redirect?: { native: string; universal: string };
}

/**
 * Site metadata shown inside the donor's wallet app. Inside the app shell the
 * page origin is https://localhost, so the app names the public site instead
 * and tells the wallet how to return to the app.
 * @param native - Whether the code runs in the app shell (defaults to isNativeApp())
 * @returns WalletConnect metadata
 */
export function buildMetadata(
  native: boolean = isNativeApp(),
): WalletConnectMetadata {
  if (native) {
    const site = NATIVE_APP_SITE_URL;
    return {
      name: "Give Protocol",
      description: "Verified charitable giving",
      url: site,
      icons: [`${site}/icons/favicon.ico`],
      redirect: {
        native: `${getNativeScheme()}://wc`,
        universal: `${site}/wc`,
      },
    };
  }
  const origin =
    typeof window === "undefined"
      ? "https://giveprotocol.io"
      : window.location.origin;
  return {
    name: "Give Protocol",
    description: "Verified charitable giving",
    url: origin,
    icons: [`${origin}/icons/favicon.ico`],
  };
}

/**
 * End a session that cannot sign, so the next connection pairs afresh.
 * @param provider - WalletConnect provider
 * @returns Resolves once the session is ended, or the attempt failed
 */
async function dropSession(
  provider: WalletConnectEthereumProvider,
): Promise<void> {
  Logger.warn(
    "WalletConnect session allows neither signing nor transactions; ending it",
  );
  try {
    await provider.disconnect();
  } catch (error) {
    Logger.warn("Could not end WalletConnect session", { error });
  }
}

/**
 * Default factory: loads the WalletConnect packages only when the donor
 * chooses WalletConnect, so they add nothing to the initial page load.
 */
const defaultFactory: WalletConnectFactory = {
  async createProvider(projectId) {
    const { EthereumProvider } =
      await import("@walletconnect/ethereum-provider");
    const chainIds = getWalletConnectChainIds();
    const provider = await EthereumProvider.init({
      projectId,
      optionalChains: chainIds as [number, ...number[]],
      rpcMap: buildRpcMap(),
      metadata: buildMetadata(),
      showQrModal: false,
      telemetryEnabled: false,
    });
    return provider as unknown as WalletConnectEthereumProvider;
  },

  async createModal(provider, projectId) {
    const [{ createAppKit }, { defineChain }] = await Promise.all([
      import("@reown/appkit/core"),
      import("@reown/appkit/networks"),
    ]);
    const networks = getWalletConnectChainIds().map((id) => {
      const config = EVM_CHAIN_CONFIGS[id as EVMChainId];
      return defineChain({
        id,
        caipNetworkId: `eip155:${id}`,
        chainNamespace: "eip155",
        name: config.name,
        nativeCurrency: config.nativeCurrency,
        rpcUrls: { default: { http: config.rpcUrls } },
        blockExplorers: {
          default: { name: config.name, url: config.blockExplorerUrls[0] },
        },
        testnet: config.isTestnet,
      });
    });
    const modal = createAppKit({
      projectId,
      networks: networks as [
        (typeof networks)[number],
        ...(typeof networks)[number][],
      ],
      universalProvider: provider as unknown as Parameters<
        typeof createAppKit
      >[0]["universalProvider"],
      manualWCControl: true,
      metadata: buildMetadata(),
      enableInjected: false,
      enableEIP6963: false,
      enableCoinbase: false,
      enableWalletGuide: false,
      allowUnsupportedChain: false,
      themeMode: "light",
      themeVariables: {
        "--w3m-accent": "#059669",
        "--w3m-font-family": "'DM Sans', system-ui, sans-serif",
        "--w3m-z-index": 200,
      },
      features: {
        analytics: false,
        email: false,
        socials: false,
        swaps: false,
        onramp: false,
        send: false,
        receive: false,
        history: false,
        pay: false,
        smartSessions: false,
        reownAuthentication: false,
        legalCheckbox: false,
      },
    });
    return modal as unknown as WalletConnectModal;
  },
};

/**
 * WalletConnectProvider - connects any WalletConnect-compatible wallet.
 * On a phone the modal lists wallet apps and deep-links to the chosen one;
 * on a desktop it shows a QR code.
 */
export class WalletConnectProvider implements UnifiedWalletProvider {
  readonly name = "WalletConnect";
  readonly icon = "walletconnect";
  readonly category: WalletCategory = "multichain";
  readonly supportedChainTypes: ChainType[] = ["evm"];

  private readonly projectId: string;
  private readonly factory: WalletConnectFactory;
  private ethProvider: WalletConnectEthereumProvider | null = null;
  private modal: WalletConnectModal | null = null;
  private evmAdapter: EVMAdapter | null = null;

  /**
   * @param projectId - Reown Cloud project id (defaults to the env var)
   * @param factory - Package loader, replaceable in tests
   */
  constructor(
    projectId: string = getWalletConnectProjectId(),
    factory: WalletConnectFactory = defaultFactory,
  ) {
    this.projectId = projectId;
    this.factory = factory;
  }

  get providers() {
    return {
      evm: this.ethProvider,
    };
  }

  /**
   * WalletConnect needs no extension; it is available whenever a project id is configured.
   * @returns True when a project id is set
   */
  isInstalled(): boolean {
    return this.projectId.length > 0;
  }

  /**
   * Load the provider once and reuse it, so an existing session survives reloads.
   * @returns The WalletConnect EIP-1193 provider
   */
  private async ensureProvider(): Promise<WalletConnectEthereumProvider> {
    if (!this.ethProvider) {
      this.ethProvider = await this.factory.createProvider(this.projectId);
    }
    return this.ethProvider;
  }

  /**
   * Open the wallet picker and wait for the donor to approve the session.
   * @param provider - WalletConnect provider
   */
  private async pair(provider: WalletConnectEthereumProvider): Promise<void> {
    if (!this.modal) {
      this.modal = await this.factory.createModal(provider, this.projectId);
    }
    const modal = this.modal;
    const subscriptions: Array<() => void> = [];
    let linkTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        // Without a pairing link the wallet can never be opened, and the
        // picker would spin forever. Give up with a clear message instead.
        /** Give up on pairing when no link has arrived in time. */
        const onLinkTimeout = () => {
          provider.signer.abortPairingAttempt();
          reject(new Error(PAIRING_LINK_TIMEOUT_MESSAGE));
        };
        /** A pairing link arrived, so the wallet can be opened: stop the clock. */
        const onDisplayUri = () => clearTimeout(linkTimer);
        linkTimer = setTimeout(onLinkTimeout, PAIRING_LINK_TIMEOUT_MS);
        provider.on("display_uri", onDisplayUri);
        subscriptions.push(() =>
          provider.removeListener("display_uri", onDisplayUri),
        );
        subscriptions.push(
          modal.subscribeState((state) => {
            if (!state.open && !provider.session) {
              provider.signer.abortPairingAttempt();
              reject(new WalletConnectionCancelledError());
            }
          }),
        );
        Promise.resolve(modal.open()).catch(reject);
        provider.connect().then(resolve, reject);
      });
    } finally {
      clearTimeout(linkTimer);
      subscriptions.forEach((unsubscribe) => unsubscribe());
      await modal.close();
    }
  }

  /**
   * Connect a wallet through WalletConnect
   * @param _chainType - Chain type (only EVM supported)
   * @returns Connected accounts
   */
  async connect(_chainType: ChainType = "evm"): Promise<UnifiedAccount[]> {
    if (!this.isInstalled()) {
      throw new Error("WalletConnect is not configured");
    }
    try {
      const provider = await this.ensureProvider();
      if (provider.session && !sessionIsUsable(provider.session)) {
        // An older session that cannot sign: start over with a fresh one.
        await dropSession(provider);
      }
      if (!provider.session) {
        await this.pair(provider);
      }
      if (!sessionIsUsable(provider.session)) {
        await dropSession(provider);
        throw new Error(SIGNING_NOT_APPROVED_MESSAGE);
      }
      this.evmAdapter = new EVMAdapter(provider);
      const accounts = await this.evmAdapter.connect();
      if (accounts.length === 0) {
        throw new Error("No accounts connected");
      }
      Logger.info("WalletConnect connected", { accountCount: accounts.length });
      return accounts;
    } catch (error) {
      Logger.error("WalletConnect connection failed", { error });
      throw error;
    }
  }

  /**
   * Reconnect a WalletConnect session still stored in this browser, for example
   * after the page reloads while the donor was in their wallet app. Never opens
   * the wallet picker or the wallet app.
   * @returns Connected accounts, or an empty list when no session is stored
   */
  async restoreSession(): Promise<UnifiedAccount[]> {
    if (!this.isInstalled()) {
      return [];
    }
    const provider = await this.ensureProvider();
    if (provider.session && !sessionIsUsable(provider.session)) {
      await dropSession(provider);
    }
    if (!provider.session) {
      return [];
    }
    this.evmAdapter = new EVMAdapter(provider);
    const accounts = await this.evmAdapter.connect();
    Logger.info("WalletConnect session restored", {
      accountCount: accounts.length,
    });
    return accounts;
  }

  /**
   * End the WalletConnect session (on the relay and in the wallet), then clear local state.
   */
  async disconnect(): Promise<void> {
    try {
      if (this.ethProvider?.session) {
        await this.ethProvider.disconnect();
      }
      if (this.evmAdapter) {
        await this.evmAdapter.disconnect();
      }
    } catch (error) {
      Logger.error("WalletConnect disconnect failed", { error });
      throw error;
    } finally {
      this.evmAdapter = null;
      Logger.info("WalletConnect disconnected");
    }
  }

  /**
   * Get connected accounts
   * @param _chainType - Optional chain type filter
   * @returns Accounts
   */
  getAccounts(_chainType?: ChainType): Promise<UnifiedAccount[]> {
    if (this.evmAdapter) {
      return this.evmAdapter.getAccounts();
    }
    return Promise.resolve([]);
  }

  /**
   * Switch chain (wallet_switchEthereumChain, then wallet_addEthereumChain if needed)
   * @param chainId - Target chain id
   * @param _chainType - Chain type
   */
  async switchChain(
    chainId: number | string,
    _chainType: ChainType,
  ): Promise<void> {
    if (!this.evmAdapter) {
      throw new Error("WalletConnect not connected");
    }
    await this.evmAdapter.switchChain(Number(chainId));
  }

  /**
   * Send a transaction through the connected wallet
   * @param tx - Transaction request
   * @returns Transaction hash
   */
  signTransaction(tx: UnifiedTransactionRequest): Promise<string> {
    if (tx.chainType === "evm" && this.evmAdapter) {
      return this.evmAdapter.signTransaction(tx);
    }
    return Promise.reject(
      new Error("WalletConnect only supports EVM transactions"),
    );
  }

  /**
   * Sign a message with personal_sign
   * @param message - Message to sign
   * @param _chainType - Chain type
   * @returns Signature
   */
  signMessage(
    message: string | Uint8Array,
    _chainType: ChainType,
  ): Promise<string> {
    if (this.evmAdapter) {
      return this.evmAdapter.signMessage(message);
    }
    return Promise.reject(new Error("WalletConnect not connected"));
  }
}

let sharedProvider: WalletConnectProvider | null = null;

/**
 * Get the shared WalletConnect provider when a project id is configured.
 * One instance per page, because WalletConnect keeps one relay client and session.
 * @param projectId - Reown Cloud project id (defaults to the env var)
 * @returns The provider, or null when VITE_WALLETCONNECT_PROJECT_ID is unset
 */
export function createWalletConnectProvider(
  projectId: string = getWalletConnectProjectId(),
): WalletConnectProvider | null {
  if (projectId.length === 0) {
    return null;
  }
  if (!sharedProvider) {
    sharedProvider = new WalletConnectProvider(projectId);
  }
  return sharedProvider;
}
