import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Capacitor shell for the Android app (Phase 2 spike, foundation-ops#103).
 * The app loads the bundled SPA build from `webDir`; it never loads the live
 * site, so `server.url` is deliberately not set.
 */
const config: CapacitorConfig = {
  // Confirmed by Rodrigo on 2026-12-15. A published Play Store application id
  // cannot change later.
  appId: "io.giveprotocol.app",
  appName: "Give Protocol",
  // Output of `vite build --mode android` (same directory as `npm run build:spa`).
  webDir: "dist",
  // Google Pay in WebView checks for this token in the user agent.
  appendUserAgent: "GOOGLE_PAY_SUPPORTED",
  server: {
    // Page origin inside the shell is https://app.giveprotocol.io (the page is
    // still served from the bundled build, never from the network). HelcimPay.js
    // refuses to render from https://localhost, so the shell needs a real
    // hostname (confirmed by Rodrigo on 2026-12-20, foundation-ops#103).
    hostname: "app.giveprotocol.io",
    androidScheme: "https",
  },
};

export default config;
