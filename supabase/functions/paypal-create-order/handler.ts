/**
 * Creating a PayPal order for a gift.
 * @module paypal-create-order/handler
 */

import { resolveAllowedOrigin, getAllowedOrigins } from "../_shared/cors.ts";
import {
  type DonorAccount,
  identifyDonor,
  loadDonor,
  rejectClientDonorId,
} from "../_shared/donor-identity.ts";
import { FOUNDATION_NAME, withRecommendation } from "../_shared/foundation.ts";
import type { FunctionContext } from "../_shared/function-context.ts";
import {
  assertRecipientAcceptsGifts,
  type Consent,
  type GiftAmount,
  readConsent,
  readGiftAmount,
  readRecipient,
  type Recipient,
} from "../_shared/gift-details.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { toMajorUnits, toPayPalValue } from "../_shared/money.ts";
import { limitAttempts } from "../_shared/payment-rate-limit.ts";
import type { PayPalClient, PayPalObject } from "../_shared/paypal-client.ts";
import { feeCoverMinor } from "../_shared/processor-fees.ts";
import { type DonationType, resolveNames } from "../_shared/receipt-context.ts";
import { createToken, isToken, sha256Hex } from "../_shared/secure-token.ts";

const MAX_ATTEMPTS = 20;
const METHODS = ["card", "paypal", "venmo", "google_pay", "apple_pay"] as const;
type Method = (typeof METHODS)[number];
/** Methods that PayPal can charge again without the donor */
const MONTHLY_METHODS: readonly Method[] = ["card", "paypal"];

const BRAND_NAME = "Give Protocol";
const DEFAULT_SITE = "https://giveprotocol.io";
/** PayPal cuts descriptions here */
const MAX_DESCRIPTION = 127;
/** Sessions in these states already took, or may have taken, a payment */
const PAID_STATES = ["capturing", "captured", "pending", "recorded"];

/** Everything known about the gift before the order is created */
interface Gift {
  donor: DonorAccount | null;
  recipient: Recipient;
  amount: GiftAmount;
  coverFees: boolean;
  consent: Consent & { consentedAt: string };
  handoffId: string | null;
}

/**
 * Read the payment method
 * @param body - Request body
 * @returns Payment method
 */
function readMethod(body: JsonBody): Method {
  const method = METHODS.find((entry) => entry === body.method);
  if (!method) throw new HttpError(400, "Invalid method");
  return method;
}

/** The donor's agreement to be charged every month */
type MonthlyTerms = Consent & { agreedAt: string };

/**
 * Read whether this is a monthly gift
 * @param body - Request body
 * @param method - Payment method
 * @returns The agreement to monthly charges, or null for a one-time gift
 */
function readMonthlyTerms(body: JsonBody, method: Method): MonthlyTerms | null {
  if (body.donationType !== "subscription") return null;
  if (!MONTHLY_METHODS.includes(method)) {
    throw new HttpError(400, "Monthly gifts can be paid by card or PayPal");
  }
  const terms = readConsent(body.monthlyTerms);
  if (!terms) {
    throw new HttpError(400, "Agreement to monthly payments is required");
  }
  return { ...terms, agreedAt: new Date().toISOString() };
}

/**
 * Read the consent given on this page
 * @param body - Request body
 * @returns Consent with the time it was received, or null
 */
function readFreshConsent(body: JsonBody): Gift["consent"] | null {
  const consent = readConsent(body.art9Consent);
  return consent && { ...consent, consentedAt: new Date().toISOString() };
}

/**
 * Read a gift that starts on the website
 * @param context - Database and settings
 * @param req - Incoming request
 * @param body - Request body
 * @returns The gift
 */
async function readWebGift(
  context: FunctionContext,
  req: Request,
  body: JsonBody,
): Promise<Gift> {
  const consent = readFreshConsent(body);
  if (!consent) throw new HttpError(400, "Consent is required");
  const recipient = readRecipient(body);
  const amount = readGiftAmount(body);
  const donor = await identifyDonor(context.supabase, req);
  await assertRecipientAcceptsGifts(context.supabase, recipient);
  return {
    donor,
    recipient,
    amount,
    coverFees: body.coverFees === true,
    consent,
    handoffId: null,
  };
}

/**
 * Read a gift that started in a phone app. The donor and the recipient are the
 * ones stored with the link; the donor may still change the amount.
 * @param context - Database and settings
 * @param body - Request body with the redeemed token
 * @returns The gift
 */
