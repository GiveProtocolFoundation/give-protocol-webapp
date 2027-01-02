import React, { useState, useEffect, useCallback } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "@/hooks/useTranslation";
import { usePageTitle } from "@/hooks/usePageTitle";
import {
  ShieldCheck,
  Wallet,
  Mail,
  Lock,
  Fingerprint,
  Eye,
  EyeOff,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FormInput } from "@/components/ui/FormInput";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ForgotPassword } from "@/components/auth/ForgotPassword";
import { AuthViewTabs } from "@/components/auth/AuthViewTabs";
import { WalletModal } from "@/components/web3/WalletModal/WalletModal";
import { useUnifiedAuth } from "@/hooks/useUnifiedAuth";
import type { WalletAuthStep } from "@/hooks/useUnifiedAuth";
import { useUnifiedWallets } from "@/hooks/useWallet";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import type { UnifiedWalletProvider, ChainType } from "@/types/wallet";
import { Logger } from "@/utils/logger";
import { rememberTermsAcceptance } from "@/services/termsAcceptanceService";
import { isWalletConnectionCancelled } from "@/lib/wallets/errors";

/**
 * Wallet sign-in accepts EVM wallets only until Polkadot and Solana get a
 * server-issued challenge flow (GP-47, decision D4).
 */
const SIGN_IN_CHAIN_TYPES: ChainType[] = ["evm"];

type View = "signin" | "forgotPassword";

/** Google "G" icon for social auth button. */
const GoogleIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908C16.658 14.251 17.64 11.943 17.64 9.2Z"
      fill="#4285F4"
    />
    <path
      d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
      fill="#34A853"
    />
    <path
      d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"
      fill="#FBBC05"
    />
    <path
      d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 6.29C4.672 4.163 6.656 3.58 9 3.58Z"
      fill="#EA4335"
    />
  </svg>
);

/** Show/hide toggle button for password fields. */
const PasswordToggle: React.FC<{
  showPassword: boolean;
  onToggle: () => void;
}> = ({ showPassword, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-label={showPassword ? "Hide password" : "Show password"}
    className="h-11 w-11 -mr-2 inline-flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 focus:outline-none transition-colors"
  >
    {showPassword ? (
      <EyeOff className="h-4 w-4" />
    ) : (
      <Eye className="h-4 w-4" />
    )}
  </button>
);

/** Sign-in form fields extracted to reduce JSX nesting depth. */
const SignInFormFields: React.FC<{
  email: string;
  password: string;
  loading: boolean;
  hasError: boolean;
  onEmailChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onPasswordChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onForgotPassword: () => void;
  onSubmit: (_e: React.FormEvent) => void;
}> = ({
  email,
  password,
  loading,
  hasError,
  onEmailChange,
  onPasswordChange,
  onForgotPassword,
  onSubmit,
}) => {
  const { t } = useTranslation();
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label
          htmlFor="signin-email"
          className="block text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider mb-1.5"
        >
          {t("auth.signin.emailPlaceholder")}
        </label>
        <FormInput
          id="signin-email"
          icon={<Mail className="h-4 w-4" />}
          type="email"
          inputMode="email"
          value={email}
          onChange={onEmailChange}
          placeholder={t("auth.signin.emailPlaceholder")}
          required
          autoComplete="email"
          aria-describedby={hasError ? "signin-form-error" : undefined}
          aria-invalid={hasError}
        />
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <label
            htmlFor="signin-password"
            className="block text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider"
          >
            {t("auth.signin.passwordPlaceholder")}
          </label>
          <button
            type="button"
            onClick={onForgotPassword}
            className="min-h-[36px] px-1 py-1.5 -my-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline transition-colors"
          >
            {t("auth.signin.forgotPasswordLink")}
          </button>
        </div>
        <FormInput
          id="signin-password"
          icon={<Lock className="h-4 w-4" />}
          type={showPassword ? "text" : "password"}
          value={password}
          onChange={onPasswordChange}
          placeholder={t("auth.signin.passwordPlaceholder")}
          required
          autoComplete="current-password"
          aria-describedby={hasError ? "signin-form-error" : undefined}
          aria-invalid={hasError}
          rightElement={
            <PasswordToggle
              showPassword={showPassword}
              onToggle={() => setShowPassword((prev) => !prev)}
            />
          }
        />
      </div>

      <Button
        type="submit"
        fullWidth
        size="lg"
        disabled={loading}
        className="font-semibold shadow-sm hover:shadow transition-all mt-2"
      >
        {loading ? t("auth.signin.submitting") : t("auth.login")}
      </Button>
    </form>
  );
};

