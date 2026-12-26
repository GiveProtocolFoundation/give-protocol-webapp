import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Logo } from "./Logo";
import { ConnectButton } from "./web3/ConnectButton";
import { ClientOnly } from "./ClientOnly";
import { SettingsMenu } from "./SettingsMenu";
import { WalletButton, NetworkSelector } from "./Wallet";
import type { NetworkType, WalletProviderType } from "./Wallet";
import { switchEvmNetwork, switchSolanaNetwork } from "./appNavbarHelpers";
import { Menu, X, LogOut } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { useAuth } from "@/contexts/AuthContext";
import { useWeb3 } from "@/contexts/Web3Context";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import { DOCS_CONFIG } from "@/config/docs";
import { hasDeployedContracts } from "@/config/contracts";
import type { ChainId } from "@/config/contracts";
import { NETWORKS } from "./Wallet/types";

const NAV_LINK_BASE =
  "flex items-center whitespace-nowrap px-3 h-[60px] text-sm font-medium tracking-wide transition-colors duration-200 border-b-2";

// Desktop navigation links component
const DesktopNavLinks: React.FC<{
  isLimitedNavPage: boolean;
  isActive: (_path: string) => string;
  isAuthenticated: boolean;
  handleDashboardClick: () => void;
  t: (_key: string) => string;
}> = ({
  isLimitedNavPage,
  isActive,
  isAuthenticated,
  handleDashboardClick,
  t,
}) => {
  if (isLimitedNavPage) {
    return (
      <>
        <Link to="/about" className={`${NAV_LINK_BASE} ${isActive("/about")}`}>
          {t("nav.about")}
        </Link>
        <a
          href={DOCS_CONFIG.url}
          className={`${NAV_LINK_BASE} border-transparent text-[rgba(255,255,255,0.75)] hover:text-emerald-300`}
        >
          {t("nav.docs")}
        </a>
        <Link to="/legal" className={`${NAV_LINK_BASE} ${isActive("/legal")}`}>
          {t("nav.legal")}
        </Link>
        <Link
          to="/privacy"
          className={`${NAV_LINK_BASE} ${isActive("/privacy")}`}
        >
          {t("nav.privacy")}
        </Link>
      </>
    );
  }

  return (
    <>
      <Link to="/browse" className={`${NAV_LINK_BASE} ${isActive("/browse")}`}>
        {t("nav.browse")}
      </Link>
      <Link
        to="/opportunities"
        className={`${NAV_LINK_BASE} ${isActive("/opportunities")}`}
      >
        {t("nav.opportunities")}
      </Link>
      {isAuthenticated && (
        <>
          <Link
            to="/contributions"
            className={`${NAV_LINK_BASE} ${isActive("/contributions")}`}
          >
            {t("nav.contributions")}
          </Link>
          <button
            onClick={handleDashboardClick}
            className="inline-flex items-center whitespace-nowrap px-4 py-1.5 rounded-lg text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-600 shadow-sm transition-colors duration-200"
          >
            {t("nav.dashboard")}
          </button>
        </>
      )}
    </>
  );
};