async function readAppGift(
  context: FunctionContext,
  body: JsonBody,
): Promise<Gift> {
  const { supabase } = context;
  if (!isToken(body.handoffCheckoutToken)) {
    throw new HttpError(400, "Invalid checkout token");
  }
  const { data: handoff, error } = await supabase
    .from("checkout_handoffs")
    .select("*")
    .eq("checkout_token_hash", await sha256Hex(body.handoffCheckoutToken))
    .gt("checkout_expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  if (!handoff) {
    throw new HttpError(410, "This link has expired. Please start again.");
  }

  const { data: paid, error: paidError } = await supabase
    .from("checkout_sessions")
    .select("id")
    .eq("handoff_id", handoff.id)
    .in("state", PAID_STATES)
    .limit(1);
  if (paidError) throw paidError;
  if (paid.length > 0) {
    throw new HttpError(409, "This gift has already been submitted");
  }

  const consent =
    readFreshConsent(body) ??
    (handoff.consent_version && {
      version: handoff.consent_version,
      locale: handoff.consent_locale,
      consentedAt: handoff.consented_at,
    });
  if (!consent) throw new HttpError(400, "Consent is required");

  const recipient: Recipient = {
    givingType: handoff.giving_type,
    charityId: handoff.charity_id,
    causeId: handoff.cause_id,
    fundId: handoff.fund_id,
  };
  // A fund or cause may have closed since the app made the link.
  await assertRecipientAcceptsGifts(supabase, recipient);

  return {
    donor: handoff.donor_id
      ? await loadDonor(supabase, handoff.donor_id)
      : null,
    recipient,
    amount: readGiftAmount({
      giftMinor: body.giftMinor ?? handoff.gift_minor,
      currency: body.currency ?? handoff.currency,
    }),
    coverFees:
      typeof body.coverFees === "boolean"
        ? body.coverFees
        : handoff.cover_fees === true,
    consent,
    handoffId: handoff.id,
  };
}

/**
 * Read the name and email for the receipt. A signed-in donor may leave them
 * out; a guest may not.
 * @param body - Request body
 * @param account - Signed-in donor, or null
 * @returns Name and email
 */
function readContact(
  body: JsonBody,
  account: DonorAccount | null,
): { name: string; email: string } {
  const donor = (body.donor ?? {}) as JsonBody;
  const name =
    (typeof donor.name === "string" && donor.name.trim()) || account?.name;
  const email =
    (typeof donor.email === "string" && donor.email.trim()) || account?.email;
  if (!name || name.length > 200) {
    throw new HttpError(400, "Please enter your name");
  }
  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new HttpError(400, "Please enter a valid email address");
  }
  return { name, email };
}

/**
 * Read the connected wallet, which links the gift to an on-chain donor
 * @param body - Request body
 * @returns Wallet address, or null
 */
function readWallet(body: JsonBody): string | null {
  const wallet = body.walletAddress;
  if (wallet === undefined || wallet === null) return null;
  if (typeof wallet !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) {
    throw new HttpError(400, "Invalid walletAddress");
  }
  return wallet;
}

/**
 * Tell PayPal how the donor will pay. Google Pay adds its card in the browser;
 * Apple Pay sends everything from there.
 * @param method - Payment method
 * @param site - Origin of the checkout page
 * @param isMonthly - Whether PayPal must save the payment method
 * @returns payment_source, or nothing
 */
function buildPaymentSource(
  method: Method,
  site: string,
  isMonthly: boolean,
): PayPalObject {
  const urls = {
    return_url: `${site}/checkout/return`,
    cancel_url: `${site}/checkout/return?cancelled=1`,
  };
  const wallet = {
    brand_name: BRAND_NAME,
    shipping_preference: "NO_SHIPPING",
    user_action: "PAY_NOW",
  };
  const saving = isMonthly ? buildSaving(method) : {};
  switch (method) {
    case "card":
      return {
        payment_source: {
          card: {
            attributes: { verification: { method: "SCA_WHEN_REQUIRED" } },
            experience_context: urls,
            ...saving,
          },
        },
      };
    case "paypal":
      return {
        payment_source: {
          paypal: { experience_context: { ...wallet, ...urls }, ...saving },
        },
      };
    case "venmo":
      return { payment_source: { venmo: { experience_context: wallet } } };
    case "google_pay":
      return {
        payment_source: {
          google_pay: {
            attributes: { verification: { method: "SCA_WHEN_REQUIRED" } },
            experience_context: urls,
          },
        },
      };
    default:
      return {};
  }
}

/**
 * Tell PayPal to save the payment method when the first payment succeeds, and
 * that the donor agreed to monthly charges
 * @param method - Card or PayPal
 * @returns Attributes and stored_credential for payment_source
 */
function buildSaving(method: Method): PayPalObject {
  if (method === "card") {
    return {
      attributes: {
        verification: { method: "SCA_WHEN_REQUIRED" },
        vault: { store_in_vault: "ON_SUCCESS" },
      },
      stored_credential: {
        payment_initiator: "CUSTOMER",
        payment_type: "RECURRING",
        usage: "FIRST",
      },
    };
  }
  return {
    attributes: {
      vault: {
        store_in_vault: "ON_SUCCESS",
        usage_type: "MERCHANT",
        customer_type: "CONSUMER",
        usage_pattern: "RECURRING_PREPAID",
        description: `Monthly donation to ${BRAND_NAME}`,
        // One token per monthly gift, so that ending one keeps the others.
        permit_multiple_payment_tokens: true,
      },
    },
  };
}

