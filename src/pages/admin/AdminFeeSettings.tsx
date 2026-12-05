import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Lock,
  Percent,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useTranslation } from "@/hooks/useTranslation";
import {
  PLATFORM_FEE_BPS,
  PLATFORM_FEE_DECIDED_AT,
  PLATFORM_FEE_DECISION_ID,
  PLATFORM_FEE_MAX_BPS,
  TIMELOCK_MIN_DELAY_HOURS,
  TIMELOCK_MIN_DELAY_SECONDS,
  formatBpsAsPercent,
} from "@/config/platformFee";
import {
  fetchAllChainFeeStatuses,
  type ChainFeeStatus,
  type FeeConfigSnapshot,
  type OnChainFeeChangeEvent,
} from "@/services/adminFeeConfigService";

/** Shortens an Ethereum address or tx hash for tabular display. */
function shortHex(value: string): string {
  if (value.length <= 14) return value;
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}

/** Formats an ISO timestamp for readable UTC display. */
function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

/** Status badge for a single chain's on-chain vs recorded fee comparison. */
function FeeStatusBadge({ status }: { status: ChainFeeStatus["status"] }) {
  const { t } = useTranslation();

  if (status === "match") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        {t("admin.fees.status.match", "Match")}
      </span>
    );
  }

  if (status === "mismatch") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800"
        data-testid="fee-mismatch-badge"
      >
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        {t("admin.fees.status.mismatch", "MISMATCH")}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
      {t("admin.fees.status.error", "RPC Error")}
    </span>
  );
}

/**
 * Single-source-of-truth admin page for platform fee configuration (MVP-OPS-03).
 *
 * Strictly read-only: queries `platformFeeRate()` on each live mainnet proxy,
 * compares against the single recorded rate in `src/config/platformFee.ts`,
 * surfaces mismatches prominently, shows change history, and documents the
 * 72-hour timelock change path. Never holds or requests a wallet or key.
 */