// Mobile navigation links component
const MobileNavLinks: React.FC<{
  isLimitedNavPage: boolean;
  isActive: (_path: string) => string;
  isAuthenticated: boolean;
  handleDashboardClick: () => void;
  handleLinkClick: () => void;
  t: (_key: string) => string;
}> = ({
  isLimitedNavPage,
  isActive,
  isAuthenticated,
  handleDashboardClick,
  handleLinkClick,
  t,
}) => {
  const location = useLocation();
  const handleDashboardAndClose = useCallback(() => {
    handleLinkClick();
    handleDashboardClick();
  }, [handleLinkClick, handleDashboardClick]);

  if (isLimitedNavPage) {
    return (
      <>
        <Link
          to="/about"
          className={`block px-3 py-3 rounded-md text-[0.82rem] font-medium ${isActive("/about")}`}
          onClick={handleLinkClick}
        >
          {t("nav.about")}
        </Link>
        <a
          href={DOCS_CONFIG.url}
          className="block px-3 py-3 rounded-md text-[0.82rem] font-medium text-[rgba(255,255,255,0.75)] hover:text-emerald-300"
          onClick={handleLinkClick}
        >
          {t("nav.docs")}
        </a>
        <Link
          to="/legal"
          className={`block px-3 py-3 rounded-md text-[0.82rem] font-medium ${isActive("/legal")}`}
          onClick={handleLinkClick}
        >
          {t("nav.legal")}
        </Link>
        <Link
          to="/privacy"
          className={`block px-3 py-3 rounded-md text-[0.82rem] font-medium ${isActive("/privacy")}`}
          onClick={handleLinkClick}
        >
          {t("nav.privacy")}
        </Link>
      </>
    );
  }

  return (
    <>
      <Link
        to="/browse"
        className={`block px-3 py-3 rounded-md text-[0.82rem] font-medium ${isActive("/browse")}`}
        onClick={handleLinkClick}
      >
        {t("nav.browse")}
      </Link>
      <Link
        to="/opportunities"
        className={`block px-3 py-3 rounded-md text-[0.82rem] font-medium ${isActive("/opportunities")}`}
        onClick={handleLinkClick}
      >
        {t("nav.opportunities")}
      </Link>
      {isAuthenticated && (
        <>
          <Link
            to="/contributions"
            className={`block px-3 py-3 rounded-md text-[0.82rem] font-medium ${isActive("/contributions")}`}
            onClick={handleLinkClick}
          >
            {t("nav.contributions")}
          </Link>
          <button
            onClick={handleDashboardAndClose}
            className={`block w-full text-left px-3 py-3 rounded-md text-[0.82rem] font-medium ${
              location.pathname === "/give-dashboard" ||
              location.pathname === "/charity-portal"
                ? "border-emerald-300 text-white"
                : "border-transparent text-[rgba(255,255,255,0.75)] hover:text-emerald-300"
            }`}
          >
            {t("nav.dashboard")}
          </button>
        </>
      )}
    </>
  );
};

// Mobile auth links for unauthenticated guests
const MobileAuthActions: React.FC<{
  handleLinkClick: () => void;
}> = ({ handleLinkClick }) => {
  const { t } = useTranslation();

  return (
    <div className="pt-2 mt-2 border-t border-white/10 flex flex-col gap-2 px-1">
      <Link
        to="/auth"
        onClick={handleLinkClick}
        className="flex items-center justify-center min-h-[44px] px-4 rounded-lg text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-600 transition-colors duration-200"
      >
        {t("nav.signIn", "Sign In")}
      </Link>
      <Link
        to="/auth/signup"
        onClick={handleLinkClick}
        className="flex items-center justify-center min-h-[44px] px-4 rounded-lg text-sm font-medium text-white/90 border border-white/20 hover:bg-white/10 transition-colors duration-200"
      >
        {t("auth.register", "Create Account")}
      </Link>
    </div>
  );
};

// Mobile menu wrapper to reduce nesting
const MobileMenu: React.FC<{
  isMenuOpen: boolean;
  children: React.ReactNode;
}> = ({ isMenuOpen, children }) => {
  if (!isMenuOpen) return null;

  return (
    <nav className="md:hidden" id="mobile-menu" aria-label="Mobile navigation">
      <div
        className="px-2 pt-2 pb-3 space-y-1 shadow-lg"
        style={{ background: "rgba(6, 78, 59, 0.95)" }}
      >
        {children}
      </div>
    </nav>
  );
};

