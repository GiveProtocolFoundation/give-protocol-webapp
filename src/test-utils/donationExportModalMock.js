// Mock for @/components/contribution/DonationExportModal
// Renders both data-testid values used across different test suites.
// When isOpen is explicitly false the modal is hidden.
export const DonationExportModal = ({
  isOpen,
  onClose,
  donations,
  initialStartDate,
  initialEndDate,
}) => {
  if (isOpen === false) return null;
  return (
    <div
      data-testid="export-modal"
      data-count={Array.isArray(donations) ? donations.length : undefined}
      data-start={initialStartDate ?? ""}
      data-end={initialEndDate ?? ""}
    >
      <div data-testid="donation-export-modal">
        Export Modal
        <button onClick={onClose}>Close Export</button>
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
};