export const AdminFeeSettings: React.FC = () => {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<FeeConfigSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadSnapshot = useCallback(async (forceRefresh: boolean) => {
    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const result = await fetchAllChainFeeStatuses({ forceRefresh });
      setSnapshot(result);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(false);
  }, [loadSnapshot]);

  const handleRefresh = useCallback(() => {
    void loadSnapshot(true);
  }, [loadSnapshot]);

  const recordedPercent = formatBpsAsPercent(PLATFORM_FEE_BPS);
  const maxPercent = formatBpsAsPercent(PLATFORM_FEE_MAX_BPS);

  const chains = snapshot?.chains ?? [];
  const mismatchCount = chains.filter((c) => c.status === "mismatch").length;
  const errorCount = chains.filter((c) => c.status === "error").length;
  const allOnChainEvents: OnChainFeeChangeEvent[] = chains.flatMap(
    (c) => c.onChainEvents,
  );
  const chainsWithUnavailableLogs = chains.filter(
    (c) => c.eventsStatus === "unavailable",
  );

  return (
    <div className="space-y-6 p-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <Percent className="h-6 w-6 text-emerald-600" aria-hidden="true" />
            <h1 className="text-2xl font-bold text-gray-900">
              {t("admin.fees.title", "Platform Fee Configuration")}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              <Lock className="h-3 w-3" aria-hidden="true" />
              {t("admin.fees.readOnlyBadge", "Read-only")}
            </span>
          </div>
          <p className="mt-1 text-sm text-gray-600">
            {t(
              "admin.fees.subtitle",
              "Single source of truth for Give Protocol's recorded platform fee, live on-chain proxy reads, and timelock change path.",
            )}
          </p>
        </div>

        <Button
          variant="secondary"
          onClick={handleRefresh}
          disabled={loading || refreshing}
          icon={
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          }
        >
          {refreshing
            ? t("admin.fees.refreshing", "Refreshing…")
            : t("admin.fees.refresh", "Refresh On-Chain Reads")}
        </Button>
      </div>

      {/* Recorded Single-Source-of-Truth Summary */}
      <Card className="p-6">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {t("admin.fees.recordedRateLabel", "Recorded Platform Fee")}
            </div>
            <div
              className="mt-1 flex items-baseline gap-2"
              data-testid="recorded-fee-value"
            >
              <span className="text-3xl font-bold text-gray-900">
                {recordedPercent}
              </span>
              <span className="text-sm font-medium text-gray-500">
                {t("admin.fees.bpsFormat", "({{bps}} bps)", {
                  bps: PLATFORM_FEE_BPS,
                })}
              </span>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {t("admin.fees.configSourceNote", "Source: {{path}}", {
                path: "src/config/platformFee.ts",
              })}
            </p>
          </div>

          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {t("admin.fees.decisionLabel", "Governance Decision")}
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-gray-900">
              {PLATFORM_FEE_DECISION_ID}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {t("admin.fees.decidedAt", "Approved {{timestamp}}", {
                timestamp: formatUtcTimestamp(PLATFORM_FEE_DECIDED_AT),
              })}
            </p>
          </div>

          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {t("admin.fees.contractCapLabel", "On-Chain Maximum Cap")}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold text-gray-900">
                {maxPercent}
              </span>
              <span className="text-sm text-gray-500">
                {t("admin.fees.bpsFormat", "({{bps}} bps)", {
                  bps: PLATFORM_FEE_MAX_BPS,
                })}
              </span>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {t(
                "admin.fees.contractCapNote",
                "Enforced on-chain by DurationDonation.MAX_FEE_RATE",
              )}
            </p>
          </div>
        </div>
      </Card>

      {/* Prominent Mismatch Warning Banner */}
      {!loading && mismatchCount > 0 && (
        <div
          role="alert"
          data-testid="fee-mismatch-alert"
          className="flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-red-900"
        >
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
            aria-hidden="true"
          />
          <div className="text-sm">
            <p className="font-semibold">
              {t(
                "admin.fees.mismatchBannerTitle",
                "On-chain fee mismatch detected on {{count}} of {{total}} chains",
                { count: mismatchCount, total: chains.length },
              )}
            </p>
            <p className="mt-1 text-red-800">
              {t(
                "admin.fees.mismatchBannerBody",
                "One or more live DurationDonation proxies currently charge a different platformFeeRate() than the recorded rate of {{percent}} ({{bps}} bps). Schedule and execute a timelocked updatePlatformFeeRate({{bps}}) operation to align live contracts.",
                { percent: recordedPercent, bps: PLATFORM_FEE_BPS },
              )}
            </p>
          </div>
        </div>
      )}

      {/* RPC Error Warning Banner */}
      {!loading && errorCount > 0 && (
        <div
          role="alert"
          data-testid="fee-rpc-error-alert"
          className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <div className="text-sm">
            <p className="font-semibold">
              {t(
                "admin.fees.rpcErrorBannerTitle",
                "Could not verify on-chain fee on {{count}} of {{total}} chains",
                { count: errorCount, total: chains.length },
              )}
            </p>
            <p className="mt-1 text-amber-800">
              {t(
                "admin.fees.rpcErrorBannerBody",
                "Public RPC reads failed for the affected chains below. Their live rate is unknown and is not treated as matching.",
              )}
            </p>
          </div>
        </div>
      )}

      {/* Per-Chain Effective Fee Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-gray-200 px-6 py-4">
          <h2 className="text-lg font-semibold text-gray-900">
            {t(
              "admin.fees.chainsHeading",
              "Effective Fee per Chain & Contract",
            )}
          </h2>
          {snapshot && (
            <p className="mt-0.5 text-xs text-gray-500">
              {t("admin.fees.lastChecked", "Last checked {{timestamp}}", {
                timestamp: formatUtcTimestamp(snapshot.fetchedAt),
              })}
            </p>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <LoadingSpinner size="lg" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                <tr>
                  <th scope="col" className="px-6 py-3">
                    {t("admin.fees.col.chain", "Chain")}
                  </th>
                  <th scope="col" className="px-6 py-3">
                    {t("admin.fees.col.contract", "Contract")}
                  </th>
                  <th scope="col" className="px-6 py-3">
                    {t("admin.fees.col.effectiveFee", "Effective Fee")}
                  </th>
                  <th scope="col" className="px-6 py-3">
                    {t("admin.fees.col.source", "Source")}
                  </th>
                  <th scope="col" className="px-6 py-3">
                    {t("admin.fees.col.recordedRate", "Recorded Rate")}
                  </th>
                  <th scope="col" className="px-6 py-3">
                    {t("admin.fees.col.status", "Status")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {chains.map((chain) => (
                  <tr
                    key={chain.chainKey}
                    data-testid={`fee-row-${chain.chainKey}`}
                    className={
                      chain.status === "mismatch" ? "bg-red-50/40" : undefined
                    }
                  >
                    <td className="whitespace-nowrap px-6 py-4">
                      <div className="font-medium text-gray-900">
                        {chain.chainName}
                      </div>
                      <div className="text-xs text-gray-500">
                        {t("admin.fees.chainId", "Chain ID {{id}}", {
                          id: chain.chainId,
                        })}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <div className="font-medium text-gray-800">
                        {chain.contractName}
                      </div>
                      <a
                        href={`${chain.blockExplorerUrl}/address/${chain.proxyAddress}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs text-emerald-700 hover:underline"
                      >
                        {shortHex(chain.proxyAddress)}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {chain.effectiveFeeBps !== null ? (
                        <div>
                          <span className="font-semibold text-gray-900">
                            {formatBpsAsPercent(chain.effectiveFeeBps)}
                          </span>{" "}
                          <span className="text-xs text-gray-500">
                            {t("admin.fees.bpsFormat", "({{bps}} bps)", {
                              bps: chain.effectiveFeeBps,
                            })}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-amber-700">
                          {t("admin.fees.unavailable", "Unavailable")}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {chain.source === "on-chain" ? (
                        <div>
                          <div className="font-medium text-gray-800">
                            {t("admin.fees.source.onChain", "On-chain read")}
                          </div>
                          <div className="text-xs text-gray-500">
                            {t("admin.fees.blockNumber", "Block #{{block}}", {
                              block: chain.blockNumber?.toLocaleString() ?? "—",
                            })}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="font-medium text-amber-800">
                            {t("admin.fees.source.config", "Config fallback")}
                          </div>
                          {chain.rpcError && (
                            <div className="max-w-xs truncate text-xs text-amber-700">
                              {chain.rpcError}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-gray-700">
                      {formatBpsAsPercent(chain.recordedFeeBps)}{" "}
                      <span className="text-xs text-gray-500">
                        {t("admin.fees.bpsFormat", "({{bps}} bps)", {
                          bps: chain.recordedFeeBps,
                        })}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <FeeStatusBadge status={chain.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Fee Change History */}
      <Card className="p-6">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-gray-900">
            {t("admin.fees.historyHeading", "Fee Change History")}
          </h2>
        </div>

        <div className="mt-4 space-y-4">
          {/* On-chain PlatformFeeRateUpdated events */}
          <div>
            <h3 className="text-sm font-semibold text-gray-800">
              {t(
                "admin.fees.onChainEventsHeading",
                "On-Chain PlatformFeeRateUpdated Events",
              )}
            </h3>
            {allOnChainEvents.length > 0 ? (
              <ul className="mt-2 divide-y divide-gray-200 rounded-lg border border-gray-200">
                {allOnChainEvents.map((ev) => (
                  <li
                    key={`${ev.chainKey}-${ev.transactionHash}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-medium text-gray-900">
                        {ev.chainName}
                      </span>
                      {" — "}
                      <span>
                        {t(
                          "admin.fees.eventTransition",
                          "{{oldPct}} ({{oldBps}} bps) -> {{newPct}} ({{newBps}} bps)",
                          {
                            oldPct: formatBpsAsPercent(ev.oldRateBps),
                            oldBps: ev.oldRateBps,
                            newPct: formatBpsAsPercent(ev.newRateBps),
                            newBps: ev.newRateBps,
                          },
                        )}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-gray-500">
                      {t("admin.fees.blockNumber", "Block #{{block}}", {
                        block: ev.blockNumber.toLocaleString(),
                      })}{" "}
                      · {shortHex(ev.transactionHash)}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-gray-600">
                {chainsWithUnavailableLogs.length > 0
                  ? t(
                      "admin.fees.eventsUnavailableNote",
                      "No on-chain PlatformFeeRateUpdated events were returned. Public RPC endpoints on {{count}} chain(s) restricted full-range eth_getLogs queries; inspect the proxy contract on each block explorer for complete event logs.",
                      { count: chainsWithUnavailableLogs.length },
                    )
                  : t(
                      "admin.fees.noOnChainEvents",
                      "No on-chain PlatformFeeRateUpdated events have been emitted on any monitored proxy yet.",
                    )}
              </p>
            )}
          </div>

          {/* Ops records from give-protocol-contracts/deployments/upgrade-ops-*.json */}
          <div>
            <h3 className="text-sm font-semibold text-gray-800">
              {t(
                "admin.fees.opsRecordsHeading",
                "Recorded Timelock Ops (deployments/upgrade-ops-*.json)",
              )}
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              {t(
                "admin.fees.opsRecordsSubtitle",
                "No updatePlatformFeeRate timelock operation has been recorded in upgrade-ops-*.json yet. The most recent executed proxy upgrades preserved slot 5 (platformFeeRate) unchanged:",
              )}
            </p>
            <div className="mt-2 overflow-x-auto rounded-lg border border-gray-200">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 text-left font-semibold uppercase tracking-wider text-gray-500">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      {t("admin.fees.col.chain", "Chain")}
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      {t("admin.fees.opsCol.op", "Operation")}
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      {t("admin.fees.opsCol.eta", "Timelock ETA")}
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      {t("admin.fees.opsCol.executedTx", "Executed Tx")}
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      {t("admin.fees.opsCol.feeImpact", "Fee Impact")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {chains.flatMap((chain) =>
                    chain.opsHistory.map((op) => (
                      <tr key={`${chain.chainKey}-${op.opId}`}>
                        <td className="whitespace-nowrap px-4 py-2.5 font-medium text-gray-900">
                          {chain.chainName}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-gray-700">
                          {op.opKey}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-gray-600">
                          {formatUtcTimestamp(op.eta)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono">
                          {op.executedTxHash ? (
                            <a
                              href={`${chain.blockExplorerUrl}/tx/${op.executedTxHash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                            >
                              {shortHex(op.executedTxHash)}
                              <ExternalLink
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            t("admin.fees.opsPending", "Pending")
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-gray-600">
                          {op.changedFeeRate
                            ? t("admin.fees.opsFeeChanged", "Updated fee rate")
                            : t(
                                "admin.fees.opsFeeUnchanged",
                                "Unchanged (slot 5 preserved)",
                              )}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Card>

      {/* Timelock Change Path Documentation */}
      <Card className="p-6">
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-gray-900">
            {t("admin.fees.timelockHeading", "Timelock Change Path")}
          </h2>
        </div>

        <p className="mt-2 text-sm text-gray-600">
          {t(
            "admin.fees.timelockIntro",
            "Platform fee changes cannot be executed from this admin interface. This page has no write path and never holds or requests a wallet signature or private key.",
          )}
        </p>

        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
            <dt className="font-semibold text-gray-900">
              {t("admin.fees.timelock.whoTitle", "1. Who Proposes & Executes")}
            </dt>
            <dd className="mt-1 text-gray-700">
              {t(
                "admin.fees.timelock.whoBody",
                "Each DurationDonation proxy is owned by its chain's OpenZeppelin TimelockController. Only accounts holding PROPOSER_ROLE may schedule an updatePlatformFeeRate(uint256) call, and only EXECUTOR_ROLE may execute it after the delay elapses (Base: 0x47bC…De81; Polygon, Ethereum, Arbitrum, Avalanche: 0x399B…8266).",
              )}
            </dd>
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
            <dt className="font-semibold text-gray-900">
              {t(
                "admin.fees.timelock.delayTitle",
                "2. Mandatory 72-Hour Delay",
              )}
            </dt>
            <dd className="mt-1 text-gray-700">
              {t(
                "admin.fees.timelock.delayBody",
                "Every chain's TimelockController enforces a minimum delay of {{hours}} hours ({{seconds}} seconds) between scheduling and execution. The contract also caps any proposed rate at MAX_FEE_RATE = {{maxBps}} bps ({{maxPct}}).",
                {
                  hours: TIMELOCK_MIN_DELAY_HOURS,
                  seconds: TIMELOCK_MIN_DELAY_SECONDS.toLocaleString(),
                  maxBps: PLATFORM_FEE_MAX_BPS,
                  maxPct: maxPercent,
                },
              )}
            </dd>
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 md:col-span-2">
            <dt className="font-semibold text-gray-900">
              {t(
                "admin.fees.timelock.verifyTitle",
                "3. Post-Execution Verification",
              )}
            </dt>
            <dd className="mt-1 text-gray-700">
              {t(
                "admin.fees.timelock.verifyBody",
                "After executing the timelocked updatePlatformFeeRate({{bps}}) transaction on each chain, verify the PlatformFeeRateUpdated(oldRate, {{bps}}) event on the block explorer, record the executed tx hash in give-protocol-contracts/deployments/upgrade-ops-<chain>.json, and click Refresh On-Chain Reads above to confirm every chain reports Match.",
                { bps: PLATFORM_FEE_BPS },
              )}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
};

export default AdminFeeSettings;