/**
 * Create the PayPal order and tie it to the session
 * @param context - Database and settings
 * @param paypal - PayPal client
 * @param sessionId - Checkout session, sent to PayPal as custom_id
 * @param order - Order without its custom_id
 * @returns PayPal order id
 */
async function placeOrder(
  context: FunctionContext,
  paypal: PayPalClient,
  sessionId: string,
  order: PayPalObject,
): Promise<string> {
  let orderId: string;
  try {
    const created = await paypal.createOrder(order, sessionId);
    if (typeof created.id !== "string") throw new Error("PayPal sent no order");
    orderId = created.id;
  } catch (error) {
    console.error("PayPal order was not created:", error);
    await context.supabase
      .from("checkout_sessions")
      .update({ state: "failed" })
      .eq("id", sessionId);
    throw new HttpError(502, "The payment could not be started");
  }

  const { error } = await context.supabase
    .from("checkout_sessions")
    .update({ paypal_order_id: orderId })
    .eq("id", sessionId);
  // Without this link the order can never be captured, so nobody is charged.
  if (error) throw error;
  return orderId;
}

/**
 * Handle a paypal-create-order request
 * @param context - Database and settings
 * @param paypal - PayPal client
 * @param req - Incoming request
 * @param body - Request body
 * @returns Order id, session token and the total computed here
 */
export async function handleCreateOrder(
  context: FunctionContext,
  paypal: PayPalClient,
  req: Request,
  body: JsonBody,
): Promise<JsonBody> {
  const { supabase, serviceKey } = context;
  rejectClientDonorId(body);
  const method = readMethod(body);
  const monthlyTerms = readMonthlyTerms(body, method);
  const donationType: DonationType = monthlyTerms ? "subscription" : "one-time";
  const wallet = readWallet(body);
  await limitAttempts(supabase, req, "create", MAX_ATTEMPTS, serviceKey);

  const gift = body.handoffCheckoutToken
    ? await readAppGift(context, body)
    : await readWebGift(context, req, body);
  const contact = readContact(body, gift.donor);

  const { giftMinor, currency } = gift.amount;
  if (method === "venmo" && currency !== "USD") {
    throw new HttpError(400, "Venmo gifts must be in USD");
  }
  const feeMinor = gift.coverFees ? feeCoverMinor(giftMinor, currency) : 0;
  const totalMinor = giftMinor + feeMinor;

  const checkoutToken = createToken();
  const { data: session, error } = await supabase
    .from("checkout_sessions")
    .insert({
      checkout_token: await sha256Hex(checkoutToken),
      provider: "paypal",
      donation_type: donationType,
      monthly_terms: monthlyTerms,
      amount: toMajorUnits(totalMinor, currency),
      currency,
      gift_minor: giftMinor,
      fee_cover_minor: feeMinor,
      total_minor: totalMinor,
      cover_fees: gift.coverFees,
      giving_type: gift.recipient.givingType,
      charity_id: gift.recipient.charityId,
      cause_id: gift.recipient.causeId,
      fund_id: gift.recipient.fundId,
      donor_id: gift.donor?.id ?? null,
      donor_name: contact.name,
      donor_email: contact.email,
      donor_address: wallet,
      consent_version: gift.consent.version,
      consent_locale: gift.consent.locale,
      consented_at: gift.consent.consentedAt,
      handoff_id: gift.handoffId,
    })
    .select("id, expires_at")
    .single();
  if (error) throw error;

  const names = await resolveNames(supabase, {
    charityId: gift.recipient.charityId ?? undefined,
    causeId: gift.recipient.causeId ?? undefined,
    fundId: gift.recipient.fundId ?? undefined,
    amountUsd: 0,
    donationType,
  });
  const recipientName = withRecommendation(
    FOUNDATION_NAME,
    names.charityName ?? names.causeName ?? names.fundName,
  );
  const site =
    resolveAllowedOrigin(req.headers.get("origin"), getAllowedOrigins()) ??
    DEFAULT_SITE;

  const orderId = await placeOrder(context, paypal, session.id, {
    intent: "CAPTURE",
    purchase_units: [
      {
        custom_id: session.id,
        description:
          `${monthlyTerms ? "Monthly donation" : "Donation"} to ${recipientName}`.slice(
            0,
            MAX_DESCRIPTION,
          ),
        amount: {
          currency_code: currency,
          value: toPayPalValue(totalMinor, currency),
        },
      },
    ],
    ...buildPaymentSource(method, site, monthlyTerms !== null),
  });

  return {
    orderId,
    checkoutToken,
    expiresAt: session.expires_at,
    giftMinor,
    feeCoverMinor: feeMinor,
    totalMinor,
    currency,
  };
}
