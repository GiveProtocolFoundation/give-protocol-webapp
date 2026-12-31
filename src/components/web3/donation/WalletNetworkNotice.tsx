import React, { useCallback, useState } from "react";
import { ArrowRightLeft, Loader2, Network } from "lucide-react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useChain } from "@/contexts/ChainContext";
import { useTranslation } from "@/hooks/useTranslation";
import {
  CHAIN_CONFIGS,
  getDonationDeployment,
  type ChainConfig,
  type ChainId,
} from "@/config/contracts";

/**
 * Name of a chain for display.
 * @param chainId - Chain id
 * @returns Chain name, or a generic label for chains we do not know
 */
function networkName(chainId: number): string {
  return CHAIN_CONFIGS[chainId as ChainId]?.name ?? `Chain ${chainId}`;
}

/**
 * The open network to offer a donor: the one they picked, or, when the
 * wallet's own network takes no donations, the first one that does.
 * @param openChains - Networks that take donations
 * @param pickedId - Network the donor picked when connecting
 * @param walletId - Network the wallet is on
 * @returns Network to switch to, or undefined when none is worth offering
 */
function findSwitchTarget(
  openChains: ChainConfig[],
  pickedId: number,
  walletId: number,
): ChainConfig | undefined {
  const picked = openChains.find((chain) => chain.id === pickedId);
  if (openChains.some((chain) => chain.id === walletId)) {
    return picked?.id === walletId ? undefined : picked;
  }
  return picked ?? openChains[0];
}

/**
 * Line above the crypto donation form that says which network the wallet is
 * on. The network a donor picks when connecting is only remembered by the
 * app, not sent to the wallet, so when the two differ this offers a switch to
 * the picked network.
 * @returns The notice, or null when the wallet's network is not known yet
 */
export function WalletNetworkNotice(): React.ReactElement | null {
  const { t } = useTranslation();
  const { chainId, switchChain } = useWeb3();
  const { selectedChainId, availableChains } = useChain();
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const openChains = availableChains.filter(
    (chain) => getDonationDeployment(chain.id) !== null,
  );
  const target =
    chainId === null || chainId === undefined
      ? undefined
      : findSwitchTarget(openChains, selectedChainId, chainId);
  const targetId = target?.id;

  const handleSwitch = useCallback(() => {
    if (targetId === undefined) return;
    setSwitchError(null);
    setIsSwitching(true);
    switchChain(targetId)
      .catch(() => {
        setSwitchError(
          t(
            "donation.networkFunds.switchFailed",
            "Your wallet did not switch networks. You can switch in your wallet app instead.",
          ),
        );
      })
      .finally(() => {
        setIsSwitching(false);
      });
  }, [switchChain, targetId, t]);

  if (chainId === null || chainId === undefined) return null;

  const currentName = networkName(chainId);
  const isAvailable = openChains.some((chain) => chain.id === chainId);

  let message: string;
  if (!isAvailable) {
    message = t(
      "donation.walletNetwork.unsupported",
      "Your wallet is on {{network}}, which Give Protocol does not support for donations.",
      { network: currentName },
    );
  } else if (target) {
    message = t(
      "donation.walletNetwork.differs",
      "Your wallet is on {{current}}, but you picked {{picked}} when you connected.",
      { current: currentName, picked: target.name },
    );
  } else {
    message = t(
      "donation.walletNetwork.current",
      "Your wallet is on {{network}}.",
      {
        network: currentName,
      },
    );
  }

  return (
    <div
      role="status"
      className="p-3 bg-gray-50 border border-gray-200 text-gray-800 rounded-xl text-sm space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-start gap-2 min-w-0">
          <Network
            className="w-5 h-5 flex-shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{message}</span>
        </p>
        {target && (
          <button
            type="button"
            onClick={handleSwitch}
            disabled={isSwitching}
            className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-60"
          >
            {isSwitching ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
            )}
            {t("donation.networkFunds.switchTo", "Switch to {{network}}", {
              network: target.name,
            })}
          </button>
        )}
      </div>
      {isSwitching && (
        <p className="text-xs text-gray-600">
          {t(
            "donation.walletNetwork.approveInWallet",
            "Approve the switch in your wallet app, then come back to this page.",
          )}
        </p>
      )}
      {switchError !== null && (
        <p className="text-xs text-red-700">{switchError}</p>
      )}
    </div>
  );
}
