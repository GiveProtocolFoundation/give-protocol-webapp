/**
 * Presentational components integrating browser-decrypted Private Giving
 * Records into the Give Dashboard header (Option B) and unified Contributions
 * table.
 * @module components/privateGiving/DashboardPrivateGivingParts
 */

import React from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Lock } from "lucide-react";
import { CurrencyDisplay } from "@/components/CurrencyDisplay";
import { useRegisterDonationActive } from "@/lib/consent/DonationActiveContext";
import { PRIVATE_GIVING_PATH } from "@/lib/privateGiving/constants";
import type { Transaction } from "@/types/contribution";
import { formatDate } from "@/utils/date";
import { getTransactionExplorerUrl } from "@/utils/explorer";
import { formatIsoDate, formatMoney } from "./format";

type TranslateFn = (_key: string, _fallback?: string) => string;

/**
 * Registers the dashboard as a sensitive giving screen so GA4 hits and Sentry
 * session replay stay suppressed while unlocked private records may be shown.
 * @returns Null element
 */
export const DashboardPrivateGivingPrivacyGuard: React.FC = () => {
  useRegisterDonationActive();
  return null;
};

interface PrivateRecordsHeaderLinkProps {
  t: TranslateFn;
}

/**
 * Option B header action button linking to the Private Giving Records page
 * @param props - Translation function
 * @returns Styled header link element
 */
export const PrivateRecordsHeaderLink: React.FC<
  PrivateRecordsHeaderLinkProps
> = ({ t }) => (
  <Link
    to={PRIVATE_GIVING_PATH}
    className="inline-flex items-center rounded-lg border border-gray-200 dark:border-gray-700 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
  >
    <Lock className="h-4 w-4 mr-2" aria-hidden="true" />
    {t("privateGiving.dashboard.button", "Private Records")}
  </Link>
);

interface LockedPrivateRecordsBannerProps {
  t: TranslateFn;
}

/**
 * Compact banner inside Contributions when the donor's vault is locked on this device
 * @param props - Translation function
 * @returns Banner element
 */
export const LockedPrivateRecordsBanner: React.FC<
  LockedPrivateRecordsBannerProps
> = ({ t }) => (
  <div className="px-6 py-3 bg-gray-50 dark:bg-gray-800/70 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-700 dark:text-gray-300">
    <span className="inline-flex items-center gap-2">
      <Lock
        className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0"
        aria-hidden="true"
      />
      {t(
        "privateGiving.dashboard.lockedBanner",
        "Your private giving records are locked on this device. Unlock them to include outside gifts in this table and export.",
      )}
    </span>
    <Link
      to={PRIVATE_GIVING_PATH}
      className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
    >
      {t("privateGiving.dashboard.unlockLink", "Unlock private records")}
    </Link>
  </div>
);

interface CellProps {
  contribution: Transaction;
  language: string;
  t: TranslateFn;
}

/** Type cell distinguishing attested Give Protocol entries from private records */
const ContributionTypeCell: React.FC<{
  contribution: Transaction;
  t: TranslateFn;
}> = ({ contribution, t }) => {
  if (contribution.metadata?.isPrivateRecord) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Lock
          className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400"
          aria-hidden="true"
        />
        <span>
          {t("privateGiving.dashboard.filterPrivateRecords", "Private Records")}
        </span>
      </span>
    );
  }
  const purpose = contribution.purpose || "";
  const typeKey = `contribution.type.${purpose.toLowerCase().replace(" ", "")}`;
  return <>{t(typeKey, purpose)}</>;
};

