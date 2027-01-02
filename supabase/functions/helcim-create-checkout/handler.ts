/**
 * Starting a card gift with Helcim.
 * @module helcim-create-checkout/handler
 */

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
import type { HelcimClient } from "../_shared/helcim-client.ts";
import { createInvoiceNumber } from "../_shared/helcim-payment.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { toMajorUnits } from "../_shared/money.ts";
import { limitAttempts } from "../_shared/payment-rate-limit.ts";
import { feeCoverMinor } from "../_shared/processor-fees.ts";
import { resolveNames } from "../_shared/receipt-context.ts";
import { createToken, isToken, sha256Hex } from "../_shared/secure-token.ts";

const MAX_ATTEMPTS = 20;
/** Keeps the invoice line readable */
const MAX_DESCRIPTION = 127;
/** Sessions in these states already took, or may have taken, a payment */
const PAID_STATES = ["capturing", "captured", "pending", "recorded"];

/** Everything known about the gift before the payment starts */
interface Gift {
  donor: DonorAccount | null;
  recipient: Recipient;
  amount: GiftAmount;
  coverFees: boolean;
  consent: Consent & { consentedAt: string };
  handoffId: string | null;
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
 * Read which Terms the donor accepted. The browser names the version, so it
 * counts only when we published it.
 * @param context - Database and settings
 * @param body - Request body
 * @returns Version and language
 */
async function readTerms(
  { supabase }: FunctionContext,
  body: JsonBody,
): Promise<Consent> {
  const terms = readConsent(body.terms);
  if (!terms) throw new HttpError(400, "Please accept the Terms");
  const { data, error } = await supabase
    .from("terms_versions")
    .select("version")
    .eq("version", terms.version)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(400, "Unknown version of the Terms");
  return terms;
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
 * Open the HelcimPay.js session for a stored gift
 * @param context - Database and settings
 * @param helcim - Helcim client
 * @param session - Checkout session, with the invoice number that ties the
 * payment to it
 * @param gift - Total in major units, and text for the invoice
 * @returns Token for the payment window
 */
async function openPayment(
  context: FunctionContext,
  helcim: HelcimClient,
  session: { id: string; invoiceNumber: string },
  gift: { total: number; currency: string; description: string },
): Promise<string> {
  const { total, currency, description } = gift;
  try {
    return await helcim.createCheckout({
      paymentType: "purchase",
      paymentMethod: "cc",
      amount: total,
      currency,
      // Part of a gift would not match the session.
      allowPartial: 0,
      invoiceRequest: {
        invoiceNumber: session.invoiceNumber,
        currency,
        lineItems: [{ description, quantity: 1, price: total }],
      },
      customStyling: { brandColor: "047857", ctaButtonText: "donate" },
    });
  } catch (error) {
    console.error("Helcim checkout was not created:", error);
    await context.supabase
      .from("checkout_sessions")
      .update({ state: "failed" })
      .eq("id", session.id);
    throw new HttpError(502, "The payment could not be started");
  }
}

/**
 * Handle a helcim-create-checkout request
 * @param context - Database and settings
 * @param helcim - Helcim client
 * @param req - Incoming request
 * @param body - Request body
 * @returns Tokens for the payment window and for confirming the payment, and
 * the total computed here
 */
export async function handleCreateCheckout(
  context: FunctionContext,
  helcim: HelcimClient,
  req: Request,
  body: JsonBody,
): Promise<JsonBody> {
  const { supabase, serviceKey } = context;
  rejectClientDonorId(body);
  if (body.donationType === "subscription") {
    throw new HttpError(400, "Monthly gifts are not available yet");
  }
  const wallet = readWallet(body);
  await limitAttempts(supabase, req, "create", MAX_ATTEMPTS, serviceKey);
  const terms = await readTerms(context, body);

  const gift = body.handoffCheckoutToken
    ? await readAppGift(context, body)
    : await readWebGift(context, req, body);
  const contact = readContact(body, gift.donor);

  const { giftMinor, currency } = gift.amount;
  const feeMinor = gift.coverFees ? feeCoverMinor(giftMinor, currency) : 0;
  const totalMinor = giftMinor + feeMinor;
  const total = toMajorUnits(totalMinor, currency);

  const now = new Date().toISOString();
  // A fund has no single charity to share the donor's details with.
  const sharesContact =
    body.shareContact === true && gift.recipient.charityId !== null;

  const checkoutToken = createToken();
  const invoiceNumber = createInvoiceNumber();
  const { data: session, error } = await supabase
    .from("checkout_sessions")
    .insert({
      checkout_token: await sha256Hex(checkoutToken),
      provider: "helcim",
      invoice_number: invoiceNumber,
      donation_type: "one-time",
      amount: total,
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
      terms_version: terms.version,
      terms_locale: terms.locale,
      terms_accepted_at: now,
      contact_shared_at: sharesContact ? now : null,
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
    donationType: "one-time",
  });
  const recipientName = withRecommendation(
    FOUNDATION_NAME,
    names.charityName ?? names.causeName ?? names.fundName,
  );
  const paymentToken = await openPayment(
    context,
    helcim,
    { id: session.id, invoiceNumber },
    {
      total,
      currency,
      description: `Donation to ${recipientName}`.slice(0, MAX_DESCRIPTION),
    },
  );

  return {
    orderId: invoiceNumber,
    checkoutToken,
    paymentToken,
    expiresAt: session.expires_at,
    giftMinor,
    feeCoverMinor: feeMinor,
    totalMinor,
    currency,
  };
}
