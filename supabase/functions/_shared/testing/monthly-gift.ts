/**
 * A due monthly gift in a fake database, for tests.
 * @module _shared/testing/monthly-gift
 */

import type { MonthlyEmail } from "../monthly-email.ts";
import {
  createFakeDatabase,
  type FakeDatabase,
  type FakeOptions,
  type Row,
  verifiedCharity,
} from "./fake-supabase.ts";

export const GIFT_ID = "aaaaaaaa-0000-4000-8000-000000000001";
export const CHARGE_ID = "bbbbbbbb-0000-4000-8000-000000000001";
export const LINK_SECRET = "link-secret";

/**
 * Do what start_monthly_capture does in the real database
 * @param db - Fake database
 * @param args - Arguments of the function
 * @returns Payment token, or null when the gift is no longer active
 */
function startCapture(db: FakeDatabase, args: Row): unknown {
  const [gift] = db.tables.fiat_subscriptions;
  const [charge] = db.tables.fiat_subscription_charges;
  if (charge.claimed_until !== args.p_claimed_until) {
    throw new Error("taken over");
  }
  if (gift.status !== "active" || !gift.vault_id) return null;
  charge.order_id = args.p_order_id;
  return gift.vault_id;
}

/**
 * Build a database with one monthly gift and its claimed charge
 * @param gift - Gift columns that differ
 * @param charge - Charge columns that differ
 * @param options - Users and more database functions
 * @returns Fake database
 */
export function setUpMonthlyGift(
  gift: Row = {},
  charge: Row = {},
  options: FakeOptions = {},
): FakeDatabase {
  const charity = verifiedCharity("charity-1");
  const db = createFakeDatabase({
    users: options.users,
    tables: {
      fiat_subscriptions: [
        {
          id: GIFT_ID,
          donor_id: "donor-1",
          donor_email: "donor@example.com",
          donor_name: "Test Donor",
          locale: "en",
          giving_type: "direct",
          charity_id: "charity-1",
          cause_id: null,
          fund_id: null,
          total_minor: 2606,
          currency: "USD",
          payment_method: "card",
          card_type: "VISA",
          card_last_four: "1111",
          vault_id: "token-1",
          status: "active",
          status_reason: null,
          next_charge_at: "2027-02-24T10:00:00Z",
          ...gift,
        },
      ],
      fiat_subscription_charges: [
        {
          id: CHARGE_ID,
          subscription_id: GIFT_ID,
          period: "2027-01",
          state: "claimed",
          attempts: 1,
          order_id: null,
          claimed_until: "2027-01-24T10:15:00Z",
          next_attempt_at: null,
          ...charge,
        },
      ],
      charity_profiles: [charity.page],
      profiles: [charity.account],
      ...options.tables,
    },
    rpc: {
      ...charity.rpc,
      start_monthly_capture: (args) => startCapture(db, args),
      record_paypal_monthly_charge: () => ({
        donation_id: "gift-1",
        created: true,
      }),
      fail_paypal_monthly_charge: ({ p_pause_reason: pauseReason }) =>
        pauseReason
          ? { outcome: "paused" }
          : { outcome: "retry", next_attempt_at: "2027-01-27T10:00:00Z" },
      ...options.rpc,
    },
  });
  return db;
}

/**
 * Collect emails instead of sending them
 * @returns The emails and the function that takes them
 */
export function collectEmails() {
  const emails: MonthlyEmail[] = [];
  return {
    emails,
    /** Keep one email */
    sendEmail: (email: MonthlyEmail): Promise<void> => {
      emails.push(email);
      return Promise.resolve();
    },
  };
}
