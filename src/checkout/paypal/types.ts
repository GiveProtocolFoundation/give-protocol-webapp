/**
 * The parts of PayPal's JavaScript SDK v6 that the checkout page uses. Taken
 * from the type definitions in @paypal/paypal-js 12.0.0.
 */

export type FundingSource = "paypal" | "venmo" | "advanced_cards";

export interface EligibleMethods {
  isEligible: (source: FundingSource) => boolean;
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
  onApprove: (data: { orderId: string }) => Promise<void>;
  onCancel: () => void;
  onError: (error: Error) => void;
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
  }) => Promise<EligibleMethods>;
  createCardFieldsOneTimePaymentSession: () => CardSession;
  createPayPalOneTimePaymentSession: (
    callbacks: WalletCallbacks,
  ) => WalletSession;
  createVenmoOneTimePaymentSession: (
    callbacks: WalletCallbacks,
  ) => WalletSession;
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
