import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { isNativeApp } from "@/lib/platform";
import { createAppUrlOpenHandler } from "@/lib/nativeDeepLinks";
import { Logger } from "@/utils/logger";

/** Minimal shape of the @capacitor/app plugin used here; injectable for tests. */
export interface AppUrlPlugin {
  addListener: (
    _event: "appUrlOpen",
    _listener: (_event: { url: string }) => void,
  ) => Promise<{ remove: () => Promise<void> }>;
  getLaunchUrl: () => Promise<{ url: string } | undefined>;
}

/**
 * Load the Capacitor App plugin. Only called inside the app shell, so the
 * website never loads it.
 * @returns The App plugin
 */
async function loadAppPlugin(): Promise<AppUrlPlugin> {
  const { App } = await import("@capacitor/app");
  return App as unknown as AppUrlPlugin;
}

/**
 * Reload the bundled page on a path, so supabase-js reads the auth result from
 * the URL as it starts.
 * @param to - Path, query and fragment
 */
function reloadOnPath(to: string): void {
  window.location.replace(to);
}

/** sessionStorage key: the launch link already handled in this app session. */
export const HANDLED_LAUNCH_URL_KEY = "gp:handled-launch-url";

/**
 * Whether the link that cold-started the app still needs handling. Recorded
 * in sessionStorage, which survives the page reload some auth links trigger,
 * so the same launch link is never handled twice.
 * @param url - Launch URL
 * @returns True the first time it is seen in this app session
 */
function claimLaunchUrl(url: string): boolean {
  try {
    if (window.sessionStorage.getItem(HANDLED_LAUNCH_URL_KEY) === url) {
      return false;
    }
    window.sessionStorage.setItem(HANDLED_LAUNCH_URL_KEY, url);
  } catch {
    // Storage unavailable: handle the link; a repeat is only a second navigation.
  }
  return true;
}

interface NativeDeepLinkListenerProps {
  /** Plugin loader, replaceable in tests */
  loadPlugin?: () => Promise<AppUrlPlugin>;
  /** Native check, replaceable in tests */
  native?: boolean;
}

/**
 * Inside the Android app, hands links that open the app (auth emails, wallet
 * return) to React Router, so the existing pages handle them. Renders nothing
 * and does nothing on the website.
 * @param props - Test seams
 * @returns null
 */
export function NativeDeepLinkListener({
  loadPlugin = loadAppPlugin,
  native = isNativeApp(),
}: NativeDeepLinkListenerProps): null {
  const navigate = useNavigate();

  useEffect(() => {
    if (!native) return undefined;
    let cancelled = false;
    let removeListener: (() => Promise<void>) | null = null;
    const handleUrl = createAppUrlOpenHandler({
      navigate,
      reload: reloadOnPath,
    });

    /** Subscribe to links, and handle the link that cold-started the app. */
    const subscribe = async () => {
      const plugin = await loadPlugin();
      const handle = await plugin.addListener("appUrlOpen", handleUrl);
      if (cancelled) {
        await handle.remove();
        return;
      }
      removeListener = handle.remove;
      const launch = await plugin.getLaunchUrl();
      if (!cancelled && launch?.url && claimLaunchUrl(launch.url)) {
        handleUrl({ url: launch.url });
      }
    };

    subscribe().catch((error: unknown) => {
      Logger.error("Could not listen for app links", { error });
    });

    return () => {
      cancelled = true;
      if (removeListener) {
        removeListener().catch((error: unknown) => {
          Logger.warn("Could not remove the app link listener", { error });
        });
      }
    };
  }, [native, loadPlugin, navigate]);

  return null;
}
