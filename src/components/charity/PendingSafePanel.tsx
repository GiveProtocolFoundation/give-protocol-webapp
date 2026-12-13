import React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";

/**
 * Step 2b of wallet designation: a Safe's signature is not yet at threshold.
 * @param props - Safe address, network name, and the recheck/close handlers
 * @returns The waiting panel
 */
export function PendingSafePanel({
  candidateAddress,
  chainName: networkName,
  proofMethod = "signature",
  onRecheck,
  onClose,
}: {
  candidateAddress: string;
  chainName: string | null;
  /** Whether the Safe confirms with a signed message or a transaction. */
  proofMethod?: "signature" | "transaction";
  onRecheck: () => void;
  onClose: () => void;
}): React.ReactElement {
  const { t } = useTranslation();
  if (proofMethod === "transaction") {
    return (
      <PendingPanelLayout
        body={
          networkName
            ? t(
                "wallet.designation.safeTxPendingBody",
                "Your Safe at {{address}} on {{network}} now has a Give Protocol confirmation transaction (0 value) waiting. Enough owners must approve it in the Safe app under Transactions, then one owner executes it.",
                { address: candidateAddress, network: networkName },
              )
            : t(
                "wallet.designation.safeTxPendingBodyNoNetwork",
                "Your Safe at {{address}} now has a Give Protocol confirmation transaction (0 value) waiting. Enough owners must approve it in the Safe app under Transactions, then one owner executes it.",
                { address: candidateAddress },
              )
        }
        closeHint={t(
          "wallet.designation.safeTxPendingClose",
          "You can close this window. Once the transaction is executed, come back and press Re-check now, and we will email the confirmation link. The request stays open for 7 days.",
        )}
        onRecheck={onRecheck}
        onClose={onClose}
      />
    );
  }
  return (
    <PendingPanelLayout
      body={
        networkName
          ? t(
              "wallet.designation.safePendingBody",
              "The Safe at {{address}} on {{network}} still needs approvals from its other owners. Each owner opens Safe{Wallet}, goes to Transactions, then Messages, and signs the Give Protocol message.",
              { address: candidateAddress, network: networkName },
            )
          : t(
              "wallet.designation.safePendingBodyNoNetwork",
              "The Safe at {{address}} still needs approvals from its other owners. Each owner opens Safe{Wallet}, goes to Transactions, then Messages, and signs the Give Protocol message.",
              { address: candidateAddress },
            )
      }
      closeHint={t(
        "wallet.designation.safePendingClose",
        "You can close this window. Once enough owners have signed, come back and press Re-check now, and we will email the confirmation link. The request stays open for 7 days.",
      )}
      onRecheck={onRecheck}
      onClose={onClose}
    />
  );
}

/**
 * Shared layout of the waiting panel.
 * @param props - Body text, close hint, and the recheck/close handlers
 * @returns The panel
 */
function PendingPanelLayout({
  body,
  closeHint,
  onRecheck,
  onClose,
}: {
  body: string;
  closeHint: string;
  onRecheck: () => void;
  onClose: () => void;
}): React.ReactElement {
  return (
    <div className="space-y-4 py-2">
      <div className="mx-auto h-12 w-12 rounded-full bg-accent-subtle flex items-center justify-center">
        <Loader2
          className="h-6 w-6 text-accent-base animate-spin"
          aria-hidden="true"
        />
      </div>
      <div className="text-center">
        <h3 className="text-lg font-semibold text-content-primary">
          Waiting for your Safe signers
        </h3>
        <p className="mt-2 text-sm text-content-secondary">{body}</p>
        <p className="mt-2 text-xs text-content-muted">{closeHint}</p>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="ghost" onClick={onClose}>
          I&apos;ll come back later
        </Button>
        <Button onClick={onRecheck}>Re-check now</Button>
      </div>
    </div>
  );
}
