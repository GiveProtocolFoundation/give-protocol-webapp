/**
 * Reading PayPal disputes.
 * @module paypal-webhook/dispute
 * @see https://developer.paypal.com/docs/api/customer-disputes/v1/
 */

import { toMinorUnits } from "../_shared/money.ts";
import type { PayPalObject } from "../_shared/paypal-client.ts";

/** PayPal money object */
interface Money {
  currency_code: string;
  value: string;
}

/** Money moved because of a dispute */
interface Movement {
  party?: string;
  affected_party?: string;
  type?: string;
  reason?: string;
  amount?: Money;
}

export type Resolution = "resolved_won" | "resolved_lost";

export interface DisputeSummary {
  id: string;
  captureIds: string[];
  isResolved: boolean;
  /** Status for a dispute that is not resolved */
  openStatus: "open" | "under_review";
  /** Null when a person has to decide what the outcome means */
  resolution: Resolution | null;
  outcome: string | null;
  reason: string | null;
  amount: Money | null;
  /** Fee PayPal charged us, in US cents */
  feeCents: number;
}

/**
 * Outcomes with one clear meaning. RESOLVED_WITH_PAYOUT can favour either side
 * and NONE closes a dispute without a decision, so both go to a person.
 */
const RESOLUTIONS: Readonly<Record<string, Resolution>> = {
  RESOLVED_BUYER_FAVOUR: "resolved_lost",
  ACCEPTED: "resolved_lost",
  RESOLVED_SELLER_FAVOUR: "resolved_won",
  CANCELED_BY_BUYER: "resolved_won",
  DENIED: "resolved_won",
};

const FEE_REASONS = ["DISPUTE_FEE", "CHARGEBACK_FEE"];

/**
 * Add up the dispute fees charged to us
 * @param dispute - PayPal dispute
 * @returns US cents; fees in another currency are logged and left out
 */
function readFeeCents(dispute: PayPalObject): number {
  const movements = (dispute.fund_movements ??
    dispute.money_movements ??
    []) as Movement[];
  let cents = 0;
  for (const { party, affected_party, type, reason, amount } of movements) {
    const isOurFee =
      (party ?? affected_party) === "SELLER" &&
      type === "DEBIT" &&
      FEE_REASONS.includes(reason ?? "");
    if (!isOurFee || !amount) continue;
    if (amount.currency_code === "USD") {
      cents += Math.abs(toMinorUnits(amount.value, "USD"));
    } else {
      console.error(
        `Dispute ${dispute.dispute_id}: fee in ${amount.currency_code} not recorded`,
      );
    }
  }
  return cents;
}

/**
 * Read a PayPal dispute
 * @param dispute - Answer of GET /v1/customer/disputes/{id}
 * @returns The parts used here
 */
export function readDispute(dispute: PayPalObject): DisputeSummary {
  const transactions = (dispute.disputed_transactions ?? []) as Array<{
    seller_transaction_id?: string;
  }>;
  const outcome =
    (dispute.dispute_outcome as { outcome_code?: string } | undefined)
      ?.outcome_code ?? null;
  return {
    id: String(dispute.dispute_id),
    captureIds: transactions.flatMap(
      (entry) => entry.seller_transaction_id ?? [],
    ),
    isResolved: dispute.status === "RESOLVED",
    openStatus: dispute.status === "UNDER_REVIEW" ? "under_review" : "open",
    resolution: RESOLUTIONS[outcome ?? ""] ?? null,
    outcome,
    reason: typeof dispute.reason === "string" ? dispute.reason : null,
    amount: (dispute.dispute_amount as Money | undefined) ?? null,
    feeCents: readFeeCents(dispute),
  };
}
