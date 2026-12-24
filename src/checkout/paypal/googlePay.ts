import { loadScript } from "./loadScript";
import type { GooglePayConfig, GooglePaymentMethodData } from "./types";

/**
 * The parts of Google's pay.js that the checkout page uses, see
 * https://developers.google.com/pay/api/web/reference/client
 */
interface ReadyRequest {
  apiVersion: number;
  apiVersionMinor: number;
  allowedPaymentMethods: unknown;
}

interface PaymentRequest extends ReadyRequest {
  merchantInfo: unknown;
  transactionInfo: {
    countryCode: string;
    currencyCode: string;
    totalPriceStatus: "FINAL";
    totalPrice: string;
    totalPriceLabel: string;
    checkoutOption: "COMPLETE_IMMEDIATE_PURCHASE";
  };
}

export interface GooglePaymentsClient {
  isReadyToPay: (request: ReadyRequest) => Promise<{ result: boolean }>;
  createButton: (options: {
    onClick: () => void;
    buttonType: "donate";
    buttonSizeMode: "fill";
    buttonLocale?: string;
  }) => HTMLElement;
  loadPaymentData: (
    request: PaymentRequest,
  ) => Promise<{ paymentMethodData: GooglePaymentMethodData }>;
}

export interface GoogleNamespace {
  payments: {
    api: {
      PaymentsClient: new (options: {
        environment: "TEST" | "PRODUCTION";
      }) => GooglePaymentsClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleNamespace;
  }
}

const SCRIPT = {
  src: "https://pay.google.com/gp/p/js/pay.js",
  /** Read Google's payment library */
  read: () => window.google?.payments?.api,
};

/** Languages of the page that Google has no button for */
const NO_BUTTON_LOCALE = ["hi", "vi"];

/**
 * Find Google's name for the language of the button
 * @param language - Language of the page
 * @returns Locale; undefined lets Google follow the browser
 */
export function googleButtonLocale(language: string): string | undefined {
  const [primary] = language.split("-");
  return NO_BUTTON_LOCALE.includes(primary) ? undefined : primary;
}

/**
 * Load Google Pay and ask whether this browser can use it
 * @param config - Settings from PayPal
 * @param environment - TEST never charges a card
 * @returns Google's client, or null when the donor cannot use Google Pay
 */
export async function openGooglePay(
  { apiVersion, apiVersionMinor, allowedPaymentMethods }: GooglePayConfig,
  environment: "TEST" | "PRODUCTION",
): Promise<GooglePaymentsClient | null> {
  const { PaymentsClient } = await loadScript(SCRIPT);
  const client = new PaymentsClient({ environment });
  const { result } = await client.isReadyToPay({
    apiVersion,
    apiVersionMinor,
    allowedPaymentMethods,
  });
  return result ? client : null;
}

/**
 * Describe the payment for Google's sheet
 * @param config - Settings from PayPal
 * @param total - Currency, amount in major units, and its label
 * @returns Request
 */
export function googlePayRequest(
  config: GooglePayConfig,
  total: { currency: string; amount: string; label: string },
): PaymentRequest {
  return {
    apiVersion: config.apiVersion,
    apiVersionMinor: config.apiVersionMinor,
    allowedPaymentMethods: config.allowedPaymentMethods,
    merchantInfo: config.merchantInfo,
    transactionInfo: {
      countryCode: config.countryCode,
      currencyCode: total.currency,
      totalPriceStatus: "FINAL",
      totalPrice: total.amount,
      totalPriceLabel: total.label,
      checkoutOption: "COMPLETE_IMMEDIATE_PURCHASE",
    },
  };
}