// Mobile menu button component
const MobileMenuButton: React.FC<{
  isMenuOpen: boolean;
  toggleMenu: () => void;
  menuButtonRef: React.RefObject<HTMLButtonElement>;
}> = ({ isMenuOpen, toggleMenu, menuButtonRef }) => (
  <button
    ref={menuButtonRef}
    type="button"
    className="md:hidden inline-flex items-center justify-center p-2.5 rounded-md text-white hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-white"
    aria-controls="mobile-menu"
    aria-expanded={isMenuOpen}
    aria-label={isMenuOpen ? "Close menu" : "Open menu"}
    onClick={toggleMenu}
  >
    {isMenuOpen ? (
      <X className="block h-6 w-6" aria-hidden="true" />
    ) : (
      <Menu className="block h-6 w-6" aria-hidden="true" />
    )}
  </button>
);

// Nav header component to reduce nesting
const NavHeader: React.FC = () => (
  <Link
    to="/"
    className="min-h-[44px] min-w-[44px] flex items-center gap-2.5"
    aria-label="Give Protocol home"
  >
    <Logo className="h-8 w-8" />
    <span
      className="hidden min-[400px]:inline font-inter font-semibold text-white whitespace-nowrap"
      style={{ fontSize: "1.15rem", letterSpacing: "-0.01em" }}
    >
      Give Protocol
    </span>
  </Link>
);

// Nav actions component
const NavActions: React.FC<{
  isMenuOpen: boolean;
  toggleMenu: () => void;
  menuButtonRef: React.RefObject<HTMLButtonElement>;
  isAuthenticated: boolean;
  isConnected: boolean;
  address: string | null;
  network: NetworkType;
  visibleNetworks: typeof NETWORKS;
  onNetworkChange: (_network: NetworkType) => void;
  onDisconnect: () => void;
  onSignOut: () => void;
}> = ({
  isMenuOpen,
  toggleMenu,
  menuButtonRef,
  isAuthenticated,
  isConnected,
  address,
  network,
  visibleNetworks,
  onNetworkChange,
  onDisconnect,
  onSignOut,
}) => {
  const { t } = useTranslation();

  // Determine wallet provider from globalThis.ethereum
  const getWalletProvider = useCallback((): WalletProviderType => {
    const browserGlobal = globalThis as typeof globalThis & Window;
    if (typeof browserGlobal.window === "undefined" || !browserGlobal.ethereum)
      return "metamask";
    if (browserGlobal.ethereum.isMetaMask) return "metamask";
    return "metamask";
  }, []);

  const handleSwitchAccount = useCallback(() => {
    onDisconnect();
  }, [onDisconnect]);

  return (
    <div className="flex items-center space-x-2">
      <SettingsMenu />
      <ClientOnly>
        {isConnected && address && (
          <>
            <NetworkSelector
              currentNetwork={network}
              onNetworkChange={onNetworkChange}
              networks={visibleNetworks}
              className="hidden sm:block"
            />
            <WalletButton
              address={address}
              provider={getWalletProvider()}
              network={network}
              onDisconnect={onDisconnect}
              onSwitchAccount={handleSwitchAccount}
              onNetworkChange={onNetworkChange}
              isGuest={!isAuthenticated}
            />
          </>
        )}
        {!isConnected && !isAuthenticated && (
          <>
            <ConnectButton />
            <Link
              to="/auth"
              className="hidden sm:inline-flex items-center px-4 py-1.5 rounded-lg text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-600 transition-colors duration-200"
            >
              {t("nav.signIn")}
            </Link>
          </>
        )}
        {!isConnected && isAuthenticated && (
          <>
            <ConnectButton />
            <button
              onClick={onSignOut}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-white/75 hover:text-white hover:bg-white/10 transition-colors duration-200"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden md:inline">{t("nav.signOut")}</span>
            </button>
          </>
        )}
      </ClientOnly>
      <MobileMenuButton
        isMenuOpen={isMenuOpen}
        toggleMenu={toggleMenu}
        menuButtonRef={menuButtonRef}
      />
    </div>
  );
};

