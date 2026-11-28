import React, { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import {
  getCharityProfileByEin,
  claimCharityProfileForUser,
} from "@/services/charityProfileService";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "@/hooks/useTranslation";
import type { CharityProfile } from "@/types/charityProfile";

const STEPS = [
  "Verify Identity",
  "Confirm Organization",
  "Wallet Setup",
  "Complete",
];

const ROLE_OPTIONS = [
  "Executive Director",
  "Staff",
  "Board Member",
  "Volunteer",
  "Other",
];

/** Step indicator showing progress through the claim flow. */
const StepIndicator: React.FC = () => (
  <div className="flex items-center gap-2">
    {STEPS.map((step, i) => (
      <React.Fragment key={step}>
        <div
          className={`flex items-center gap-1.5 text-xs font-medium ${
            i === 0 ? "text-emerald-700" : "text-gray-400"
          }`}
        >
          <span
            className={`flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold ${
              i === 0
                ? "bg-emerald-600 text-white"
                : "bg-gray-100 text-gray-400"
            }`}
          >
            {i + 1}
          </span>
          <span className="hidden sm:inline">{step}</span>
        </div>
        {i < STEPS.length - 1 && <div className="flex-1 h-px bg-gray-200" />}
      </React.Fragment>
    ))}
  </div>
);

const FIELD_CLASSES =
  "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500";

/** Step 1 form for verifying identity during charity claim flow. */
const VerifyIdentityStep: React.FC<{
  role: string;
  onRoleChange: (_e: React.ChangeEvent<HTMLSelectElement>) => void;
  signerName: string;
  onSignerNameChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  email: string;
  onEmailChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  secondContactName: string;
  onSecondContactNameChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  secondContactEmail: string;
  onSecondContactEmailChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: () => void;
  submitting: boolean;
  submitted: boolean;
  error: string | null;
}> = ({
  role,
  onRoleChange,
  signerName,
  onSignerNameChange,
  email,
  onEmailChange,
  secondContactName,
  onSecondContactNameChange,
  secondContactEmail,
  onSecondContactEmailChange,
  onSubmit,
  submitting,
  submitted,
  error,
}) => {
  const { t } = useTranslation();
  const isValid =
    role.length > 0 &&
    signerName.trim().length > 0 &&
    email.length > 0 &&
    secondContactName.trim().length > 0 &&
    secondContactEmail.length > 0 &&
    secondContactEmail.trim().toLowerCase() !== email.trim().toLowerCase();

  return (
    <Card hover={false} className="p-6 space-y-4">
      <h2 className="text-lg font-semibold text-gray-900">
        Step 1: Verify Your Identity
      </h2>

      <div>
        <label
          htmlFor="claim-role"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          Your role at this organization
        </label>
        <select
          id="claim-role"
          value={role}
          onChange={onRoleChange}
          className={FIELD_CLASSES}
        >
          <option value="">Select a role...</option>
          {ROLE_OPTIONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor="claim-signer-name"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          {t("charity.claim.yourFullName", "Your full name")}
        </label>
        <input
          id="claim-signer-name"
          type="text"
          value={signerName}
          onChange={onSignerNameChange}
          placeholder={t("charity.claim.yourFullName", "Your full name")}
          className={FIELD_CLASSES}
        />
      </div>

      <div>
        <label
          htmlFor="claim-email"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          Work email address
        </label>
        <input
          id="claim-email"
          type="email"
          value={email}
          onChange={onEmailChange}
          placeholder="you@organization.org"
          className={FIELD_CLASSES}
        />
        <p className="mt-1 text-xs text-gray-400">
          Your email domain will be cross-referenced with the
          organization&apos;s public records.
        </p>
      </div>

      <div>
        <label
          htmlFor="claim-second-contact-name"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          {t("charity.claim.secondContactName", "Second contact name")}
        </label>
        <input
          id="claim-second-contact-name"
          type="text"
          value={secondContactName}
          onChange={onSecondContactNameChange}
          placeholder={t(
            "charity.claim.secondContactNamePlaceholder",
            "A different person at your organization",
          )}
          className={FIELD_CLASSES}
        />
      </div>

      <div>
        <label
          htmlFor="claim-second-contact-email"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          {t("charity.claim.secondContactEmail", "Second contact email")}
        </label>
        <input
          id="claim-second-contact-email"
          type="email"
          value={secondContactEmail}
          onChange={onSecondContactEmailChange}
          placeholder={t(
            "charity.claim.secondContactEmailPlaceholder",
            "second@organization.org",
          )}
          className={FIELD_CLASSES}
        />
      </div>

      {error !== null && <p className="text-xs text-red-600">{error}</p>}

      {submitted ? (
        <p className="text-sm text-emerald-700 text-center font-medium">
          {t(
            "charity.claim.submitted",
            "Claim submitted! Your organization is now linked to this account.",
          )}
        </p>
      ) : (
        <Button fullWidth disabled={!isValid || submitting} onClick={onSubmit}>
          {submitting ? "Submitting…" : "Continue"}
        </Button>
      )}
    </Card>
  );
};

/**
 * Page for the charity claim flow at /claim/:ein.
 * Displays the org info, step indicator, and identity verification form.
 * Claims the registry charity immediately for the signed-in user, linking
 * `charity_profiles.claimed_by` so the organization can be managed right away.
 * @returns The rendered claim page
 */
function ClaimCharity() {
  const { t } = useTranslation();
  const { ein } = useParams<{ ein: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<CharityProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState("");
  const [signerName, setSignerName] = useState("");
  const [email, setEmail] = useState("");
  const [secondContactName, setSecondContactName] = useState("");
  const [secondContactEmail, setSecondContactEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fetchProfile = useCallback(async () => {
    if (!ein) {
      setLoading(false);
      return;
    }
    const result = await getCharityProfileByEin(ein);
    if (result) {
      setProfile(result);
    }
    setLoading(false);
  }, [ein]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  useEffect(() => {
    document.title = "Claim Organization | Give Protocol";
    return () => {
      document.title = "Give Protocol";
    };
  }, []);

  // Prefill the signer name from the OAuth identity, but never overwrite
  // a value the user has already typed.
  useEffect(() => {
    const fullName =
      (user?.user_metadata?.full_name as string | undefined) || "";
    setSignerName((prev) => prev || fullName);
  }, [user]);

  const handleRoleChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setRole(e.target.value);
    },
    [],
  );

  const handleSignerNameChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSignerName(e.target.value);
    },
    [],
  );

  const handleEmailChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setEmail(e.target.value);
    },
    [],
  );

  const handleSecondContactNameChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSecondContactName(e.target.value);
    },
    [],
  );

  const handleSecondContactEmailChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSecondContactEmail(e.target.value);
    },
    [],
  );

  const handleSubmit = useCallback(async () => {
    if (!ein) return;
    if (!user?.id) {
      setSubmitError("You must be signed in to claim an organization.");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    const { profile: claimed, error } = await claimCharityProfileForUser({
      ein,
      signerName: signerName.trim(),
      signerEmail: email.trim(),
      secondContactName: secondContactName.trim(),
      secondContactEmail: secondContactEmail.trim(),
    });
    setSubmitting(false);
    if (claimed) {
      setSubmitted(true);
      navigate("/charity-portal", { replace: true });
    } else {
      setSubmitError(
        error || "Could not claim this organization. Please try again.",
      );
    }
  }, [
    ein,
    signerName,
    email,
    secondContactName,
    secondContactEmail,
    user,
    navigate,
  ]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-12 space-y-6">
      {/* Header */}
      <h1 className="font-serif text-2xl font-bold text-gray-900">
        Claim Organization
      </h1>
      {profile && (
        <p className="-mt-4 text-sm text-gray-500">
          {profile.name} · {t("charity.claim.einLabel", "Tax ID")} {ein}
        </p>
      )}

      {/* Step indicator */}
      <StepIndicator />

      {/* Step 1 form */}
      <VerifyIdentityStep
        role={role}
        onRoleChange={handleRoleChange}
        signerName={signerName}
        onSignerNameChange={handleSignerNameChange}
        email={email}
        onEmailChange={handleEmailChange}
        secondContactName={secondContactName}
        onSecondContactNameChange={handleSecondContactNameChange}
        secondContactEmail={secondContactEmail}
        onSecondContactEmailChange={handleSecondContactEmailChange}
        onSubmit={handleSubmit}
        submitting={submitting}
        submitted={submitted}
        error={submitError}
      />
    </div>
  );
}

export default ClaimCharity;
