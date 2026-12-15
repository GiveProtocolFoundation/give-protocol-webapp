/**
 * Passkeys inside the Android app, through the platform credential manager
 * (@capawesome/capacitor-passkeys). The app shell's page origin is
 * https://localhost, which does not match the RP ID giveprotocol.io, so browser
 * WebAuthn cannot be used there. The website keeps @simplewebauthn/browser.
 *
 * The plugin takes and returns the WebAuthn JSON serialization, the same shape
 * the passkey edge functions already produce and verify.
 */

import type {
  CreatePasskeyOptions,
  CreatePasskeyResult,
  GetPasskeyOptions,
  GetPasskeyResult,
} from "@capawesome/capacitor-passkeys";

/** Message used for a dismissed prompt; usePasskeyAuth treats it as a cancel. */
export const NATIVE_PASSKEY_CANCELLED_MESSAGE = "Passkey request cancelled";

/** Plugin surface used here; injectable for tests. */
export interface NativePasskeyPlugin {
  createPasskey: (
    _options: CreatePasskeyOptions,
  ) => Promise<CreatePasskeyResult>;
  getPasskey: (_options: GetPasskeyOptions) => Promise<GetPasskeyResult>;
}

/**
 * Load the passkey plugin; only called inside the app shell.
 * @returns The plugin
 */
async function loadPasskeyPlugin(): Promise<NativePasskeyPlugin> {
  const { Passkeys } = await import("@capawesome/capacitor-passkeys");
  return Passkeys;
}

/**
 * Turn the plugin's "CANCELED" error into the cancel message usePasskeyAuth
 * already recognises; pass other errors through.
 * @param error - Error from the plugin
 * @returns Error to throw
 */
function normaliseError(error: unknown): Error {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  if (code === "CANCELED") return new Error(NATIVE_PASSKEY_CANCELLED_MESSAGE);
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Register a passkey with the platform authenticator.
 * @param optionsJSON - Options from passkey-register-options
 * @param loadPlugin - Plugin loader, replaceable in tests
 * @returns Registration response JSON for passkey-register-verify
 */
export async function startNativeRegistration(
  optionsJSON: unknown,
  loadPlugin: () => Promise<NativePasskeyPlugin> = loadPasskeyPlugin,
): Promise<CreatePasskeyResult & { clientExtensionResults: object }> {
  const plugin = await loadPlugin();
  try {
    const result = await plugin.createPasskey(
      optionsJSON as CreatePasskeyOptions,
    );
    return { ...result, clientExtensionResults: {} };
  } catch (error) {
    throw normaliseError(error);
  }
}

/**
 * Sign in with a passkey held by the platform authenticator.
 * @param optionsJSON - Options from passkey-login-options
 * @param loadPlugin - Plugin loader, replaceable in tests
 * @returns Authentication response JSON for passkey-login-verify
 */
export async function startNativeAuthentication(
  optionsJSON: unknown,
  loadPlugin: () => Promise<NativePasskeyPlugin> = loadPasskeyPlugin,
): Promise<GetPasskeyResult & { clientExtensionResults: object }> {
  const plugin = await loadPlugin();
  try {
    const result = await plugin.getPasskey(optionsJSON as GetPasskeyOptions);
    return { ...result, clientExtensionResults: {} };
  } catch (error) {
    throw normaliseError(error);
  }
}