/** Main application navigation bar with responsive desktop/mobile menus, wallet connection, and network selection. */
export const AppNavbar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [network, setNetwork] = useState<NetworkType>("base");
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { t } = useTranslation();
  const { userType, logout, user } = useAuth();
  const { isConnected, address, disconnect, chainId, switchChain } = useWeb3();
  const multiChain = useMultiChainContext();

  // EVM chain ID to NetworkType mapping
  const chainIdToNetwork: Record<number, NetworkType> = useMemo(
    () => ({
      1: "ethereum",
      8453: "base",
      10: "optimism",
      42161: "arbitrum",
      137: "polygon",
      43114: "avalanche",
      84532: "base-sepolia",
      11155420: "optimism-sepolia",
      11155111: "ethereum-sepolia",
      421614: "arbitrum-sepolia",
      80002: "polygon-amoy",
      43113: "avalanche-fuji",
    }),
    [],
  );

  // Sync network state with chainId from Web3 context (EVM)
  useEffect(() => {
    const networkType = chainIdToNetwork[chainId ?? 0];
    if (networkType) {
      setNetwork(networkType);
    }
  }, [chainId, chainIdToNetwork]);

  // Sync network state when MultiChainContext switches to non-EVM chain
  useEffect(() => {
    if (multiChain.activeChainType === "solana") {
      setNetwork("solana-mainnet");
    }
  }, [multiChain.activeChainType, multiChain.activeAccount?.chainName]);

  // EVM NetworkType to chain ID mapping
  const evmChainIds: Partial<Record<NetworkType, number>> = useMemo(
    () => ({
      ethereum: 1,
      base: 8453,
      optimism: 10,
      arbitrum: 42161,
      polygon: 137,
      avalanche: 43114,
      "base-sepolia": 84532,
      "optimism-sepolia": 11155420,
      "ethereum-sepolia": 11155111,
      "arbitrum-sepolia": 421614,
      "polygon-amoy": 80002,
      "avalanche-fuji": 43113,
    }),
    [],
  );

  // Filter visible networks: only show chains with deployed contracts (EVM
  // mainnets), plus testnets and non-EVM chains which have separate gating
  const visibleNetworks = useMemo(() => {
    const supportedTypes = multiChain.wallet?.supportedChainTypes;
    const chainTypeMap: Record<string, string> = {
      evm: "evm",
      solana: "solana",
    };

    const allowedTypes =
      !supportedTypes || supportedTypes.length === 0
        ? new Set(["evm"])
        : new Set(supportedTypes.map((ct) => chainTypeMap[ct] || ct));

    return NETWORKS.filter((n) => {
      if (!allowedTypes.has(n.chainType)) return false;
      if (n.chainType !== "evm") return true;
      const chainId = evmChainIds[n.id];
      if (!chainId) return true;
      return hasDeployedContracts(chainId as ChainId);
    });
  }, [multiChain.wallet?.supportedChainTypes, evmChainIds]);

  const handleNetworkChange = useCallback(
    async (_network: NetworkType) => {
      const networkConfig = NETWORKS.find((n) => n.id === _network);
      if (!networkConfig) {
        setNetwork(_network);
        return;
      }
      const deps = {
        evmChainIds,
        isConnected,
        setNetwork,
        switchChain,
        multiChain,
      };
      if (networkConfig.chainType === "evm") {
        await switchEvmNetwork(_network, deps);
      } else if (networkConfig.chainType === "solana") {
        switchSolanaNetwork(_network, deps);
      }
    },
    [isConnected, switchChain, multiChain, evmChainIds],
  );

  const handleDisconnect = useCallback(async () => {
    try {
      // Disconnect wallet first
      await disconnect();

      // If user is logged in, also log them out
      if (user) {
        try {
          await logout();
        } catch (logoutError) {
          // Log but don't block - we still want to redirect
          console.warn("Logout failed during disconnect:", logoutError);
        }
        navigate("/auth");
      }
    } catch (err) {
      console.error("Disconnect failed:", err);
    }
  }, [disconnect, logout, user, navigate]);

  const handleSignOut = useCallback(async () => {
    try {
      await logout();
    } catch (err) {
      console.warn("Logout failed:", err);
    }
    navigate("/auth");
  }, [logout, navigate]);

  // Check if current page should only show limited navigation
  const isLimitedNavPage = useMemo(
    () => ["/about", "/legal", "/privacy"].includes(location.pathname),
    [location.pathname],
  );

  const isActive = useCallback(
    (path: string) =>
      location.pathname === path
        ? "border-emerald-300 text-white"
        : "border-transparent text-[rgba(255,255,255,0.75)] hover:text-emerald-300",
    [location.pathname],
  );

  const toggleMenu = useCallback(() => {
    setIsMenuOpen(!isMenuOpen);
  }, [isMenuOpen]);

  const handleLinkClick = useCallback(() => {
    setIsMenuOpen(false);
  }, []);

  // Close menu when route changes
  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.pathname]);

  // Focus first menu item when mobile menu opens (WCAG 2.4.3)
  useEffect(() => {
    if (!isMenuOpen) return;
    const mobileMenu = document.getElementById("mobile-menu");
    const firstFocusable = mobileMenu?.querySelector<HTMLElement>(
      "a[href], button:not([disabled])",
    );
    firstFocusable?.focus();
  }, [isMenuOpen]);

  // Close mobile menu on Escape key and return focus to toggle button
  useEffect(() => {
    /** Closes the mobile menu when the Escape key is pressed and returns focus to the menu button. */
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Handle dashboard navigation based on user type
  const handleDashboardClick = useCallback(() => {
    if (userType === "admin") {
      navigate("/admin");
    } else if (userType === "charity") {
      navigate("/charity-portal");
    } else {
      navigate("/give-dashboard");
    }
  }, [userType, navigate]);

  return (
    <nav
      className="relative z-30 border-b shadow-lg"
      style={{
        background: "rgba(6, 78, 59, 0.92)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderColor: "rgba(52, 211, 153, 0.15)",
      }}
      aria-label="Application navigation"
    >
      <div className="max-w-7xl mx-auto px-4 flex justify-between items-center h-[60px]">
        <div className="flex items-center h-full">
          <NavHeader />
          <div className="hidden md:ml-8 md:flex md:items-center md:gap-1 h-full">
            <DesktopNavLinks
              isLimitedNavPage={isLimitedNavPage}
              isActive={isActive}
              isAuthenticated={Boolean(user)}
              handleDashboardClick={handleDashboardClick}
              t={t}
            />
          </div>
        </div>
        <NavActions
          isMenuOpen={isMenuOpen}
          toggleMenu={toggleMenu}
          menuButtonRef={menuButtonRef}
          isAuthenticated={Boolean(user)}
          isConnected={isConnected}
          address={address}
          network={network}
          visibleNetworks={visibleNetworks}
          onNetworkChange={handleNetworkChange}
          onDisconnect={handleDisconnect}
          onSignOut={handleSignOut}
        />
      </div>

      {/* Mobile menu */}
      <MobileMenu isMenuOpen={isMenuOpen}>
        <MobileNavLinks
          isLimitedNavPage={isLimitedNavPage}
          isActive={isActive}
          isAuthenticated={Boolean(user)}
          handleDashboardClick={handleDashboardClick}
          handleLinkClick={handleLinkClick}
          t={t}
        />
        {!user && !isConnected && (
          <MobileAuthActions handleLinkClick={handleLinkClick} />
        )}
        {Boolean(user) && !isConnected && (
          <button
            onClick={handleSignOut}
            className="flex items-center gap-2 w-full px-3 py-3 rounded-md text-[0.82rem] font-medium text-[rgba(255,255,255,0.75)] hover:text-emerald-300"
          >
            <LogOut className="h-4 w-4" />
            {t("nav.signOut")}
          </button>
        )}
      </MobileMenu>
    </nav>
  );
};
