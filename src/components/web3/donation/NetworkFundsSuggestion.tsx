import React, { useCallback, useState } from "react";
import { ArrowRightLeft, Info, Loader2 } from "lucide-react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useChain } from "@/contexts/ChainContext";
import { useTranslation } from "@/hooks/useTranslation";
import { useNetworkFundsSuggestion } from "@/hooks/web3/useNetworkFundsSuggestion";
import { CHAIN_CONFIGS, type ChainId } from "@/config/contracts";
import { formatCrypto } from "@/utils/formatters";
import type { ChainFunds } from "@/services/walletFundsScanner";

/** Most networks to suggest at once, to keep the notice short on phones. */
const MAX_SUGGESTIONS = 3;

/**
 * Name of a chain for display.
 * @param chainId - Chain id
 * @returns Chain name, or a generic label
 */
function chainName(chainId: number | null): string {
  if (chainId === null) return "";
  return CHAIN_CONFIGS[chainId as ChainId]?.name ?? `Chain ${chainId}`;
}

/**
 * Short list of a chain's balances, e.g. "0.05 ETH, 12 USDC".
 * @param funds - Funds on the chain
 * @returns Comma-separated balances
 */
function describeBalances(funds: ChainFunds): string {
  return funds.balances
    .map(({ balance, displaySymbol, token }) =>
      formatCrypto(
        balance,
        { symbol: displaySymbol, decimals: token.decimals },
        { decimals: 4 },
      ),
    )
    .join(", ");
}

/**
 * Notice shown above the crypto donation form when the wallet has nothing
 * donatable on its current network. When other supported networks hold
 * funds, it lists them with a one-tap switch.
 * @returns The notice, or null when no notice is needed
 */
export function NetworkFundsSuggestion(): React.ReactElement | null {
  const { t } = useTranslation();
  const { chainId, switchChain } = useWeb3();
  const { selectChain } = useChain();
  const { status, suggestions, failedChainIds } = useNetworkFundsSuggestion();
  const [switchingTo, setSwitchingTo] = useState<number | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const handleSwitch = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const target = Number(e.currentTarget.dataset.chainId);
      if (!target) return;
      setSwitchError(null);
      setSwitchingTo(target);
      switchChain(target)
        .then(() => {
          // Keep the network picked at connect in step with the wallet, so the
          // network line above the form does not offer to switch back.
          selectChain(target as ChainId);
        })
        .catch(() => {
          setSwitchError(
            t(
              "donation.networkFunds.switchFailed",
              "Your wallet did not switch networks. You can switch in your wallet app instead.",
            ),
          );
        })
        .finally(() => {
          setSwitchingTo(null);
        });
    },
    [switchChain, selectChain, t],
  );

  if (status !== "suggest" && status !== "noneFound") return null;

  const currentName = chainName(chainId);
  const someUnchecked = failedChainIds.length > 0;

  if (status === "noneFound") {
    return (
      <div
        role="status"
        className="flex items-start gap-2 p-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-sm"
      >
        <Info className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          {t(
            "donation.networkFunds.noneFound",
            "We could not find funds you can donate in this wallet on {{network}} or the other networks we support. Add funds to this wallet, or connect a different one.",
            { network: currentName },
          )}
          {someUnchecked &&
            ` ${t("donation.networkFunds.someUnchecked", "Some networks could not be checked right now.")}`}
        </p>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-sm space-y-3"
    >
      <p className="flex items-start gap-2">
        <Info className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          {t(
            "donation.networkFunds.emptyHere",
            "This wallet has no funds you can donate on {{network}}, but we found some on another network.",
            { network: currentName },
          )}
        </span>
      </p>
      <ul className="space-y-2">
        {suggestions.slice(0, MAX_SUGGESTIONS).map((funds) => (
          <li
            key={funds.chainId}
            className="flex flex-wrap items-center justify-between gap-2 bg-white border border-emerald-100 rounded-lg px-3 py-2"
          >
            <span className="min-w-0">
              <span className="font-medium">{funds.chainName}</span>
              {`: ${describeBalances(funds)}`}
              {!funds.hasGas &&
                ` ${t("donation.networkFunds.needsGas", "(you will also need a little {{symbol}} there for network fees)", { symbol: CHAIN_CONFIGS[funds.chainId as ChainId]?.nativeCurrency.symbol ?? "" })}`}
            </span>
            <button
              type="button"
              data-chain-id={funds.chainId}
              onClick={handleSwitch}
              disabled={switchingTo !== null}
              className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-60"
            >
              {switchingTo === funds.chainId ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
              )}
              {t("donation.networkFunds.switchTo", "Switch to {{network}}", {
                network: funds.chainName,
              })}
            </button>
          </li>
        ))}
      </ul>
      {someUnchecked && (
        <p className="text-xs text-emerald-800">
          {t(
            "donation.networkFunds.someUnchecked",
            "Some networks could not be checked right now.",
          )}
        </p>
      )}
      {switchError !== null && (
        <p className="text-xs text-red-700">{switchError}</p>
      )}
    </div>
  );
}
