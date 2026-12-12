import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import * as Sentry from "@sentry/react";
import {
  pauseSentryReplay,
  resumeSentryReplay,
  isReplayPaused,
  seedReplayStateForTests,
} from "../sentry";

/**
 * The @sentry/react module is mocked via jest.config.mjs moduleNameMapper
 * (src/test-utils/sentryReactMock.js). getReplay() returns a controllable
 * replay container whose isEnabled()/start()/stop() are jest.fn()s.
 */
interface ReplayMock {
  isEnabled: jest.Mock;
  start: jest.Mock;
  stop: jest.Mock;
}

function replayMock(): ReplayMock {
  return Sentry.getReplay() as unknown as ReplayMock;
}

describe("sentry replay suppression (MVP-SEC-06 G7)", () => {
  beforeEach(() => {
    replayMock().isEnabled.mockReturnValue(false);
    replayMock().start.mockClear();
    replayMock().stop.mockClear();
    seedReplayStateForTests({
      analyticsEnabled: false,
      replayPaused: false,
      replaySuppressed: false,
    });
  });

  it("does not stop replay on pause when replay is disabled (0% sample rate)", () => {
    seedReplayStateForTests({ analyticsEnabled: true, replayPaused: false });

    pauseSentryReplay();

    expect(replayMock().stop).not.toHaveBeenCalled();
    expect(isReplayPaused()).toBe(false);
  });

  it("stops replay on pause when replay is enabled", () => {
    seedReplayStateForTests({ analyticsEnabled: true, replayPaused: false });
    replayMock().isEnabled.mockReturnValue(true);

    pauseSentryReplay();

    expect(replayMock().stop).toHaveBeenCalledTimes(1);
    expect(isReplayPaused()).toBe(true);
  });

  it("never starts replay on close when replay is disabled (0% sample rate)", () => {
    seedReplayStateForTests({ analyticsEnabled: true, replayPaused: true });
    // isEnabled() stays false (default) — sample rates are 0 until a consent
    // gate exists, so closing the donation UI must not start a session.

    resumeSentryReplay();

    expect(replayMock().start).not.toHaveBeenCalled();
    // The pause flag is still cleared so state does not get stuck.
    expect(isReplayPaused()).toBe(false);
  });

  it("starts replay on close when replay is enabled and paused", () => {
    seedReplayStateForTests({ analyticsEnabled: true, replayPaused: true });
    replayMock().isEnabled.mockReturnValue(true);

    resumeSentryReplay();

    expect(replayMock().start).toHaveBeenCalledTimes(1);
    expect(isReplayPaused()).toBe(false);
  });

  it("does not start replay on close when nothing was paused", () => {
    seedReplayStateForTests({ analyticsEnabled: true, replayPaused: false });
    replayMock().isEnabled.mockReturnValue(true);

    resumeSentryReplay();

    expect(replayMock().start).not.toHaveBeenCalled();
  });
});
