import React, { useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Fingerprint, ChevronDown, ChevronUp, Wallet } from "lucide-react";
import { useUnifiedAuth } from "@/hooks/useUnifiedAuth";
import { useTranslation } from "@/hooks/useTranslation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { validateEmail, validatePassword } from "@/utils/validation";
import { AGE_AFFIRMATION_COPY } from "@/constants/ageAffirmation";
import { TermsAgreement } from "@/components/auth/TermsAgreement";
import { acceptCurrentTerms } from "@/constants/terms";
import { rememberTermsAcceptance } from "@/services/termsAcceptanceService";
import { PostAuthAgeConfirmModal } from "@/components/auth/PostAuthAgeConfirmModal";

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

/**
 * DonorRegistration component with passwordless-first auth options.
 * Displays passkey, Google, and wallet sign-up methods.
 * A collapsible section provides traditional email + password registration.
 * Email/password path is gated by an inline age-affirmation checkbox (GIV-454).
 * OAuth/passkey/wallet paths are gated by PostAuthAgeConfirmModal on click.
 * @returns JSX.Element representing the donor registration form.
 */
export const DonorRegistration: React.FC = () => {
  const navigate = useNavigate();
  const {
    loading,
    signUpWithEmail,
    signUpWithPasskey,
    signInWithGoogle,
    signInWithWallet,
    isPasskeySupported,
  } = useUnifiedAuth();
  const { t, language } = useTranslation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [ageAffirmed, setAgeAffirmed] = useState(false);
  // PostAuthAgeConfirmModal is shown when OAuth/passkey/wallet completes without a form-based affirmation
  const [showPostAuthModal, setShowPostAuthModal] = useState(false);
  const [pendingPostAuthAction, setPendingPostAuthAction] = useState<
    (() => Promise<void>) | null
  >(null);

  const clearPii = useCallback(() => {
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setIsPasswordOpen(false);
  }, []);

  const handleAgeAffirmedChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const checked = e.target.checked;
      setAgeAffirmed(checked);
      if (!checked) {
        // PII-clear guard: wipe entered data on decline (GIV-454)
        clearPii();
      }
    },
    [clearPii],
  );

  const handleEmailChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setEmail(e.target.value);
      setError("");
    },
    [],
  );

  const handlePasswordChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setPassword(e.target.value);
      setError("");
    },
    [],
  );

  const handleConfirmPasswordChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setConfirmPassword(e.target.value);
      setError("");
    },
    [],
  );

  const handlePasswordToggle = useCallback(() => {
    setIsPasswordOpen((prev) => !prev);
  }, []);

  /**
   * Wraps OAuth/passkey/wallet handlers to inject PostAuthAgeConfirmModal
   * for the age-affirmation bypass path (GIV-454).
   * Returns a synchronous void function so it is safe to pass directly to
   * onClick without triggering no-misused-promises lint rules.
   */
  const withPostAuthAgeGate = useCallback(
    (action: () => Promise<void>) => () => {
      setError("");
      // Store the action; the modal fires it after age confirmation
      setPendingPostAuthAction(() => action);
      setShowPostAuthModal(true);
    },
    [],
  );

  const handlePasskeySignUp = useCallback(async () => {
    setError("");
    if (!validateEmail(email)) {
      setError(t("auth.validation.emailRequired"));
      return;
    }
    try {
      await signUpWithPasskey(email, {
        terms: acceptCurrentTerms(language),
      });
      navigate(
        `/auth/registration-success?type=donor&email=${encodeURIComponent(email)}`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Passkey sign-up failed";
      setError(message);
    }
  }, [email, language, navigate, signUpWithPasskey, t]);

  const handleGoogleSignUp = useCallback(async () => {
    setError("");
    try {
      rememberTermsAcceptance(language);
      await signInWithGoogle();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Google sign-up failed";
      setError(message);
    }
  }, [language, signInWithGoogle]);

  const handleWalletSignUp = useCallback(async () => {
    setError("");
    try {
      rememberTermsAcceptance(language);
      await signInWithWallet();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Wallet sign-up failed";
      setError(message);
    }
  }, [language, signInWithWallet]);

  const handlePasswordSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError("");

      if (!ageAffirmed) {
        setError(
          t(
            "auth.validation.ageAffirmationRequired",
            "Please confirm you are 16 years of age or older to continue.",
          ),
        );
        return;
      }

      if (!validateEmail(email)) {
        setError(t("auth.validation.invalidEmail"));
        return;
      }

      if (!validatePassword(password)) {
        setError(t("auth.validation.passwordTooShort"));
        return;
      }

      if (password !== confirmPassword) {
        setError(t("auth.validation.passwordMismatch"));
        return;
      }

      try {
        await signUpWithEmail(email, password, {
          type: "donor",
          terms: acceptCurrentTerms(language),
        });
        navigate(
          `/auth/registration-success?type=donor&email=${encodeURIComponent(email)}`,
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to create account";
        setError(message);
      }
    },
    [
      ageAffirmed,
      email,
      language,
      navigate,
      password,
      confirmPassword,
      signUpWithEmail,
      t,
    ],
  );

  const handlePostAuthConfirm = useCallback(async () => {
    setShowPostAuthModal(false);
    if (pendingPostAuthAction) {
      await pendingPostAuthAction();
      setPendingPostAuthAction(null);
    }
  }, [pendingPostAuthAction]);

  const handlePostAuthDecline = useCallback(() => {
    setShowPostAuthModal(false);
    setPendingPostAuthAction(null);
    // PII-clear guard on decline from modal
    clearPii();
  }, [clearPii]);

  return (
    <div className="space-y-4" aria-label="Donor registration form">
      {error !== "" && (
        <div
          className="p-3 bg-red-50 text-red-600 rounded-md"
          role="alert"
          aria-live="assertive"
        >
          {error}
        </div>
      )}

      {/* Email field — shared across all auth paths */}
      <Input
        label={t("common.email")}
        type="email"
        inputMode="email"
        name="email"
        autoComplete="email"
        variant="fintech"
        value={email}
        onChange={handleEmailChange}
        required
        aria-required="true"
      />

      {/* Age-affirmation gate (GIV-454) — must be checked before any auth action */}
      <label className="flex items-start gap-3 cursor-pointer select-none">
        <input
          id="age-affirmation"
          type="checkbox"
          checked={ageAffirmed}
          onChange={handleAgeAffirmedChange}
          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
          aria-required="true"
        />
        <span className="text-sm text-gray-700 dark:text-gray-300">
          {AGE_AFFIRMATION_COPY.positive}{" "}
          <a
            href="/privacy"
            className="underline hover:text-gray-900 dark:hover:text-gray-100"
            target="_blank"
            rel="noopener noreferrer"
          >
            Privacy Policy
          </a>
          . <TermsAgreement />
        </span>
      </label>

      {/* Primary CTA: Passkey — age-gated via PostAuthAgeConfirmModal (GIV-454) */}
      {isPasskeySupported && (
        <Button
          type="button"
          onClick={withPostAuthAgeGate(handlePasskeySignUp)}
          className="w-full min-h-[44px] bg-gradient-to-b from-emerald-500 to-emerald-600 border border-emerald-700 shadow-none hover:from-emerald-600 hover:to-emerald-700 hover:shadow-none"
          disabled={loading}
          aria-busy={loading}
          icon={<Fingerprint className="h-4 w-4" />}
        >
          {loading
            ? t("auth.donorReg.pleaseWait")
            : t("auth.donorReg.signUpPasskey")}
        </Button>
      )}

      {/* Social buttons — age-gated via PostAuthAgeConfirmModal (GIV-454) */}
      <Button
        type="button"
        onClick={withPostAuthAgeGate(handleGoogleSignUp)}
        variant="secondary"
        className="w-full min-h-[44px]"
        disabled={loading}
        icon={<GoogleIcon />}
      >
        {t("auth.donorReg.withGoogle")}
      </Button>

      <Button
        type="button"
        onClick={withPostAuthAgeGate(handleWalletSignUp)}
        variant="secondary"
        className="w-full min-h-[44px]"
        disabled={loading}
        icon={<Wallet className="h-4 w-4" />}
      >
        {t("auth.donorReg.connectWallet")}
      </Button>

      {/* Art. 13 GDPR privacy notice */}
      <p className="text-xs text-center text-gray-500 dark:text-gray-400">
        {t(
          "auth.donorReg.privacyNotice",
          "By creating an account, you agree to our",
        )}{" "}
        <a
          href="/legal"
          className="underline hover:text-gray-700 dark:hover:text-gray-300"
        >
          {t("auth.donorReg.termsLink", "Terms of Service")}
        </a>{" "}
        {t("auth.donorReg.privacyAnd", "and acknowledge our")}{" "}
        <a
          href="/privacy"
          className="underline hover:text-gray-700 dark:hover:text-gray-300"
        >
          {t("auth.donorReg.privacyLink", "Privacy Policy")}
        </a>
        .
      </p>

      {/* Collapsible password section */}
      <div className="pt-2">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex-1 h-px bg-gray-300 dark:bg-gray-600" />
          <span className="text-xs text-gray-400 dark:text-gray-500 uppercase tracking-wider font-medium">
            {t("common.or", "or")}
          </span>
          <div className="flex-1 h-px bg-gray-300 dark:bg-gray-600" />
        </div>
        <button
          type="button"
          onClick={handlePasswordToggle}
          className="w-full flex items-center justify-between text-sm text-gray-700 dark:text-gray-300 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors py-2.5 px-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-emerald-300 dark:hover:border-emerald-700 bg-white dark:bg-gray-800"
          aria-expanded={isPasswordOpen}
        >
          <span className="font-medium">
            {t("auth.donorReg.orSetPassword")}
          </span>
          {isPasswordOpen ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
        {isPasswordOpen && (
          <form
            onSubmit={handlePasswordSubmit}
            className="space-y-4 mt-3"
            aria-label="Password registration form"
          >
            <Input
              label={t("common.password")}
              type="password"
              name="password"
              autoComplete="new-password"
              variant="fintech"
              value={password}
              onChange={handlePasswordChange}
              required
              aria-required="true"
            />

            <Input
              label={t("common.confirmPassword")}
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              variant="fintech"
              value={confirmPassword}
              onChange={handleConfirmPasswordChange}
              required
              aria-required="true"
            />

            <Button
              type="submit"
              className="w-full bg-gradient-to-b from-emerald-500 to-emerald-600 border border-emerald-700 shadow-none hover:from-emerald-600 hover:to-emerald-700 hover:shadow-none"
              disabled={loading}
              aria-busy={loading}
            >
              {loading
                ? t("auth.donorReg.creating")
                : t("auth.donorReg.createAccount")}
            </Button>
          </form>
        )}
      </div>

      {/* PostAuthAgeConfirmModal — shown for OAuth/passkey/wallet bypass path (GIV-454) */}
      {showPostAuthModal && (
        <PostAuthAgeConfirmModal
          onConfirm={handlePostAuthConfirm}
          onDecline={handlePostAuthDecline}
        />
      )}
    </div>
  );
};
