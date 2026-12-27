import * as Sentry from "@sentry/react";
import { isPrivateGivingPath } from "@/lib/privateGiving/constants";

// ---------------------------------------------------------------------------
// Module state — tracks whether Phase B (analytics) integrations are active
// ---------------------------------------------------------------------------
let analyticsEnabled = false;
let replayPaused = false;
let replaySuppressed = false;

// ---------------------------------------------------------------------------
// Private giving records: Sentry must never receive receipt text, file names,
// field values or decrypted data from that page
// ---------------------------------------------------------------------------

/** Whether the browser is on the private giving page */
function onPrivateGivingPage(): boolean {
  return (
    typeof window !== "undefined" &&
    isPrivateGivingPath(window.location?.pathname)
  );
}

/**
 * Strip an error event from the private giving page down to code-only
 * messages and stack frames. Breadcrumbs, request data, extra data and custom
 * context are dropped; exception messages are kept only when they are fixed
 * `private_giving:` codes.
 * @param event - Event about to be sent
 * @returns The same event, scrubbed
 */
export function scrubPrivateGivingEvent<T extends Sentry.Event>(event: T): T {
  event.breadcrumbs = [];
  delete event.request;
  delete event.extra;
  if (event.contexts) delete event.contexts.custom;
  if (event.message) event.message = "[private giving page]";
  for (const value of event.exception?.values ?? []) {
    if (!value.value?.startsWith("private_giving:")) {
      value.value = "[redacted on private giving page]";
    }
  }
  return event;
}

/**
 * Whether an event must be scrubbed
 * @param event - Event about to be sent
 * @returns True on the private giving page or for its own errors
 */
function needsPrivateGivingScrub(event: Sentry.Event): boolean {
  return (
    onPrivateGivingPage() ||
    Boolean(
      event.exception?.values?.some((v) =>
        v.value?.startsWith("private_giving:"),
      ),
    )
  );
}

/**
 * Drop every breadcrumb recorded on the private giving page
 * @param breadcrumb - Breadcrumb about to be recorded
 * @returns The breadcrumb, or null on that page
 */
export function filterPrivateGivingBreadcrumb(
  breadcrumb: Sentry.Breadcrumb,
): Sentry.Breadcrumb | null {
  return onPrivateGivingPage() ? null : breadcrumb;
}

// ---------------------------------------------------------------------------
// Phase A – error-only baseline (called once at startup)
// ---------------------------------------------------------------------------

/**
 * Initializes Sentry Phase A: error capture only, no PII, no replay,
 * no performance tracing. Safe to call before consent is collected.
 */
export function initSentry() {
  if (!import.meta.env.PROD) {
    console.log("Sentry: Skipping initialization in development");
    return;
  }

  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) {
    console.warn("Sentry: No DSN configured, skipping initialization");
    return;
  }

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    release: import.meta.env.VITE_APP_VERSION || "1.0.0",

    // Phase A: no performance tracing, no replay
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,

    // No PII by default
    sendDefaultPii: false,
    attachStacktrace: true,

    // No analytics integrations at init time
    integrations: [],

    beforeBreadcrumb: filterPrivateGivingBreadcrumb,

    beforeSend(event) {
      if (needsPrivateGivingScrub(event)) {
        return scrubPrivateGivingEvent(event);
      }

      // Filter out browser extension errors
      if (
        event.exception?.values?.[0]?.stacktrace?.frames?.some((frame) =>
          frame.filename?.includes("extension://"),
        )
      ) {
        return null;
      }

      // Filter out user cancellation errors (wallet rejections, etc.)
      if (
        event.exception?.values?.[0]?.value?.includes("User rejected") ||
        event.exception?.values?.[0]?.value?.includes("User denied")
      ) {
        return null;
      }

      // Filter out ResizeObserver warnings
      if (event.exception?.values?.[0]?.value?.includes("ResizeObserver")) {
        return null;
      }

      return event;
    },

    beforeSendTransaction(event) {
      if (onPrivateGivingPage()) return null;
      // Remove sensitive headers
      if (event.request?.headers) {
        const {
          Authorization: _auth,
          Cookie: _cookie,
          "X-API-Key": _apiKey,
          ...safeHeaders
        } = event.request.headers;
        event.request.headers = safeHeaders;
      }
      return event;
    },
  });

  console.log("Sentry: Initialized (Phase A — errors only)");
}

