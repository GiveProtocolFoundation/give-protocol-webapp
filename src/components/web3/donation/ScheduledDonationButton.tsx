import React, { useState, useCallback } from "react";
import { Calendar } from "lucide-react";
import { DonationModal } from "./DonationModal";
import { Button } from "@/components/ui/Button";

interface ScheduledDonationButtonProps {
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

/** Button that opens a monthly/scheduled donation modal for a given charity. */
export const ScheduledDonationButton: React.FC<
  ScheduledDonationButtonProps
> = ({
  charityName,
  charityAddress,
  charityId,
  fundId,
  buttonText = "Give Monthly",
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
          icon={<Calendar className="w-4 h-4" />}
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
          frequency="monthly"
          onClose={handleCloseModal}
          onSuccess={onSuccess}
        />
      )}
    </>
  );
};