/** Returns the i18n key for each wallet auth step. */
function walletStepKey(step: WalletAuthStep): string {
  switch (step) {
    case "connecting":
      return "auth.wallet.connecting";
    case "signing":
      return "auth.wallet.signing";
    case "verifying":
      return "auth.wallet.verifying";
    case "session":
      return "auth.wallet.openingSession";
    default:
      return "auth.wallet.connect";
  }
}

/** Heading and optional error banner for the sign-in card. */
const SignInCardHeader: React.FC<{
  formError: string | null;
}> = ({ formError }) => {
  const { t } = useTranslation();
  return (
    <>
      <div className="mb-6">
        <h1
          className="font-serif text-slate-900 dark:text-white"
          style={{
            fontSize: "1.875rem",
            letterSpacing: "-0.02em",
            lineHeight: 1.15,
            marginBottom: "0.35rem",
          }}
        >
          {t("auth.signin.welcomeBack")}
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {t("auth.signin.subtitle")}
        </p>
      </div>

      {formError && (
        <div
          id="signin-form-error"
          className="flex items-center gap-2 p-3 mb-4 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm"
          role="alert"
        >
          {formError}
        </div>
      )}
    </>
  );
};

type AuthMode = "email" | "wallet";

/** Segmented control switching between email and wallet sign-in. */
const AuthModeToggle: React.FC<{
  mode: AuthMode;
  onChange: (_mode: AuthMode) => void;
}> = ({ mode, onChange }) => {
  const { t } = useTranslation();

  const handleEmailClick = useCallback(() => onChange("email"), [onChange]);
  const handleWalletClick = useCallback(() => onChange("wallet"), [onChange]);

  /** Tailwind classes for a tab button, active or inactive. */
  const tabClass = (active: boolean) =>
    `flex-1 min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-semibold transition-colors ${
      active
        ? "bg-white dark:bg-gray-800 text-slate-900 dark:text-white shadow-sm"
        : "text-gray-500 dark:text-gray-400 hover:text-slate-700 dark:hover:text-gray-200"
    }`;

  return (
    <div
      role="tablist"
      aria-label={t("auth.signin.modeToggleLabel")}
      className="flex gap-1 p-1 mb-5 rounded-xl bg-gray-100 dark:bg-gray-800/60"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === "email"}
        onClick={handleEmailClick}
        className={tabClass(mode === "email")}
      >
        <Mail className="h-3.5 w-3.5" />
        {t("common.email")}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "wallet"}
        onClick={handleWalletClick}
        className={tabClass(mode === "wallet")}
      >
        <Wallet className="h-3.5 w-3.5" />
        {t("wallet.eoa.walletConnection")}
      </button>
    </div>
  );
};

/** 1-Click Fast Auth buttons for Google and Passkey. */
const FastAuthButtons: React.FC<{
  isPasskeySupported: boolean;
  loading: boolean;
  onGoogleSignIn: () => void;
  onPasskeySignIn: () => void;
}> = ({ isPasskeySupported, loading, onGoogleSignIn, onPasskeySignIn }) => {
  const { t } = useTranslation();
  return (
    <div
      className={`grid gap-3 mb-5 ${
        isPasskeySupported ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
      }`}
    >
      <Button
        type="button"
        onClick={onGoogleSignIn}
        variant="secondary"
        fullWidth
        size="md"
        disabled={loading}
        icon={<GoogleIcon />}
        className="min-h-[44px] font-medium text-xs sm:text-sm border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
      >
        {t("auth.signin.withGoogle")}
      </Button>

      {isPasskeySupported && (
        <Button
          type="button"
          onClick={onPasskeySignIn}
          variant="secondary"
          fullWidth
          size="md"
          disabled={loading}
          icon={
            <Fingerprint className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          }
          className="min-h-[44px] font-medium text-xs sm:text-sm border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
        >
          {t("auth.signin.withPasskey")}
        </Button>
      )}
    </div>
  );
};

/** Backup sign-in by emailed link, for when a passkey or password fails. */
const SignInLinkButton: React.FC<{
  sent: boolean;
  loading: boolean;
  onClick: () => void;
}> = ({ sent, loading, onClick }) => {
  const { t } = useTranslation();
  return (
    <div className="-mt-2 mb-2 text-center">
      {sent ? (
        <p role="status" className="text-sm text-emerald-700">
          {t(
            "auth.signin.linkSent",
            "If that address has an account, a sign-in link is on its way.",
          )}
        </p>
      ) : (
        <button
          type="button"
          onClick={onClick}
          disabled={loading}
          className="min-h-[44px] text-sm text-emerald-700 dark:text-emerald-400 underline"
        >
          {t("auth.signin.emailLink", "Email me a sign-in link")}
        </button>
      )}
    </div>
  );
};

