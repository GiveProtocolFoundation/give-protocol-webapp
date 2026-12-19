import { describe, it, expect, jest } from "@jest/globals";
import { resolveDeepLink, createAppUrlOpenHandler } from "./nativeDeepLinks";

describe("resolveDeepLink", () => {
  it("navigates to AuthCallback with the query of an App Link", () => {
    expect(
      resolveDeepLink(
        "https://giveprotocol.io/auth/callback?token_hash=abc&type=signup",
      ),
    ).toEqual({
      kind: "navigate",
      to: "/auth/callback?token_hash=abc&type=signup",
    });
  });

  it("handles the confirm and reset-password paths", () => {
    expect(resolveDeepLink("https://giveprotocol.io/auth/confirm?x=1")).toEqual(
      { kind: "navigate", to: "/auth/confirm?x=1" },
    );
    expect(
      resolveDeepLink("https://giveprotocol.io/auth/reset-password/"),
    ).toEqual({ kind: "navigate", to: "/auth/reset-password" });
  });

  it("reads the giveprotocol:// scheme as a path", () => {
    expect(
      resolveDeepLink("giveprotocol://auth/callback?token_hash=abc&type=email"),
    ).toEqual({
      kind: "navigate",
      to: "/auth/callback?token_hash=abc&type=email",
    });
  });

  it("reloads on PKCE codes and fragment tokens so supabase-js reads them", () => {
    expect(
      resolveDeepLink("https://giveprotocol.io/auth/callback?code=xyz"),
    ).toEqual({ kind: "reload", to: "/auth/callback?code=xyz" });
    expect(
      resolveDeepLink(
        "https://giveprotocol.io/auth/callback#access_token=t&type=recovery",
      ),
    ).toEqual({
      kind: "reload",
      to: "/auth/callback#access_token=t&type=recovery",
    });
  });

  it("ignores the wallet return, which only brings the app forward", () => {
    expect(resolveDeepLink("giveprotocol://wc")).toEqual({ kind: "ignore" });
    expect(resolveDeepLink("https://giveprotocol.io/wc")).toEqual({
      kind: "ignore",
    });
  });

  it("ignores other hosts, other paths and malformed links", () => {
    expect(
      resolveDeepLink("https://evil.example/auth/callback?token_hash=a"),
    ).toEqual({ kind: "ignore" });
    expect(resolveDeepLink("https://giveprotocol.io/admin")).toEqual({
      kind: "ignore",
    });
    expect(resolveDeepLink("not a url")).toEqual({ kind: "ignore" });
    expect(resolveDeepLink("otherapp://auth/callback")).toEqual({
      kind: "ignore",
    });
  });
});

describe("createAppUrlOpenHandler", () => {
  it("hands auth links to the router without reloading", () => {
    const navigate = jest.fn<(_to: string) => void>();
    const reload = jest.fn<(_to: string) => void>();
    const handler = createAppUrlOpenHandler({ navigate, reload });
    handler({
      url: "https://giveprotocol.io/auth/callback?token_hash=abc&type=magiclink",
    });
    expect(navigate).toHaveBeenCalledWith(
      "/auth/callback?token_hash=abc&type=magiclink",
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads for PKCE codes", () => {
    const navigate = jest.fn<(_to: string) => void>();
    const reload = jest.fn<(_to: string) => void>();
    createAppUrlOpenHandler({ navigate, reload })({
      url: "giveprotocol://auth/callback?code=xyz",
    });
    expect(reload).toHaveBeenCalledWith("/auth/callback?code=xyz");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("does nothing for the wallet return", () => {
    const navigate = jest.fn<(_to: string) => void>();
    const reload = jest.fn<(_to: string) => void>();
    createAppUrlOpenHandler({ navigate, reload })({ url: "giveprotocol://wc" });
    expect(navigate).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
