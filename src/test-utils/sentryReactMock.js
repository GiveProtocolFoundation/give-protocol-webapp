// Mock for @sentry/react — no-op implementations so unit tests never hit the
// real Sentry SDK. The replay container mock (replayMock) is exported so tests
// can reconfigure isEnabled()/start()/stop() per case.
import { jest } from "@jest/globals";

export const init = jest.fn();
export const addIntegration = jest.fn();
export const replayIntegration = jest.fn(() => ({}));
export const browserTracingIntegration = jest.fn(() => ({}));
export const setUser = jest.fn();
export const close = jest.fn(async () => {
  // no-op close
});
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

/** Controllable replay container returned by getReplay() in tests. */
export const replayMock = {
  isEnabled: jest.fn(() => false),
  start: jest.fn(),
  stop: jest.fn(),
};

export const getReplay = jest.fn(() => replayMock);
