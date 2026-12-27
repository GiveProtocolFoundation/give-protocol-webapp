import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createFakeDatabase } from "../_shared/testing/fake-supabase.ts";
import { buildReminderEmail, runReminders, type ReminderEmail } from "./handler.ts";

type FakeUser = { id: string; email?: string };

/**
 * A user as the fake auth admin returns it
 * @param id - User id
 * @param email - Sign-in email
 * @param confirmed - Whether the email is confirmed
 * @returns The user
 */
function user(id: string, email: string, confirmed = true): FakeUser {
  return { id, email, email_confirmed_at: confirmed ? "2026-01-01T00:00:00Z" : null } as FakeUser;
}

Deno.test("sends content-free reminders and marks each donor", async () => {
  const users: Record<string, FakeUser> = {
    a: user("u-email", "donor@example.com"),
    b: user("u-wallet", "0xabc@wallet.giveprotocol.io"),
    c: user("u-unconfirmed", "new@example.com", false),
  };
  const db = createFakeDatabase({
    users,
    tables: {
      donor_vaults: [
        { user_id: "u-email", backup_reminder_sent_at: null },
        { user_id: "u-wallet", backup_reminder_sent_at: null },
        { user_id: "u-unconfirmed", backup_reminder_sent_at: null },
      ],
    },
    rpc: {
      private_giving_reminder_candidates: () => [
        { user_id: "u-email", locale: "es", kind: "first" },
        { user_id: "u-wallet", locale: null, kind: "yearly" },
        { user_id: "u-unconfirmed", locale: null, kind: "first" },
      ],
    },
  });
  const sent: ReminderEmail[] = [];
  const run = await runReminders(db.client, async (email) => {
    sent.push(email);
  });

  assertEquals(run, { candidates: 3, sent: 1, skippedNoEmail: 2, failed: 0 });
  assertEquals(sent.map((e) => e.to), ["donor@example.com"]);
  assert(sent[0].subject.startsWith("Es hora"));
  for (const row of db.tables.donor_vaults) {
    assert(row.backup_reminder_sent_at, `marked ${row.user_id}`);
  }
});

Deno.test("leaves a donor unmarked when sending fails, so the next run retries", async () => {
  const users: Record<string, FakeUser> = { a: user("u1", "donor@example.com") };
  const db = createFakeDatabase({
    users,
    tables: { donor_vaults: [{ user_id: "u1", backup_reminder_sent_at: null }] },
    rpc: {
      private_giving_reminder_candidates: () => [{ user_id: "u1", locale: "en", kind: "yearly" }],
    },
  });
  const run = await runReminders(db.client, () => Promise.reject(new Error("down")));
  assertEquals(run.failed, 1);
  assertEquals(db.tables.donor_vaults[0].backup_reminder_sent_at, null);
});

Deno.test("the email names no record, charity, amount or count", () => {
  const email = buildReminderEmail("donor@example.com", "ar", "yearly");
  assert(email.html.includes('dir="rtl"'));
  assert(!/\$|\d+\s*(records|gifts)/i.test(email.text));
});