// ---------------------------------------------------------------------------
// Phase B – consent-gated analytics integrations
// ---------------------------------------------------------------------------

/**
 * Enables Sentry replay + perf tracing after the user consents to analytics.
 * Idempotent: no-ops if already enabled or not in production.
 * Only the opaque user ID is sent — no email or PII (consent copy guarantee).
 * @param user - Object containing the user's opaque ID
 */
export function enableAnalyticsIntegrations(user: { id: string }): void {
  if (!import.meta.env.PROD || analyticsEnabled) return;

  Sentry.addIntegration(
    Sentry.replayIntegration({
      maskAllText: true,
      blockAllMedia: true,
    }),
  );
  Sentry.addIntegration(Sentry.browserTracingIntegration());

  Sentry.setUser({ id: user.id });

  analyticsEnabled = true;
  if (replaySuppressed && isReplayRecordingEnabled()) {
    const replay = Sentry.getReplay();
    if (replay) {
      replay.stop();
      replayPaused = true;
    }
  }
  console.log("Sentry: Phase B analytics integrations enabled");
}

/**
 * Disables Phase B integrations on consent withdrawal.
 * Closes the current Sentry client (flushing in-flight envelopes),
 * re-inits Phase A, and reloads the page so that no stale replay/tracing
 * state leaks.
 */
export async function disableAnalyticsIntegrations(): Promise<void> {
  if (!import.meta.env.PROD) return;

  analyticsEnabled = false;
  replayPaused = false;

  await Sentry.close();
  initSentry();
  window.location.reload();
}

/** Returns whether Phase B (analytics) integrations are currently active. */
export function isAnalyticsEnabled(): boolean {
  return analyticsEnabled;
}

// ---------------------------------------------------------------------------
// Replay suppression for donation UI (G7)
// ---------------------------------------------------------------------------

/**
 * Returns whether Sentry session replay can currently record. Replay is
 * recordable only when the replay integration is active AND sampling allows a
 * session (sample rates > 0). At the 0% sample rates used until a consent gate
 * exists this returns false, so start()/stop() must never be called.
 */
function isReplayRecordingEnabled(): boolean {
  const replay = Sentry.getReplay();
  return replay ? replay.isEnabled() : false;
}

/**
 * Pauses Sentry session replay. Called when a donation UI component mounts
 * to prevent recording payment-related DOM content. Remembers suppression
 * state even if analytics consent is granted later while donation UI is mounted.
 */
export function pauseSentryReplay(): void {
  replaySuppressed = true;
  if (!analyticsEnabled || replayPaused) return;
  if (!isReplayRecordingEnabled()) return;
  const replay = Sentry.getReplay();
  if (replay) {
    replay.stop();
    replayPaused = true;
    console.log("Sentry: Replay paused (donation UI active)");
  }
}

/**
 * Resumes Sentry session replay after donation UI unmounts.
 * No-op if replay was not paused by {@link pauseSentryReplay}, and never
 * starts a new session when replay is disabled (sample rates 0).
 */
export function resumeSentryReplay(): void {
  replaySuppressed = false;
  if (!analyticsEnabled || !replayPaused) return;
  // Clear the pause flag first so a disabled replay cannot leave us stuck.
  replayPaused = false;
  if (!isReplayRecordingEnabled()) return;
  const replay = Sentry.getReplay();
  if (replay) {
    replay.start();
    console.log("Sentry: Replay resumed (donation UI closed)");
  }
}

/** Returns whether replay is currently paused for a donation flow. */
export function isReplayPaused(): boolean {
  return replayPaused;
}

/**
 * Seeds the private replay-suppression state. Exposed only for unit tests;
 * application code must not call this.
 * @param seed - Partial state to apply (omitted keys keep their current value).
 * @internal
 */
