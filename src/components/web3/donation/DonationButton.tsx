import React, { useState, useCallback } from "react";
import { Heart } from "lucide-react";
import { DonationModal } from "./DonationModal";
import { Button } from "@/components/ui/Button";

interface DonationButtonProps {
  charityName: string;
  charityAddress: string;
  /** Charity page id; card gifts need this or a fund id */
  charityId?: string;
  /** Portfolio fund id; the gift then goes to Give Protocol Foundation */
  fundId?: string;
  buttonText?: string;
  /** Custom render function for the trigger element. Receives an onClick handler. */
  renderTrigger?: (_props: { onClick: () => void }) => React.ReactNode;
  onSuccess?: () => void;
}

/**
 * Button that opens the one-time donation modal.
 * Supports a custom render trigger or falls back to a default Button.
 * @param props - Donation button configuration
 * @returns Rendered donation trigger with modal
 */
export const DonationButton: React.FC<DonationButtonProps> = ({
  charityName,
  charityAddress,
  charityId,
  fundId,
  buttonText = "Give Once",
  renderTrigger,
  onSuccess,
}) => {
  const [showModal, setShowModal] = useState(false);

  const handleOpenModal = useCallback(() => {
    setShowModal(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    setShowModal(false);
  }, []);

  return (
    <>
      {renderTrigger ? (
        renderTrigger({ onClick: handleOpenModal })
      ) : (
        <Button
          icon={<Heart className="w-4 h-4" />}
          onClick={handleOpenModal}
          className="w-full flex items-center justify-center"
        >
          {buttonText}
        </Button>
      )}

      {showModal && (
        <DonationModal
          charityName={charityName}
          charityAddress={charityAddress}
          charityId={charityId}
          fundId={fundId}
          frequency="once"
          onClose={handleCloseModal}
          onSuccess={onSuccess}
        />
      )}
    </>
  );
};