/** Details cell formatting private multi-currency amounts, fiat, crypto, or volunteer hours */
const ContributionDetailsCell: React.FC<CellProps> = ({
  contribution,
  language,
  t,
}) => {
  if (contribution.metadata?.isPrivateRecord) {
    const hasAmount = contribution.metadata.hasAmount !== false;
    const minorAmount = Math.round((contribution.amount || 0) * 100);
    const amountLabel = hasAmount
      ? formatMoney(minorAmount, contribution.cryptoType, language)
      : t("privateGiving.list.noAmount", "No amount");
    const countryPart = contribution.metadata.charityCountry
      ? ` · ${contribution.metadata.charityCountry}`
      : "";
    const platformPart = contribution.metadata.vendorPlatform
      ? ` · ${contribution.metadata.vendorPlatform}`
      : "";
    return (
      <span>
        {amountLabel}
        {countryPart}
        {platformPart}
      </span>
    );
  }
  if (contribution.purpose === "Fiat Donation") {
    return (
      <>
        <CurrencyDisplay amount={contribution.amount || 0} />
        {contribution.metadata?.disbursementStatus && (
          <span className="ml-2 text-xs text-gray-500">
            ({contribution.metadata.disbursementStatus})
          </span>
        )}
      </>
    );
  }
  if (contribution.purpose === "Donation") {
    return (
      <>
        {contribution.amount} {contribution.cryptoType} (
        <CurrencyDisplay amount={contribution.fiatValue || 0} />)
      </>
    );
  }
  if (contribution.purpose === "Volunteer Hours") {
    return (
      <>
        {contribution.metadata?.hours} {t("volunteer.hours")} -{" "}
        {contribution.metadata?.description}
      </>
    );
  }
  return <span>{contribution.metadata?.opportunity}</span>;
};

/** Status pill cell showing Self-recorded for outside gifts or completion status for Give Protocol */
const ContributionStatusCell: React.FC<{
  contribution: Transaction;
  t: TranslateFn;
}> = ({ contribution, t }) => {
  if (contribution.metadata?.isPrivateRecord) {
    return (
      <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
        {t("privateGiving.dashboard.selfRecorded", "Self-recorded")}
      </span>
    );
  }
  const badgeColors: Record<string, string> = {
    completed: "bg-green-100 text-green-800",
    pending: "bg-yellow-100 text-yellow-800",
  };
  const badgeClass =
    badgeColors[contribution.status] || "bg-red-100 text-red-800";
  const fallbackStatus =
    contribution.status.charAt(0).toUpperCase() + contribution.status.slice(1);
  return (
    <span
      className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${badgeClass}`}
    >
      {t(`status.${contribution.status}`, fallbackStatus)}
    </span>
  );
};

/** Verification cell linking on-chain tx hashes to explorer or private records to Manage */
const ContributionVerificationCell: React.FC<{
  contribution: Transaction;
  t: TranslateFn;
}> = ({ contribution, t }) => {
  if (contribution.metadata?.isPrivateRecord) {
    return (
      <Link
        to={PRIVATE_GIVING_PATH}
        className="text-emerald-600 dark:text-emerald-400 hover:underline text-xs font-medium"
      >
        {t("privateGiving.dashboard.manageLink", "Manage")}
      </Link>
    );
  }
  const txHash =
    contribution.hash || contribution.metadata?.verificationHash || "";
  return (
    <>
      {txHash ? (
        <a
          href={getTransactionExplorerUrl(txHash, contribution.chainId)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-emerald-600 hover:text-emerald-900 flex items-center truncate max-w-[100px] mr-1"
          title={txHash}
        >
          {txHash.substring(0, 10)}...
          <ExternalLink className="h-3 w-3 ml-1" />
        </a>
      ) : (
        t("common.notAvailable", "N/A")
      )}
      {contribution.metadata?.blockNumber && (
        <div className="text-xs text-gray-500 mt-1">
          {t("blockchain.block", "Block")} #{contribution.metadata.blockNumber}
        </div>
      )}
    </>
  );
};

/**
 * Single unified table row inside the Give Dashboard Contributions table
 * @param props - Contribution row, active UI language, and translator
 * @returns Table row element
 */
export const ContributionTableRow: React.FC<CellProps> = ({
  contribution,
  language,
  t,
}) => {
  const isPrivate = Boolean(contribution.metadata?.isPrivateRecord);
  const dateLabel = contribution.metadata?.undated
    ? t("privateGiving.list.noDate", "No date")
    : isPrivate && /^\d{4}-\d{2}-\d{2}$/.test(contribution.timestamp)
      ? formatIsoDate(contribution.timestamp, language)
      : formatDate(contribution.timestamp, !isPrivate);

  return (
    <tr>
      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
        {dateLabel}
      </td>
      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
        <ContributionTypeCell contribution={contribution} t={t} />
      </td>
      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
        {contribution.metadata?.organization || t("common.unknown", "Unknown")}
      </td>
      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
        <ContributionDetailsCell
          contribution={contribution}
          language={language}
          t={t}
        />
      </td>
      <td className="px-6 py-4 whitespace-nowrap">
        <ContributionStatusCell contribution={contribution} t={t} />
      </td>
      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
        <ContributionVerificationCell contribution={contribution} t={t} />
      </td>
    </tr>
  );
};
