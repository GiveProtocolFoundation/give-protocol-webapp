// Mock for @sentry/react — no-op implementations so unit tests never hit the
// real Sentry SDK. The replay container mock (replayMock) is exported so tests
// can reconfigure isEnabled()/start()/stop() per case.
import { jest } from "@jest/globals";

export const init = jest.fn();
export const addIntegration = jest.fn();
export const replayIntegration = jest.fn(() => ({}));
export const browserTracingIntegration = jest.fn(() => ({}));
export const setUser = jest.fn();
// Sentry.close() returns a Promise; mirror that without an async function so
// DeepSource JS-0116 (async without await) does not fire.
export const close = jest.fn(() => Promise.resolve());
export const withScope = jest.fn((cb) =>
  cb({
    setContext: jest.fn(),
    setTag: jest.fn(),
    setExtra: jest.fn(),
    setUser: jest.fn(),
    setFingerprint: jest.fn(),
  }),
);
export const captureException = jest.fn();
export const captureMessage = jest.fn();
export const addBreadcrumb = jest.fn();

// ErrorBoundary passthrough — App.tsx wraps its tree in <Sentry.ErrorBoundary>;
// error-catching is not exercised in unit tests (SentryFallback is tested
// separately), so we render children directly.
/**
 * Renders children directly. Error-catching behavior is out of scope for unit
 * tests (SentryFallback is unit-tested on its own).
 * @param props - Component props ({ children }).
 * @returns The children.
 */
export function ErrorBoundary({ children }) {
  return children;
}

/** Controllable replay container returned by getReplay() in tests. */
export const replayMock = {
  isEnabled: jest.fn(() => false),
  start: jest.fn(),
  stop: jest.fn(),
};

export const getReplay = jest.fn(() => replayMock);
