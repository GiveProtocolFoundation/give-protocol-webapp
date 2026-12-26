import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "@/hooks/useTranslation";
import {
  claimCharityProfileForUser,
  readPendingClaim,
} from "@/services/charityProfileService";

interface PendingClaimGateProps {
  children: React.ReactNode;
}

/**
 * Submits the claim saved at sign-up the first time the charity signs in, then
 * shows the portal. If the claim fails, the portal still opens below a message
 * with the reason and a retry button.
 * @param props - Component props
 * @param props.children - The charity portal
 * @returns The portal, or a spinner while the claim is submitted
 */
const PendingClaimGate: React.FC<PendingClaimGateProps> = ({ children }) => {
  const { t } = useTranslation();
  const { user, refreshSession } = useAuth();
  const pendingClaim = useMemo(
    () => readPendingClaim(user?.user_metadata),
    [user?.user_metadata],
  );
  const [isDone, setIsDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasStarted = useRef(false);

  const submitClaim = useCallback(async () => {
    if (!pendingClaim) return;
    setError(null);
    const result = await claimCharityProfileForUser(pendingClaim);
    if (result.error !== null) {
      setError(result.error);
      return;
    }
    setIsDone(true);
    // The server removed the saved claim; pick up the new metadata.
    await refreshSession();
  }, [pendingClaim, refreshSession]);

  useEffect(() => {
    if (!pendingClaim || hasStarted.current) return;
    hasStarted.current = true;
    submitClaim();
  }, [pendingClaim, submitClaim]);

  if (pendingClaim && !isDone && error === null) {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center gap-4"
        role="status"
      >
        <LoadingSpinner size="lg" />
        <p className="text-sm text-content-secondary">
          {t("charity.claim.pendingSubmitting", "Submitting your claim...")}
        </p>
      </div>
    );
  }

  return (
    <>
      {pendingClaim && error !== null && (
        <div
          className="max-w-7xl mx-auto mt-8 px-4 sm:px-6 lg:px-8 flex flex-wrap items-center gap-3 text-sm text-status-danger"
          role="alert"
        >
          <p>
            {t(
              "charity.claim.pendingFailed",
              "Your claim was not submitted: {{reason}}",
              { reason: error },
            )}
          </p>
          <Button variant="secondary" size="sm" onClick={submitClaim}>
            {t("charity.claim.retry", "Try again")}
          </Button>
        </div>
      )}
      {children}
    </>
  );
};

export default PendingClaimGate;
