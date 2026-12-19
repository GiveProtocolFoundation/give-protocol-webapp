import React, { useCallback, useState } from "react";
import { ethers } from "ethers";
import { useWeb3 } from "@/contexts/Web3Context";
import { Logger } from "@/utils/logger";

// Test-only labels for the Android spike. Kept outside JSX because this
// control is never shown on the website and is not translated.
const BUTTON_LABEL = "Send test transaction";
const BUSY_LABEL = "Waiting for wallet...";
const SEND_AMOUNT_ETH = "0.00001";

/** Where the test send is in its life. */
type SendState =
  | { kind: "idle" }
  | { kind: "waiting" }
  | { kind: "sent"; hash: string }
  | { kind: "confirmed"; hash: string }
  | { kind: "failed"; message: string };

/**
 * Describes the send state as one line of text.
 * @param state - Current state of the test send
 * @returns Text for the status line, or an empty string when idle
 */
function describeState(state: SendState): string {
  switch (state.kind) {
    case "sent": {
      return `Sent ${state.hash.slice(0, 12)}..., waiting for confirmation`;
    }
    case "confirmed": {
      return `Confirmed ${state.hash.slice(0, 12)}...`;
    }
    case "failed": {
      return `Failed: ${state.message}`;
    }
    default: {
      return "";
    }
  }
}

/**
 * Android spike only. Sends a tiny amount of the connected network's coin from
 * the wallet to itself, to prove the app to wallet to app round trip. It never
 * touches a contract or the database.
 * @returns A button with a status line
 */
export const AndroidTestSend: React.FC = () => {
  const { signer, address } = useWeb3();
  const [state, setState] = useState<SendState>({ kind: "idle" });

  const handleSend = useCallback(async (): Promise<void> => {
    if (!signer || !address) {
      setState({ kind: "failed", message: "wallet not connected" });
      return;
    }
    setState({ kind: "waiting" });
    try {
      const response = await signer.sendTransaction({
        to: address,
        value: ethers.parseEther(SEND_AMOUNT_ETH),
      });
      setState({ kind: "sent", hash: response.hash });
      await response.wait();
      setState({ kind: "confirmed", hash: response.hash });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      Logger.warn("Android test send failed", { error: message });
      setState({ kind: "failed", message: message.slice(0, 120) });
    }
  }, [signer, address]);

  const statusText = describeState(state);
  const isBusy = state.kind === "waiting" || state.kind === "sent";
  const label = state.kind === "waiting" ? BUSY_LABEL : BUTTON_LABEL;

  return (
    <div className="px-4 py-2">
      <button
        type="button"
        onClick={handleSend}
        disabled={isBusy}
        className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {label}
      </button>
      {statusText.length > 0 && (
        <p className="mt-2 break-all text-xs text-gray-600">{statusText}</p>
      )}
    </div>
  );
};
