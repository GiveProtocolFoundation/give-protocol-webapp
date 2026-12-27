import { useEffect, useRef } from "react";
import { useConsent } from "./ConsentProvider";
import { useDonationActive } from "./DonationActiveContext";
import { isPrivateGivingPath } from "@/lib/privateGiving/constants";

const GA4_MEASUREMENT_ID = "G-CBQHKLHD8T";
const GA4_DISABLE_FLAG = `ga-disable-${GA4_MEASUREMENT_ID}`;

/**
 * Sets Google's per-property disable flag. When true, gtag.js stops sending
 * hits for GA4_MEASUREMENT_ID even if the library was already loaded.
 * @param disabled - Whether to disable GA4 collection.
 */
function setGA4Disabled(disabled: boolean): void {
  (window as unknown as Record<string, boolean>)[GA4_DISABLE_FLAG] = disabled;
}

/**
 * Consent-gated GA4 library loader.
 *
 * Loads gtag.js from googletagmanager.com only when the visitor has made an
 * affirmative analytics consent decision (hasDecided && categories.analytics)
 * **and** no donation UI component is currently mounted (G3 in the
 * payment-page script inventory).
 *
 * The gtag consent default ("denied") is already set in index.html so a
 * transiently loaded script is harmless, but we avoid fetching the library
 * for visitors who have not yet decided or who have declined analytics.
 *
 * Safe to call multiple times — loads the script at most once per page load.
 */
export function useGA4Loader(): void {
  const { hasDecided, categories } = useConsent();
  const { isActive: donationActive } = useDonationActive();
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    if (!hasDecided || !categories.analytics) return;
    // G3: do not load gtag.js while donation UI is mounted
    if (donationActive) return;
    // Never on the private giving page. Checked here because this effect can
    // run before the page registers itself.
    if (isPrivateGivingPath(window.location.pathname)) return;

    loaded.current = true;

    try {
      const script = document.createElement("script");
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;
      script.onerror = () => {
        console.info(
          "GA4 blocked (ad-blocker or network issue) — analytics disabled",
        );
        loaded.current = false; // allow retry on next consent change if desired
      };
      script.onload = () => {
        window.gtag?.("js", new Date());
        window.gtag?.("config", GA4_MEASUREMENT_ID);
      };
      document.head.appendChild(script);
    } catch {
      // Silently ignore script injection failures
    }
  }, [hasDecided, categories.analytics, donationActive]);

  // G8: suppress collection from an already-loaded library while a donation
  // UI is mounted. The flag is orthogonal to consent state, so granting or
  // withdrawing consent does not conflict with donation-flow suppression.
  useEffect(() => {
    setGA4Disabled(donationActive);
    return () => setGA4Disabled(false);
  }, [donationActive]);
}
