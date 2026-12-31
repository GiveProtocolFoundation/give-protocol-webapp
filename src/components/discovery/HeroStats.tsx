import React from "react";
import { Lock, Search, ShieldCheck } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import {
  CONFIGURED_NETWORK_COUNT,
  usePlatformStats,
} from "@/hooks/usePlatformStats";

/** Minimum verified charities before showing aggregate hero counters. */
export const MIN_VERIFIED_ORGS_FOR_STATS = 5;

/** Placeholder shown until a real figure is available (never an invented one). */
const UNAVAILABLE = "—";

interface StatTileProps {
  label: string;
  value: string;
}

/** One label/value pair in the hero stats list. */
function StatTile({ label, value }: StatTileProps) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
        {label}
      </dt>
      <dd className="mt-1 text-3xl font-semibold text-gray-900 dark:text-gray-100">
        {value}
      </dd>
    </div>
  );
}

interface ReadyItem {
  id: string;
  Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  titleKey: string;
  titleFallback: string;
  bodyKey: string;
  bodyFallback: string;
}

const READY_ITEMS: ReadyItem[] = [
  {
    id: "records",
    Icon: Lock,
    titleKey: "browse.readyToday.records.title",
    titleFallback: "Private giving records",
    bodyKey: "browse.readyToday.records.description",
    bodyFallback:
      "Keep encrypted records of gifts made anywhere, ready for tax filing.",
  },
  {
    id: "lookup",
    Icon: Search,
    titleKey: "browse.readyToday.lookup.title",
    titleFallback: "Public registry lookup",
    bodyKey: "browse.readyToday.lookup.description",
    bodyFallback:
      "Search registered nonprofits and ask any organization to join.",
  },
  {
    id: "verification",
    Icon: ShieldCheck,
    titleKey: "browse.readyToday.verification.title",
    titleFallback: "Consent-first verification",
    bodyKey: "browse.readyToday.verification.description",
    bodyFallback:
      "Charities prove identity and payout control with a 72-hour change hold.",
  },
];

/** Single capability row inside the early-stage hero panel. */
function ReadyTodayRow({ item }: { item: ReadyItem }) {
  const { t } = useTranslation();
  const { Icon } = item;

  return (
    <li className="flex gap-3">
      <Icon
        aria-hidden
        className="h-4 w-4 shrink-0 mt-1 text-emerald-700 dark:text-emerald-400"
      />
      <div>
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {t(item.titleKey, item.titleFallback)}
        </p>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t(item.bodyKey, item.bodyFallback)}
        </p>
      </div>
    </li>
  );
}

/**
 * Hero summary panel for /browse. Once the platform reaches the verified
 * organization threshold, displays live aggregate counts from configuration
 * and the get_public_platform_stats RPC. Before then, highlights the Release A
 * capabilities available immediately so early-stage counts never read as an
 * empty marketplace.
 * @returns The hero summary panel
 */
export const HeroStats: React.FC = () => {
  const { t, language } = useTranslation();
  const { stats } = usePlatformStats();

  const showLiveStats =
    stats !== null &&
    stats.verifiedOrganizations >= MIN_VERIFIED_ORGS_FOR_STATS;

  /** Formats a count in the active language, or a dash when unavailable. */
  const format = (n: number | undefined): string => {
    if (n === undefined) return UNAVAILABLE;
    try {
      return new Intl.NumberFormat(language).format(n);
    } catch {
      return String(n);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-100 dark:border-emerald-900/40 bg-gradient-to-br from-emerald-50 via-white to-teal-50 dark:from-emerald-950/40 dark:via-gray-900 dark:to-teal-950/40 p-6 md:p-8">
      {showLiveStats ? (
        <dl className="grid grid-cols-2 gap-6">
          <StatTile
            label={t("browse.stats.networks", "Networks supported")}
            value={format(CONFIGURED_NETWORK_COUNT)}
          />
          <StatTile
            label={t("browse.stats.sectors", "Charitable sectors")}
            value={format(stats.charitableSectors)}
          />
          <StatTile
            label={t("browse.stats.verifiedOrgs", "Verified organizations")}
            value={format(stats.verifiedOrganizations)}
          />
          <StatTile
            label={t("browse.stats.volunteerHours", "Volunteer hours")}
            value={format(Math.round(stats.verifiedVolunteerHours))}
          />
        </dl>
      ) : (
        <>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            {t("browse.readyToday.heading", "Available today")}
          </p>
          <ul className="mt-4 space-y-3.5">
            {READY_ITEMS.map((item) => (
              <ReadyTodayRow key={item.id} item={item} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
};
