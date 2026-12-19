import { describe, it, expect } from "@jest/globals";
import {
  startNativeRegistration,
  startNativeAuthentication,
  NATIVE_PASSKEY_CANCELLED_MESSAGE,
  type NativePasskeyPlugin,
} from "./nativePasskeys";

const registration = {
  id: "cred",
  rawId: "cred",
  type: "public-key" as const,
  response: { attestationObject: "att", clientDataJSON: "cdj" },
};

const authentication = {
  id: "cred",
  rawId: "cred",
  type: "public-key" as const,
  response: {
    authenticatorData: "ad",
    clientDataJSON: "cdj",
    signature: "sig",
  },
};

/**
 * Build a plugin loader whose calls succeed or fail.
 * @param failWith - Error to reject with, if any
 * @returns Loader for the fake plugin
 */
function loader(failWith?: unknown): () => Promise<NativePasskeyPlugin> {
  const plugin: NativePasskeyPlugin = {
    createPasskey: () =>
      failWith ? Promise.reject(failWith) : Promise.resolve(registration),
    getPasskey: () =>
      failWith ? Promise.reject(failWith) : Promise.resolve(authentication),
  };
  return () => Promise.resolve(plugin);
}

describe("native passkeys", () => {
  it("returns registration JSON the verify function accepts", async () => {
    await expect(
      startNativeRegistration({ challenge: "c" }, loader()),
    ).resolves.toEqual({ ...registration, clientExtensionResults: {} });
  });

  it("returns authentication JSON the verify function accepts", async () => {
    await expect(
      startNativeAuthentication(
        { challenge: "c", rpId: "giveprotocol.io" },
        loader(),
      ),
    ).resolves.toEqual({ ...authentication, clientExtensionResults: {} });
  });

  it("reports a dismissed prompt as a cancel", async () => {
    await expect(
      startNativeAuthentication({}, loader({ code: "CANCELED", message: "x" })),
    ).rejects.toThrow(NATIVE_PASSKEY_CANCELLED_MESSAGE);
  });

  it("passes other errors through", async () => {
    await expect(
      startNativeRegistration({}, loader(new Error("DOMAIN_NOT_ASSOCIATED"))),
    ).rejects.toThrow("DOMAIN_NOT_ASSOCIATED");
    await expect(
      startNativeRegistration({}, loader("plain failure")),
    ).rejects.toThrow("plain failure");
  });
});