export function seedReplayStateForTests(
  seed: Partial<{
    analyticsEnabled: boolean;
    replayPaused: boolean;
    replaySuppressed: boolean;
  }>,
): void {
  analyticsEnabled = seed.analyticsEnabled ?? analyticsEnabled;
  replayPaused = seed.replayPaused ?? replayPaused;
  replaySuppressed = seed.replaySuppressed ?? replaySuppressed;
}

// ---------------------------------------------------------------------------
// User context helpers
// ---------------------------------------------------------------------------

/**
 * Sets an opaque user ID in Sentry (Phase A level — no email/PII).
 * @param user - Object with user id
 */
export function setSentryUser(user: { id: string }): void {
  if (import.meta.env.PROD) {
    Sentry.setUser({ id: user.id });
  }
}

/** Clears the current user context from Sentry. */
export function clearSentryUser(): void {
  if (import.meta.env.PROD) {
    Sentry.setUser(null);
  }
}

// ---------------------------------------------------------------------------
// Existing helper functions (unchanged API surface)
// ---------------------------------------------------------------------------

/**
 * Captures an error exception in Sentry (production) or logs to console (development).
 * @param error - The Error object to capture
 * @param context - Optional key-value metadata to attach to the error report
 */
export function trackError(error: Error, context?: Record<string, unknown>) {
  if (import.meta.env.PROD) {
    Sentry.withScope((scope) => {
      if (context) {
        scope.setContext("custom", context);
      }
      Sentry.captureException(error);
    });
  } else {
    console.error("Error tracked:", error, context);
  }
}

/**
 * Tracks a custom event with optional data as a breadcrumb in Sentry.
 * @param name - The event name
 * @param data - Optional event data
 */
export function trackEvent(name: string, data?: Record<string, unknown>) {
  if (import.meta.env.PROD) {
    Sentry.addBreadcrumb({
      message: name,
      data,
      level: "info",
    });
  } else {
    console.log("Event tracked:", name, data);
  }
}

/**
 * Tracks a Web3 transaction lifecycle in Sentry as a breadcrumb.
 * @param operation - Name of the transaction operation
 * @param data - Optional transaction details
 * @returns Object with a `finish` method to record final transaction status
 */
export function trackTransaction(
  operation: string,
  data?: {
    transactionHash?: string;
    amount?: string;
    token?: string;
    charity?: string;
    charityId?: string;
    donationType?: string;
    status?: "pending" | "success" | "failed" | "started";
    error?: string;
  },
) {
  if (import.meta.env.PROD) {
    Sentry.addBreadcrumb({
      message: `Transaction: ${operation}`,
      data,
      level: data?.status === "failed" ? "error" : "info",
      category: "transaction",
    });

    if (data?.status === "failed" && data?.error) {
      Sentry.captureException(
        new Error(`Transaction failed: ${operation} - ${data.error}`),
      );
    }
  } else {
    console.log(`Transaction tracked: ${operation}`, data);
  }

  return {
    finish: (status: "ok" | "error") => {
      if (import.meta.env.PROD) {
        Sentry.addBreadcrumb({
          message: `Transaction finished: ${operation}`,
          data: { ...data, finalStatus: status },
          level: status === "error" ? "error" : "info",
          category: "transaction",
        });
      } else {
        console.log(`Transaction finished: ${operation}`, { status, data });
      }
    },
  };
}

/**
 * Captures a custom message event in Sentry with optional breadcrumb and severity.
 * @param message - The event message to capture
 * @param data - Optional key-value data to attach
 * @param level - Severity level
 */
export function captureCustomEvent(
  message: string,
  data?: Record<string, unknown>,
  level: "info" | "warning" | "error" = "info",
) {
  if (import.meta.env.PROD) {
    Sentry.captureMessage(message, level);

    if (data) {
      Sentry.addBreadcrumb({
        message,
        data,
        level,
        category: "custom",
      });
    }
  } else {
    console.log(`Custom event: ${message}`, { level, data });
  }
}