/** Visual separator between auth options. */
const AuthDivider: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 my-5">
      <div className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
      <span className="text-xs text-gray-400 font-medium uppercase tracking-wider">
        {t("auth.signin.or")}
      </span>
      <div className="flex-1 h-px bg-gray-200 dark:bg-gray-700" />
    </div>
  );
};

/** Web3 wallet sign-in button. */
const WalletSignInButton: React.FC<{
  loading: boolean;
  walletAuthStep: WalletAuthStep;
  onClick: () => void;
}> = ({ loading, walletAuthStep, onClick }) => {
  const { t } = useTranslation();
  return (
    <Button
      onClick={onClick}
      variant="secondary"
      fullWidth
      size="lg"
      icon={
        walletAuthStep !== null ? (
          <LoadingSpinner size="sm" color="secondary" />
        ) : (
          <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
        )
      }
      disabled={loading}
      className="font-semibold border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/50 dark:hover:bg-emerald-900/40 transition-colors"
    >
      {t(walletStepKey(walletAuthStep))}
    </Button>
  );
};

/** Says that Google and wallet sign-in, which can create an account, accept the Terms. */
const TermsNotice: React.FC = () => {
  const { t } = useTranslation();
  return (
    <p className="mt-4 text-center text-xs text-slate-600 dark:text-slate-300">
      {t(
        "auth.signin.termsNotice",
        "By continuing with Google or a wallet, you agree to the Terms of Service.",
      )}{" "}
      <Link to="/legal" className="underline">
        {t("auth.terms.read", "Read the Terms")}
      </Link>
    </p>
  );
};

/** Trust signal footer with SSL notice and terms/privacy links. */
const AuthTrustFooter: React.FC = () => {
  const { t } = useTranslation();
  return (
    <p className="text-center mt-5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
      <ShieldCheck
        aria-hidden="true"
        className="inline h-3.5 w-3.5 mr-1 align-text-bottom text-emerald-600 dark:text-emerald-400"
      />
      {t("auth.signin.sslEncrypted")} &middot;{" "}
      <Link
        to="/legal"
        className="inline-block py-1 underline text-slate-600 dark:text-slate-300 hover:text-gray-800 dark:hover:text-white"
      >
        {t("auth.signin.terms")}
      </Link>{" "}
      &middot;{" "}
      <Link
        to="/privacy"
        className="inline-block py-1 underline text-slate-600 dark:text-slate-300 hover:text-gray-800 dark:hover:text-white"
      >
        {t("auth.signin.privacy")}
      </Link>
    </p>
  );
};

