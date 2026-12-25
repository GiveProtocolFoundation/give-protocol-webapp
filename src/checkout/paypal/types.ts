/**
 * The parts of PayPal's JavaScript SDK v6 that the checkout page uses. Taken
 * from the type definitions in @paypal/paypal-js 12.0.0.
 */

export type FundingSource =
  "paypal" | "venmo" | "advanced_cards" | "googlepay" | "applepay";

/** Google Pay settings, passed from PayPal to Google unchanged */
export interface GooglePayConfig {
  apiVersion: number;
  apiVersionMinor: number;
  countryCode: string;
  allowedPaymentMethods: unknown;
  merchantInfo: unknown;
}

/** Apple Pay settings from PayPal */
export interface ApplePayConfig {
  merchantCapabilities: string[];
  supportedNetworks: string[];
  merchantCountry?: string;
}

/** Settings as PayPal sends them, before the session formats them */
interface MethodConfigs {
  googlepay: unknown;
  applepay: unknown;
}

export interface EligibleMethods {
  isEligible: (source: FundingSource) => boolean;
  /** Settings of an eligible method */
  getDetails: <Method extends keyof MethodConfigs>(
    source: Method,
  ) => { config: MethodConfigs[Method] };
}

/** The card a donor chose in Google's sheet, encrypted for PayPal */
export interface GooglePaymentMethodData {
  tokenizationData: { type: string; token: string };
}

export interface GooglePaySession {
  formatConfigForPaymentRequest: (config: unknown) => GooglePayConfig;
  confirmOrder: (options: {
    orderId: string;
    paymentMethodData: GooglePaymentMethodData;
  }) => Promise<{ status: string }>;
  /** Runs 3D Secure; rejects when the donor closes it or fails */
  initiatePayerAction: (options: { orderId: string }) => Promise<unknown>;
}

export interface ApplePaySession {
  formatConfigForPaymentRequest: (config: unknown) => ApplePayConfig;
  validateMerchant: (options: {
    validationUrl: string;
    displayName: string;
  }) => Promise<{ merchantSession: unknown }>;
  confirmOrder: (options: {
    orderId: string;
    token: unknown;
    billingContact: unknown;
  }) => Promise<unknown>;
}

export type CardFieldType = "number" | "expiry" | "cvv";

export interface CardFieldElement extends HTMLElement {
  destroy: () => void;
}

interface CardFieldState {
  isValid: boolean;
}

export type CardFieldsState = Record<CardFieldType, CardFieldState>;

export interface CardResult {
  state: "succeeded" | "canceled" | "failed";
  /** liabilityShift is present when 3D Secure ran */
  data?: { message?: string; liabilityShift?: string };
}

export interface CardSession {
  createCardFieldsComponent: (options: {
    type: CardFieldType;
    placeholder?: string;
    ariaLabel?: string;
    style?: Record<string, Record<string, string>>;
  }) => CardFieldElement;
  on: (
    event: "validitychange",
    callback: (event: { data: CardFieldsState }) => void,
  ) => unknown;
  submit: (
    orderId: string,
    options: { name?: string; billingAddress?: { postalCode?: string } },
  ) => Promise<CardResult>;
  destroy: () => void;
}

export interface WalletCallbacks {
  onApprove: (data: { orderId: string }) => Promise<unknown>;
  onCancel: () => void;
  onError: (error: Error) => void;
}

export interface PayPalSessionOptions extends WalletCallbacks {
  /** Whether the order asks PayPal to save the account */
  savePayment: boolean;
}

export interface WalletSession {
  start: (
    options: {
      presentationMode: "auto" | "redirect";
      autoRedirect?: { enabled: boolean };
    },
    order: Promise<{ orderId: string }>,
  ) => Promise<unknown>;
  destroy: () => void;
}

export interface PayPalSdk {
  findEligibleMethods: (options: {
    currencyCode: string;
    paymentFlow: "ONE_TIME_PAYMENT" | "VAULT_WITH_PAYMENT";
  }) => Promise<EligibleMethods>;
  createCardFieldsOneTimePaymentSession: () => CardSession;
  createPayPalOneTimePaymentSession: (
    options: PayPalSessionOptions,
  ) => WalletSession;
  createVenmoOneTimePaymentSession: (
    callbacks: WalletCallbacks,
  ) => WalletSession;
  createGooglePayOneTimePaymentSession: () => GooglePaySession;
  createApplePayOneTimePaymentSession: () => ApplePaySession;
}

export interface PayPalNamespace {
  createInstance: (options: {
    clientId: string;
    components: string[];
    pageType: "checkout";
    locale: string;
  }) => Promise<PayPalSdk>;
}

declare global {
  interface Window {
    paypal?: PayPalNamespace;
  }
}
