/**
 * Pays the scheduled crypto gifts that are due.
 *
 * The contract sends each monthly payment straight to the charity and only the
 * platform fee to the Foundation's treasury. This job starts the payments; it
 * never holds, receives or redirects any of the money.
 * @module scheduled-gift-payouts/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/** One donor's gift, as stored in the contract */
export interface Schedule {
  charity: string;
  token: string;
  monthsRemaining: number;
  /** Unix time in seconds */
  nextPaymentAt: number;
  active: boolean;
}

/** What the job needs from one chain's contract */
export interface GiftContract {
  isPaused(): Promise<boolean>;
  /** Whether an earlier transaction from our wallet is still waiting */
  hasPendingTransaction(): Promise<boolean>;
  scheduleCount(): Promise<number>;
  readSchedule(id: number): Promise<Schedule>;
  /** Time of the latest block, in seconds */
  now(): Promise<number>;
  isApprovedCharity(charity: string): Promise<boolean>;
  /**
   * Pay one month of a gift
   * @throws PayoutError when nothing was paid, or it is not known yet
   */
  pay(id: number): Promise<void>;
}

/** Why a payment was not made */
export class PayoutError extends Error {
  /** Whether later payments on this chain would fail too */
  readonly stopsChain: boolean;

  /**
   * @param message - Shown to administrators
   * @param stopsChain - Whether to stop paying on this chain
   */
  constructor(message: string, stopsChain = false) {
    super(message);
    this.name = "PayoutError";
    this.stopsChain = stopsChain;
  }
}

export interface PayoutProblem {
  /** "network", "unlisted tokens" or "gift <id>" */
  subject: string;
  problem: string;
}

export interface ChainResult {
  paid: number;
  problems: PayoutProblem[];
}

/** Gifts read at the same time, to stay under public RPC limits */
const READ_BATCH = 10;

const NETWORK = "network";

/**
 * Text for a failure
 * @param error - What was thrown
 * @returns One line for administrators
 */
function describe(error: unknown): string {
  if (error instanceof PayoutError) return error.message;
  console.error("Scheduled gift payout error:", error);
  return "The network could not be read";
}

/**
 * Find the gifts with a payment due
 * @param contract - Chain contract
 * @returns Ids and gifts
 */
async function findDue(
  contract: GiftContract,
): Promise<Array<{ id: number; schedule: Schedule }>> {
  const [count, now] = await Promise.all([
    contract.scheduleCount(),
    contract.now(),
  ]);
  const due: Array<{ id: number; schedule: Schedule }> = [];
  for (let start = 0; start < count; start += READ_BATCH) {
    const size = Math.min(READ_BATCH, count - start);
    const ids = Array.from({ length: size }, (_unused, offset) => start + offset);
    const schedules = await Promise.all(
      ids.map((id) => contract.readSchedule(id)),
    );
    schedules.forEach((schedule, offset) => {
      const isDue =
        schedule.active &&
        schedule.monthsRemaining > 0 &&
        schedule.nextPaymentAt <= now;
      if (isDue) due.push({ id: ids[offset], schedule });
    });
  }
  return due;
}

/**
 * Pay one month of every due gift on a chain. Each gift has its own
 * transaction, so one that fails does not hold up the others. A gift that is
 * several months late catches up one month per run.
 * @param contract - Chain contract
 * @param tokens - Tokens we pay out
 * @param hasTime - Whether there is time left to start another payment
 * @returns Payments made, and what needs a person
 */
export async function payDueGifts(
  contract: GiftContract,
  tokens: readonly string[],
  hasTime: () => boolean,
): Promise<ChainResult> {
  const result: ChainResult = { paid: 0, problems: [] };
  try {
    const due = await findDue(contract);
    if (due.length === 0) return result;

    if (await contract.isPaused()) {
      throw new PayoutError("Payouts are due but the contract is paused");
    }
    if (await contract.hasPendingTransaction()) {
      throw new PayoutError("An earlier payout is still waiting to be confirmed");
    }

    const allowed = new Set(tokens.map((token) => token.toLowerCase()));
    const listed = due.filter(({ schedule }) =>
      allowed.has(schedule.token.toLowerCase()),
    );
    const unlisted = due.length - listed.length;
    if (unlisted > 0) {
      result.problems.push({
        subject: "unlisted tokens",
        problem: `${unlisted} due gift(s) use a token we do not offer and were not paid`,
      });
    }

    for (const { id, schedule } of listed) {
      if (!hasTime()) break;
      if (!(await contract.isApprovedCharity(schedule.charity))) {
        result.problems.push({
          subject: `gift ${id}`,
          problem: "The charity is no longer approved, so it was not paid",
        });
        continue;
      }
      try {
        await contract.pay(id);
        result.paid += 1;
      } catch (error) {
        if (error instanceof PayoutError && error.stopsChain) throw error;
        result.problems.push({ subject: `gift ${id}`, problem: describe(error) });
      }
    }
  } catch (error) {
    result.problems.push({ subject: NETWORK, problem: describe(error) });
  }
  return result;
}

/**
 * Connect to a network's contract and pay its due gifts
 * @param connect - Opens the network's contract
 * @param tokens - Tokens we pay out
 * @param hasTime - Whether there is time left to start another payment
 * @returns Payments made, and what needs a person
 */
async function connectAndPay(
  connect: () => GiftContract,
  tokens: readonly string[],
  hasTime: () => boolean,
): Promise<ChainResult> {
  let contract: GiftContract | null = null;
  try {
    contract = connect();
  } catch {
    // Not logged: the error text can hold a mistyped private key.
    const problem = "The payout wallet key or network address is not valid";
    return { paid: 0, problems: [{ subject: NETWORK, problem }] };
  }
  return await payDueGifts(contract, tokens, hasTime);
}

/**
 * Pay a network's due gifts, unless another run is already doing so, and store
 * what needs a person
 * @param db - Database with the service role
 * @param network - Network name
 * @param connect - Opens the network's contract
 * @param tokens - Tokens we pay out
 * @param hasTime - Whether there is time left to start another payment
 * @returns The result, or null when another run is busy
 * @throws When the run could not be registered; nothing was paid
 */
export async function runNetwork(
  db: SupabaseClient,
  network: string,
  connect: () => GiftContract,
  tokens: readonly string[],
  hasTime: () => boolean,
): Promise<ChainResult | null> {
  const started = await db.rpc("start_scheduled_payout_run", {
    p_network: network,
  });
  if (started.error) throw new Error("Could not start the payout run");
  if (started.data !== true) return null;

  const result = await connectAndPay(connect, tokens, hasTime);
  const finished = await db.rpc("finish_scheduled_payout_run", {
    p_network: network,
    p_problems: result.problems,
  });
  if (finished.error) {
    console.error(`Could not store ${network} payout problems:`, finished.error);
  }
  return result;
}