/** Right panel content with sign-in form and wallet authentication. */
const AuthRightPanel: React.FC = () => {
  const { t, language } = useTranslation();
  const [view, setView] = useState<View>("signin");
  const [authMode, setAuthMode] = useState<AuthMode>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [linkSent, setLinkSent] = useState(false);

  const {
    isAuthenticated,
    role,
    loading,
    walletAuthStep,
    signInWithEmail,
    signInWithWallet,
    signInWithPasskey,
    signInWithGoogle,
    isPasskeySupported,
    sendSignInLink,
    isWalletConnected: _isWalletConnected,
  } = useUnifiedAuth();

  const { wallets } = useUnifiedWallets();
  const multiChain = useMultiChainContext();

  const location = useLocation();

  // Trigger entrance animation
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  let defaultPath: string;
  if (role === "charity") {
    defaultPath = "/charity-portal";
  } else if (role === "admin") {
    defaultPath = "/admin";
  } else {
    defaultPath = "/give-dashboard";
  }
  const from = location.state?.from?.pathname ?? defaultPath;

  const handleEmailSignIn = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      try {
        await signInWithEmail(email, password);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Sign in failed";
        setFormError(msg);
        Logger.error("Email sign-in failed", { error: msg });
      }
    },
    [email, password, signInWithEmail],
  );

  const handlePasskeySignIn = useCallback(async () => {
    setFormError(null);
    try {
      await signInWithPasskey();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sign in failed";
      if (
        !msg.includes("cancelled") &&
        !msg.includes("AbortError") &&
        !msg.includes("NotAllowedError")
      ) {
        setFormError(msg);
        Logger.error("Passkey sign-in failed", { error: msg });
      }
    }
  }, [signInWithPasskey]);

  const handleSendSignInLink = useCallback(async () => {
    setFormError(null);
    if (!email.includes("@")) {
      setFormError(
        t("auth.signin.linkNeedsEmail", "Enter your email address first."),
      );
      return;
    }
    try {
      await sendSignInLink(email);
      setLinkSent(true);
    } catch (err) {
      Logger.error("Sign-in link request failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      setFormError(
        t(
          "auth.signin.linkFailed",
          "The link could not be sent. Please try again in a few minutes.",
        ),
      );
    }
  }, [email, sendSignInLink, t]);

  const handleGoogleSignIn = useCallback(async () => {
    setFormError(null);
    try {
      rememberTermsAcceptance(language);
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google sign-in failed";
      setFormError(msg);
      Logger.error("Google sign-in failed", { error: msg });
    }
  }, [language, signInWithGoogle]);

  const handleWalletButtonClick = useCallback(() => {
    setFormError(null);
    setShowWalletModal(true);
  }, []);

  const handleWalletModalClose = useCallback(() => {
    setShowWalletModal(false);
  }, []);

  const handleWalletModalConnect = useCallback(
    async (wallet: UnifiedWalletProvider, chainType: ChainType) => {
      try {
        await multiChain.connect(wallet, chainType);
        setShowWalletModal(false);

        // Always pass wallet info so signInWithWallet uses the correct provider
        // (prevents Phantom from intercepting MetaMask requests via window.ethereum)
        const accounts = await wallet.getAccounts(chainType);
        const address = accounts[0]?.address;
        if (!address) {
          throw new Error("No account found after wallet connection");
        }
        rememberTermsAcceptance(language);
        await signInWithWallet("donor", { wallet, chainType, address });
      } catch (err) {
        if (isWalletConnectionCancelled(err)) {
          throw err;
        }
        const msg =
          err instanceof Error ? err.message : "Wallet sign-in failed";
        setFormError(msg);
        Logger.error("Wallet sign-in via modal failed", { error: msg });
        throw err;
      }
    },
    [language, multiChain, signInWithWallet],
  );

  const handleEmailChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setEmail(e.target.value);
      setLinkSent(false);
    },
    [],
  );

  const handlePasswordChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setPassword(e.target.value);
    },
    [],
  );

  const handleAuthModeChange = useCallback((newMode: AuthMode) => {
    setFormError(null);
    setAuthMode(newMode);
  }, []);

  const handleShowForgotPassword = useCallback(() => {
    setView("forgotPassword");
  }, []);

  const handleBackToSignIn = useCallback(() => {
    setView("signin");
  }, []);

  // Redirect if already authenticated
  if (isAuthenticated) {
    return <Navigate to={from} replace />;
  }

  if (view === "forgotPassword") {
    return (
      <div className="min-h-[calc(100dvh-60px)] flex items-center justify-center bg-slate-50/70 dark:bg-[#050A09] px-4 py-8 sm:px-6 lg:px-8">
        <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xl shadow-emerald-950/5 p-6 sm:p-8">
          <ForgotPassword onBack={handleBackToSignIn} />
        </div>
      </div>
    );
  }

  const animClass = visible ? "animate-fadeUp" : "opacity-0";

  return (
    <div className="min-h-[calc(100dvh-60px)] flex items-center justify-center bg-slate-50/70 dark:bg-[#050A09] px-4 py-8 sm:px-6 lg:px-8">
      <div
        className={`w-full max-w-md ${animClass}`}
        style={{ animationDelay: "0.1s" }}
      >
        {/* Elevated Form Card */}
        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/80 dark:border-gray-800 shadow-xl shadow-emerald-950/5 p-6 sm:p-8">
          <AuthViewTabs activeTab="signin" />

          <SignInCardHeader formError={formError} />

          <AuthModeToggle mode={authMode} onChange={handleAuthModeChange} />

          {authMode === "email" ? (
            <>
              {/* Email/Password form with integrated forgot password and show/hide toggle */}
              <SignInFormFields
                email={email}
                password={password}
                loading={loading}
                hasError={formError !== null}
                onEmailChange={handleEmailChange}
                onPasswordChange={handlePasswordChange}
                onForgotPassword={handleShowForgotPassword}
                onSubmit={handleEmailSignIn}
              />

              <AuthDivider />

              <FastAuthButtons
                isPasskeySupported={isPasskeySupported}
                loading={loading}
                onGoogleSignIn={handleGoogleSignIn}
                onPasskeySignIn={handlePasskeySignIn}
              />

              <SignInLinkButton
                sent={linkSent}
                loading={loading}
                onClick={handleSendSignInLink}
              />
            </>
          ) : (
            <WalletSignInButton
              loading={loading}
              walletAuthStep={walletAuthStep}
              onClick={handleWalletButtonClick}
            />
          )}

          <TermsNotice />

          <WalletModal
            isOpen={showWalletModal}
            onClose={handleWalletModalClose}
            wallets={wallets}
            onConnect={handleWalletModalConnect}
            initialChainType="evm"
            allowedChainTypes={SIGN_IN_CHAIN_TYPES}
          />
        </div>

        <AuthTrustFooter />
      </div>
    </div>
  );
};

/** Unified sign-in page with email and wallet authentication. */
const Auth: React.FC = () => {
  usePageTitle("Sign In");
  return <AuthRightPanel />;
};

export default Auth;
