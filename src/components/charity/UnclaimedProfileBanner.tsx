import React, { useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { X, Building2 } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface UnclaimedProfileBannerProps {
  ein: string;
}

/** Where a charity asks for its page to be taken down */
const REMOVAL_ADDRESS = "support@giveprotocol.io";

/** Action buttons for the unclaimed profile banner. */
const BannerActions: React.FC<{
  ein: string;
  onClaim: () => void;
}> = ({ ein, onClaim }) => (
  <div className="flex flex-col sm:flex-row gap-2 mt-3">
    <Button size="sm" className="min-h-[44px] sm:min-h-0" onClick={onClaim}>
      Claim this profile
    </Button>
    <a
      href={`mailto:${REMOVAL_ADDRESS}?subject=${encodeURIComponent(`Remove profile ${ein}`)}`}
      className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-3 text-sm font-medium text-content-secondary hover:text-content-primary sm:min-h-0"
    >
      Request removal
    </a>
  </div>
);

/** Inner content of the unclaimed profile banner with claim and removal actions. */
const BannerContent: React.FC<{
  ein: string;
  onDismiss: () => void;
  onClaim: () => void;
}> = ({ ein, onDismiss, onClaim }) => (
  <div className="relative rounded-lg bg-accent-subtle/40 dark:bg-accent-subtle/20 border border-line-accent/40 p-4 md:p-5">
    <button
      type="button"
      onClick={onDismiss}
      className="absolute top-1.5 right-1.5 h-11 w-11 inline-flex items-center justify-center rounded-lg text-content-muted hover:text-content-primary hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
      aria-label="Dismiss"
    >
      <X className="h-4 w-4" />
    </button>
    <div className="flex items-start gap-3 pr-9">
      <Building2
        aria-hidden="true"
        className="h-5 w-5 text-accent-base shrink-0 mt-0.5"
      />
      <div>
        <p className="font-semibold text-content-primary text-sm">
          Are you affiliated with this organization?
        </p>
        <p className="mt-1 text-sm text-content-secondary">
          Claim this profile to manage it, add your mission and photos, and
          start receiving donations — or ask us to take it down.
        </p>
        <BannerActions ein={ein} onClaim={onClaim} />
      </div>
    </div>
  </div>
);

/**
 * Dismissible banner shown at the top of unclaimed charity profiles.
 * Offers "Claim this profile" and "Request removal" actions.
 * @param props - Component props
 * @param props.ein - The charity's EIN
 * @returns The rendered banner or null if dismissed
 */
export const UnclaimedProfileBanner: React.FC<UnclaimedProfileBannerProps> = ({
  ein,
}) => {
  const [dismissed, setDismissed] = useState(false);
  const navigate = useNavigate();

  const handleDismiss = useCallback(() => {
    setDismissed(true);
  }, []);

  const handleClaim = useCallback(() => {
    navigate(`/claim/${ein}`);
  }, [navigate, ein]);

  if (dismissed) return null;

  return (
    <BannerContent ein={ein} onDismiss={handleDismiss} onClaim={handleClaim} />
  );
};
