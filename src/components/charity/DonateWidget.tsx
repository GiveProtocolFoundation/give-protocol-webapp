import React, { useState, useCallback, useEffect } from "react";
import { Heart, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DonationModal } from "@/components/web3/donation/DonationModal";
import { WalletTypeBadge } from "@/components/charity/WalletTypeBadge";
import { useCharityWallets } from "@/hooks/useCharityWallets";
import { useTranslation } from "@/hooks/useTranslation";
import { useRegisterDonationActive } from "@/lib/consent/DonationActiveContext";
import { CHAIN_IDS } from "@/config/contracts";
import { PLATFORM_FEE_PERCENT } from "@/config/platformFee";
import type { CharityWallet } from "@/types/charityWallet";

interface DonateWidgetProps {
  ein: string;
  charityName: string;
  walletAddress: string | null | undefined;
  charityId: string;
  mode: "sidebar" | "modal";
  isVerified?: boolean;
  /** Lifecycle of the charity's designated wallet. Donations are disabled unless 'active' (or 'pending_change_cooldown' — the current wallet is still live during the cooldown window). */
  walletDesignationStatus?:
    | "unset"
    | "pending_signature_verification"
    | "pending_email_confirmation"
    | "active"
    | "pending_change_cooldown"
    | null;
  /** ISO 3166-1 alpha-2 country code from the charity_organizations registry record. Non-US charities are not yet eligible for donations (GIV-1052). */
  country?: string | null;
  onClose?: () => void;
}

/**
 * Donation widget — a single "Donate" button that opens the full donation
 * modal (which handles crypto/fiat selection, amount, and wallet connection).
 * @param props - Component props
 * @returns The rendered donate widget
 */
export const DonateWidget: React.FC<DonateWidgetProps> = ({
  ein: _ein,
  charityName,
  walletAddress,
  charityId,
  mode,
  isVerified: _isVerified = false,
  walletDesignationStatus,
  country,
  onClose,
}) => {
  const { t } = useTranslation();
  useRegisterDonationActive();
  const [showDonationModal, setShowDonationModal] = useState(false);
  const [primaryWallet, setPrimaryWallet] = useState<CharityWallet | null>(
    null,
  );
  const { fetchPrimaryWallet } = useCharityWallets();

  useEffect(() => {
    if (charityId) {
      fetchPrimaryWallet(charityId, CHAIN_IDS.BASE).then(setPrimaryWallet);
    }
  }, [charityId, fetchPrimaryWallet]);

  const handleDonate = useCallback(() => {
    setShowDonationModal(true);
  }, []);

  const handleCloseDonationModal = useCallback(() => {
    setShowDonationModal(false);
    onClose?.();
  }, [onClose]);

  const resolvedAddress = walletAddress ?? "";
  // Jurisdiction gating (GIV-1052): only US charities can receive donations
  // for now. Non-US charities are blocked regardless of wallet status.
  const isUsCharity =
    country === "US" || country === null || country === undefined;

  // Donation gating decision:
  //   - 'active'                                          → allow
  //   - undefined/null + walletAddress present            → allow (legacy: caller didn't pass status)
  //   - 'unset' + walletAddress present                   → allow + grandfather banner (pre-PR1 charity)
  //   - 'pending_*'                                       → block (designation in progress)
  //   - any other (no wallet)                             → block
  const hasLegacyWallet = Boolean(walletAddress);
  const isPending =
    walletDesignationStatus === "pending_signature_verification" ||
    walletDesignationStatus === "pending_email_confirmation";
  // Show legacy banner only when status is explicitly "unset" (not null/undefined)
  const showLegacyBanner =
    hasLegacyWallet && walletDesignationStatus === "unset";
  const allowDonate =
    isUsCharity &&
    (walletDesignationStatus === "active" ||
      // During a wallet change cooldown the OLD wallet stays active for donations.
      walletDesignationStatus === "pending_change_cooldown" ||
      (walletDesignationStatus == null && hasLegacyWallet) ||
      showLegacyBanner);

  const body = (
    <div className="space-y-4">
      {!isUsCharity && (
        <div className="flex items-start gap-2 p-2.5 bg-gray-50 border border-gray-200 rounded-lg">
          <AlertTriangle className="h-4 w-4 text-gray-500 shrink-0 mt-0.5" />
          <p className="text-xs text-gray-700">
            {t(
              "charity.profile.donate.jurisdictionUnavailable",
              "Donations to charities outside the United States are not yet available on Give Protocol.",
            )}
          </p>
        </div>
      )}
      {isUsCharity && showLegacyBanner && (
        <div className="flex items-start gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg">
          <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-700">
            {t(
              "charity.profile.donate.walletLegacy",
              "This charity is using a legacy wallet address.",
            )}
          </p>
        </div>
      )}
      {isUsCharity && isPending && (
        <div className="flex items-start gap-2 p-2.5 bg-blue-50 border border-blue-200 rounded-lg">
          <AlertTriangle className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
          <p className="text-xs text-blue-700">
            {t(
              "charity.profile.donate.walletPending",
              "This charity is finishing wallet setup — donations are temporarily unavailable.",
            )}
          </p>
        </div>
      )}
      {isUsCharity && !allowDonate && !isPending && (
        <div className="flex items-start gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg">
          <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-700">
            {t(
              "charity.profile.donate.walletUnset",
              "This charity hasn't set up an official receiving wallet yet.",
            )}
          </p>
        </div>
      )}

      <Button
        fullWidth
        onClick={handleDonate}
        disabled={!allowDonate}
        icon={<Heart className="h-4 w-4" />}
      >
        {t("browse.donate", "Donate")}
      </Button>

      <p className="text-xs text-gray-400 text-center">
        {t(
          "charity.profile.donate.feeNote",
          "{{percentage}}% platform fee on direct donations. Network gas fees apply.",
          { percentage: PLATFORM_FEE_PERCENT },
        )}
      </p>
    </div>
  );

  return (
    <>
      {mode === "sidebar" ? (
        <Card hover={false} className="p-5">
          <h3 className="text-sm font-semibold text-gray-900 mb-2">
            {t("charity.profile.donate.support", "Support {{charityName}}", {
              charityName,
            })}
          </h3>
          {primaryWallet && primaryWallet.wallet_type !== "eoa" && (
            <div className="mb-3">
              <WalletTypeBadge
                walletType={primaryWallet.wallet_type}
                signerThreshold={primaryWallet.signer_threshold}
                signerCount={primaryWallet.signer_count}
                custodianName={primaryWallet.custodian_name}
              />
            </div>
          )}
          {body}
        </Card>
      ) : (
        body
      )}

      {showDonationModal && (
        <DonationModal
          charityName={charityName}
          charityAddress={resolvedAddress}
          charityId={charityId}
          frequency="once"
          onClose={handleCloseDonationModal}
          primaryWallet={primaryWallet}
        />
      )}
    </>
  );
};
