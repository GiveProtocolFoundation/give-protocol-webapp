/**
 * Run with: deno test supabase/functions/scheduled-gift-payouts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createFakeDatabase } from "../_shared/testing/fake-supabase.ts";
import {
  type GiftContract,
  payDueGifts,
  PayoutError,
  runNetwork,
  type Schedule,
} from "./handler.ts";

const NOW = 1_800_000_000;
const TOKEN = "0xAAAA";

/**
 * Build a gift that is due
 * @param changes - Fields to change
 * @returns Gift
 */
function gift(changes: Partial<Schedule> = {}): Schedule {
  return {
    charity: "0xCharity",
    token: TOKEN,
    monthsRemaining: 3,
    nextPaymentAt: NOW,
    active: true,
    ...changes,
  };
}

/**
 * Run the job once
 * @param schedules - Gifts in the contract
 * @param answers - Contract answers to change
 * @param hasTime - Whether there is time left
 * @returns Result and the ids that were paid
 */
async function run(
  schedules: Schedule[],
  answers: Partial<GiftContract> = {},
  hasTime: () => boolean = () => true,
) {
  const attempted: number[] = [];
  const contract: GiftContract = {
    isPaused: () => Promise.resolve(false),
    hasPendingTransaction: () => Promise.resolve(false),
    scheduleCount: () => Promise.resolve(schedules.length),
    readSchedule: (id) => Promise.resolve(schedules[id]),
    now: () => Promise.resolve(NOW),
    isApprovedCharity: () => Promise.resolve(true),
    ...answers,
    pay: (id) => {
      attempted.push(id);
      return answers.pay?.(id) ?? Promise.resolve();
    },
  };
  const result = await payDueGifts(contract, ["0xaaaa"], hasTime);
  return { ...result, attempted };
}

Deno.test("pays only gifts that are due", async () => {
  const { paid, attempted, problems } = await run([
    gift({ nextPaymentAt: NOW + 1 }),
    gift(),
    gift({ active: false }),
    gift({ monthsRemaining: 0 }),
  ]);
  assertEquals([paid, attempted, problems], [1, [1], []]);
});

Deno.test("reads every gift, also past the first batch", async () => {
  const { attempted } = await run(
    Array.from({ length: 23 }, (_unused, id) =>
      gift({ nextPaymentAt: id % 11 === 0 ? NOW : NOW + 1 }),
    ),
  );
  assertEquals(attempted, [0, 11, 22]);
});

Deno.test("a gift several months late is paid one month per run", async () => {
  const { attempted } = await run([gift({ nextPaymentAt: NOW - 9_000_000 })]);
  assertEquals(attempted, [0]);
});

Deno.test("a failed payment does not hold up the others", async () => {
  const { paid, attempted, problems } = await run([gift(), gift()], {
    pay: (id) =>
      id === 0 ? Promise.reject(new PayoutError("Refused")) : Promise.resolve(),
  });
  assertEquals([paid, attempted], [1, [0, 1]]);
  assertEquals(problems, [{ subject: "gift 0", problem: "Refused" }]);
});

Deno.test("stops when the wallet cannot pay the network fee", async () => {
  const { paid, attempted, problems } = await run([gift(), gift()], {
    pay: () => Promise.reject(new PayoutError("No funds", true)),
  });
  assertEquals([paid, attempted], [0, [0]]);
  assertEquals(problems, [{ subject: "network", problem: "No funds" }]);
});

Deno.test("does not pay a charity that lost its approval", async () => {
  const { attempted, problems } = await run(
    [gift({ charity: "0xRemoved" }), gift()],
    { isApprovedCharity: (charity) => Promise.resolve(charity !== "0xRemoved") },
  );
  assertEquals(attempted, [1]);
  assertEquals(problems[0].subject, "gift 0");
});

Deno.test("does not pay tokens the form does not offer", async () => {
  const { attempted, problems } = await run([gift({ token: "0xBAD" }), gift()]);
  assertEquals(attempted, [1]);
  assertEquals(problems[0].subject, "unlisted tokens");
});

Deno.test("reports a paused contract only when a gift is due", async () => {
  const paused = { isPaused: () => Promise.resolve(true) };
  const due = await run([gift()], paused);
  assertEquals([due.attempted, due.problems[0].subject], [[], "network"]);
  const idle = await run([gift({ nextPaymentAt: NOW + 1 })], paused);
  assertEquals(idle.problems, []);
});

Deno.test("sends nothing while an earlier payment is waiting", async () => {
  const { attempted, problems } = await run([gift()], {
    hasPendingTransaction: () => Promise.resolve(true),
  });
  assertEquals([attempted, problems[0].subject], [[], "network"]);
});

Deno.test("leaves the rest for the next run when time is up", async () => {
  let checks = 0;
  const { attempted, problems } = await run([gift(), gift()], {}, () => {
    checks += 1;
    return checks === 1;
  });
  assertEquals([attempted, problems], [[0], []]);
});

Deno.test("reports a network that cannot be read, without its details", async () => {
  const { paid, problems } = await run([gift()], {
    scheduleCount: () => Promise.reject(new Error("https://rpc/secret-key")),
  });
  assertEquals(paid, 0);
  assertEquals(problems, [
    { subject: "network", problem: "The network could not be read" },
  ]);
});

/**
 * Run a network whose contract cannot be opened
 * @param isFree - Whether no other run is busy
 * @returns Result, database calls and how often the contract was opened
 */
async function runBroken(isFree: boolean) {
  let opened = 0;
  const db = createFakeDatabase({
    rpc: {
      start_scheduled_payout_run: () => isFree,
      finish_scheduled_payout_run: () => null,
    },
  });
  const result = await runNetwork(
    db.client,
    "Base",
    () => {
      opened += 1;
      throw new Error("invalid value 0xsecret");
    },
    [],
    () => true,
  );
  return { result, opened, calls: db.rpcCalls };
}

Deno.test("reports a wrong wallet key without showing it", async () => {
  const { calls } = await runBroken(true);
  assertEquals(calls[1], {
    name: "finish_scheduled_payout_run",
    args: {
      p_network: "Base",
      p_problems: [
        {
          subject: "network",
          problem: "The payout wallet key or network address is not valid",
        },
      ],
    },
  });
});

Deno.test("does nothing while another run is busy", async () => {
  const { result, opened, calls } = await runBroken(false);
  assertEquals([result, opened, calls.length], [null, 0, 1]);
});
