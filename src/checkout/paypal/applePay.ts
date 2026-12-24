import { loadScript } from "./loadScript";

/**
 * The parts of Apple Pay JS that the checkout page uses, see
 * https://developer.apple.com/documentation/applepayontheweb
 */
export interface ApplePayPayment {
  token: unknown;
  billingContact?: unknown;
}

export interface ApplePayRequest {
  countryCode: string;
  currencyCode: string;
  merchantCapabilities: string[];
  supportedNetworks: string[];
  requiredBillingContactFields: string[];
  total: { label: string; amount: string; type: "final" };
}

/** One use of Apple's payment sheet */
export interface ApplePaySheet {
  onvalidatemerchant: ((event: { validationURL: string }) => void) | null;
  onpaymentauthorized: ((event: { payment: ApplePayPayment }) => void) | null;
  oncancel: (() => void) | null;
  begin: () => void;
  abort: () => void;
  completeMerchantValidation: (merchantSession: unknown) => void;
  completePayment: (result: { status: number }) => void;
}

export interface ApplePayNamespace {
  new (version: number, request: ApplePayRequest): ApplePaySheet;
  canMakePayments: () => boolean;
  readonly STATUS_SUCCESS: number;
  readonly STATUS_FAILURE: number;
}

declare global {
  interface Window {
    ApplePaySession?: ApplePayNamespace;
  }
}

/**
 * A fixed version, so that the browser refuses a changed file. Version and hash
 * are from Apple's guide "Loading the latest version of the Apple Pay JS SDK".
 * The script then adds its button from the same version, and with "components"
 * nothing else.
 */
const SCRIPT = {
  src: "https://applepay.cdn-apple.com/jsapi/v1.3.8/apple-pay-sdk.js?components=apple-pay-button",
  integrity:
    "sha384-u/9mOkmShCO0v+dqCAZFhiutJuORfzvuyM5i+676iy7mLSWS6rlllHrIt15f/mqH",
  /** Read Apple's sheet; the button draws itself once its own file is there */
  read: () => window.ApplePaySession,
};

/**
 * Load Apple Pay and ask whether this browser can use it
 * @returns Apple's sheet, or null when the donor cannot use Apple Pay
 */
export async function openApplePay(): Promise<{
  Sheet: ApplePayNamespace;
} | null> {
  const Sheet = await loadScript(SCRIPT);
  return Sheet.canMakePayments() ? { Sheet } : null;
}
