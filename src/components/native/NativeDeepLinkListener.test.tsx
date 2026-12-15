import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { render, screen, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import {
  NativeDeepLinkListener,
  HANDLED_LAUNCH_URL_KEY,
  type AppUrlPlugin,
} from "./NativeDeepLinkListener";

/** Shows the current path and query so tests can read where the router went. */
function CurrentLocation() {
  const location = useLocation();
  return (
    <p data-testid="location">{`${location.pathname}${location.search}`}</p>
  );
}

interface FakePlugin {
  plugin: AppUrlPlugin;
  emit: (_url: string) => void;
  remove: jest.Mock<() => Promise<void>>;
}

/**
 * Build a fake @capacitor/app plugin.
 * @param launchUrl - URL that cold-started the app, if any
 * @returns The fake and a way to fire appUrlOpen
 */
function fakePlugin(launchUrl?: string): FakePlugin {
  let listener: ((_event: { url: string }) => void) | null = null;
  const remove = jest
    .fn<() => Promise<void>>()
    .mockImplementation(() => Promise.resolve());
  const plugin: AppUrlPlugin = {
    addListener: (_event, callback) => {
      listener = callback;
      return Promise.resolve({ remove });
    },
    getLaunchUrl: () =>
      Promise.resolve(launchUrl ? { url: launchUrl } : undefined),
  };
  return {
    plugin,
    emit: (url) => listener?.({ url }),
    remove,
  };
}

/**
 * Render the listener inside a router.
 * @param fake - Fake plugin
 * @param native - Whether the app shell is simulated
 * @returns Render result
 */
function renderListener(fake: FakePlugin, native: boolean) {
  const loadPlugin = () => Promise.resolve(fake.plugin);
  return render(
    <MemoryRouter initialEntries={["/browse"]}>
      <NativeDeepLinkListener native={native} loadPlugin={loadPlugin} />
      <Routes>
        <Route path="*" element={<CurrentLocation />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("NativeDeepLinkListener", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("hands an App Link to the router so AuthCallback handles it", async () => {
    const fake = fakePlugin();
    renderListener(fake, true);
    await waitFor(() => expect(fake.remove).not.toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
      fake.emit(
        "https://giveprotocol.io/auth/callback?token_hash=abc&type=signup",
      );
    });
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/auth/callback?token_hash=abc&type=signup",
      ),
    );
  });

  it("handles the link that cold-started the app once", async () => {
    const launch = "giveprotocol://auth/callback?token_hash=t1&type=email";
    renderListener(fakePlugin(launch), true);
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/auth/callback?token_hash=t1&type=email",
      ),
    );
    expect(window.sessionStorage.getItem(HANDLED_LAUNCH_URL_KEY)).toBe(launch);
  });

  it("does not replay a launch link already handled in this session", async () => {
    const launch = "giveprotocol://auth/callback?token_hash=t2&type=email";
    window.sessionStorage.setItem(HANDLED_LAUNCH_URL_KEY, launch);
    const fake = fakePlugin(launch);
    renderListener(fake, true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId("location")).toHaveTextContent("/browse");
  });

  it("does nothing on the website", async () => {
    const loadPlugin = jest
      .fn<() => Promise<AppUrlPlugin>>()
      .mockImplementation(() => Promise.resolve(fakePlugin().plugin));
    render(
      <MemoryRouter initialEntries={["/browse"]}>
        <NativeDeepLinkListener native={false} loadPlugin={loadPlugin} />
      </MemoryRouter>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(loadPlugin).not.toHaveBeenCalled();
  });

  it("removes its listener on unmount", async () => {
    const fake = fakePlugin();
    const { unmount } = renderListener(fake, true);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    unmount();
    await waitFor(() => expect(fake.remove).toHaveBeenCalled());
  });
});
