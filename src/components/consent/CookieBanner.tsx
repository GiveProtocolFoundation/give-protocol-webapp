import { useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "@/hooks/useTranslation";
import { useConsent } from "@/lib/consent/ConsentProvider";
import { CustomizeModal } from "./CustomizeModal";

/**
 * Fixed bottom-of-viewport consent banner.
 *
 * - Only renders when `useConsent().hasDecided === false`.
 * - Does NOT trap pointer events outside its strip.
 * - Three equal-weight actions: Accept all / Decline non-essential / Customize.
 * - "Customize" opens <CustomizeModal showCloseButton={false}>.
 *   ESC inside the modal closes only the modal; banner remains until a
 *   decision is made.
 * - a11y: role=region, aria-label, first action receives focus on mount.
 */

interface BannerActionsProps {
  acceptBtnRef: RefObject<HTMLButtonElement>;
  onAcceptAll: () => void;
  onDecline: () => void;
  onCustomize: () => void;
  t: (key: string) => string;
}

interface BannerBodyProps {
  t: (key: string) => string;
}

/** Banner copy and privacy policy link. */
function BannerBody({ t }: BannerBodyProps) {
  return (
    <p className="flex-1 text-xs sm:text-sm leading-snug text-gray-700">
      {t("consent.banner.body")}{" "}
      <Link
        to="/privacy"
        className="inline-block py-0.5 text-emerald-700 underline hover:text-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded"
      >
        {t("consent.banner.privacyLink")}
      </Link>
    </p>
  );
}

/** Three equal-weight action buttons rendered inside the banner strip. */
function BannerActions({
  acceptBtnRef,
  onAcceptAll,
  onDecline,
  onCustomize,
  t,
}: BannerActionsProps) {
  return (
    <div className="grid grid-cols-2 sm:flex sm:flex-row sm:flex-shrink-0 gap-2 sm:gap-3">
      <button
        ref={acceptBtnRef}
        type="button"
        onClick={onAcceptAll}
        className="min-h-[44px] px-3 sm:px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
      >
        {t("consent.banner.acceptAll")}
      </button>

      <button
        type="button"
        onClick={onDecline}
        className="min-h-[44px] px-3 sm:px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
      >
        {t("consent.banner.decline")}
      </button>

      <button
        type="button"
        onClick={onCustomize}
        className="col-span-2 sm:col-span-1 min-h-[44px] px-3 sm:px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
      >
        {t("consent.banner.customize")}
      </button>
    </div>
  );
}

/** Fixed bottom-of-viewport consent banner. Only renders when undecided. */
export function CookieBanner() {
  const { t } = useTranslation();
  const { hasDecided, accept, decline } = useConsent();
  const [showModal, setShowModal] = useState(false);

  const acceptBtnRef = useRef<HTMLButtonElement>(null);

  // Send focus to the first action when the banner first appears
  useEffect(() => {
    if (!hasDecided) {
      acceptBtnRef.current?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally run only on mount

  if (hasDecided) return null;

  return (
    <>
      {/* skipcq: JS-0764 -- explicit region role required by AC for screen-reader consistency */}
      <section
        aria-label={t("consent.banner.ariaLabel")}
        className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-gray-200 shadow-lg"
      >
        <div className="max-w-7xl mx-auto px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            <BannerBody t={t} />

            <BannerActions
              acceptBtnRef={acceptBtnRef}
              onAcceptAll={() => accept({ essential: true, analytics: true })}
              onDecline={() => decline()}
              onCustomize={() => setShowModal(true)}
              t={t}
            />
          </div>
        </div>
      </section>

      {showModal && (
        <CustomizeModal
          onClose={() => setShowModal(false)}
          showCloseButton={false}
        />
      )}
    </>
  );
}
