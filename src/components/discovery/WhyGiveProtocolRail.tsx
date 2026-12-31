import React from "react";
import { ShieldCheck, Lock, Clock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { useTranslation } from "@/hooks/useTranslation";

interface RailItem {
  id: string;
  Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  titleKey: string;
  titleFallback: string;
  bodyKey: string;
  bodyFallback: string;
}

const ITEMS: RailItem[] = [
  {
    id: "verified",
    Icon: ShieldCheck,
    titleKey: "browse.whyGiveProtocol.verified.title",
    titleFallback: "Consent-first verification",
    bodyKey: "browse.whyGiveProtocol.verified.description",
    bodyFallback:
      "Charities prove legal identity and payout control before receiving gifts. Unclaimed entries are public registry records only.",
  },
  {
    id: "records",
    Icon: Lock,
    titleKey: "browse.whyGiveProtocol.records.title",
    titleFallback: "Donor-held giving records",
    bodyKey: "browse.whyGiveProtocol.records.description",
    bodyFallback:
      "Track gifts made anywhere in encrypted records you control and export—built for tax time and beyond.",
  },
  {
    id: "protection",
    Icon: Clock,
    titleKey: "browse.whyGiveProtocol.protection.title",
    titleFallback: "72-hour payout protection",
    bodyKey: "browse.whyGiveProtocol.protection.description",
    bodyFallback:
      "Bank and wallet changes are held for 72 hours, and charity-confirmed volunteer hours stay with your record.",
  },
];

/**
 * Static explainer rail shown on the public /browse view. Replaces passive whitespace on wide
 * screens with social-proof content.
 */
export const WhyGiveProtocolRail: React.FC = () => {
  const { t } = useTranslation();

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
        {t("browse.whyGiveProtocol.heading", "Why Give Protocol")}
      </h2>
      <ul className="mt-4 space-y-4">
        {ITEMS.map(
          ({ id, Icon, titleKey, titleFallback, bodyKey, bodyFallback }) => (
            <li key={id} className="flex gap-3">
              <div className="shrink-0 mt-0.5 p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                <Icon aria-hidden className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  {t(titleKey, titleFallback)}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {t(bodyKey, bodyFallback)}
                </p>
              </div>
            </li>
          ),
        )}
      </ul>
    </Card>
  );
};
