import { describe, it, expect } from "@jest/globals";
import {
  isNativeApp,
  nativePlatform,
  isAndroidBuild,
  getNativeScheme,
  type CapacitorPlatformInfo,
} from "./platform";

/**
 * Build a fake Capacitor runtime.
 * @param native - What isNativePlatform reports
 * @param platform - What getPlatform reports
 * @returns Fake runtime
 */
function fakeCapacitor(
  native: boolean,
  platform: string,
): CapacitorPlatformInfo {
  return {
    isNativePlatform: () => native,
    getPlatform: () => platform,
  };
}

describe("isNativeApp", () => {
  it("is false in a browser (the real @capacitor/core under Jest)", () => {
    expect(isNativeApp()).toBe(false);
  });

  it("is true when Capacitor reports a native platform", () => {
    expect(isNativeApp(fakeCapacitor(true, "android"))).toBe(true);
  });

  it("is false when Capacitor reports the web", () => {
    expect(isNativeApp(fakeCapacitor(false, "web"))).toBe(false);
  });

  it("is false when Capacitor is missing", () => {
    expect(isNativeApp(null as unknown as CapacitorPlatformInfo)).toBe(false);
  });

  it("is false when Capacitor throws", () => {
    const broken: CapacitorPlatformInfo = {
      isNativePlatform: () => {
        throw new Error("bridge not ready");
      },
      getPlatform: () => "android",
    };
    expect(isNativeApp(broken)).toBe(false);
  });
});

describe("nativePlatform", () => {
  it("returns android inside the Android app", () => {
    expect(nativePlatform(fakeCapacitor(true, "android"))).toBe("android");
  });

  it("returns ios inside an iOS app", () => {
    expect(nativePlatform(fakeCapacitor(true, "ios"))).toBe("ios");
  });

  it("returns null on the website", () => {
    expect(nativePlatform(fakeCapacitor(false, "web"))).toBeNull();
    expect(nativePlatform()).toBeNull();
  });

  it("returns null for an unknown native platform", () => {
    expect(nativePlatform(fakeCapacitor(true, "electron"))).toBeNull();
  });
});

describe("isAndroidBuild", () => {
  it("is true only for the android Vite mode", () => {
    expect(isAndroidBuild("android")).toBe(true);
    expect(isAndroidBuild("production")).toBe(false);
    expect(isAndroidBuild("app")).toBe(false);
  });

  it("is false when no mode is known (Jest)", () => {
    expect(isAndroidBuild()).toBe(false);
  });
});

describe("getNativeScheme", () => {
  it("defaults to giveprotocol", () => {
    expect(getNativeScheme()).toBe("giveprotocol");
    expect(getNativeScheme("  ")).toBe("giveprotocol");
  });

  it("uses the configured scheme without a trailing ://", () => {
    expect(getNativeScheme("giveprotocol-dev://")).toBe("giveprotocol-dev");
    expect(getNativeScheme("other")).toBe("other");
  });
});
