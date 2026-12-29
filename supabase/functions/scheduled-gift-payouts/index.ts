/**
 * Supabase Edge Function: scheduled-gift-payouts
 * @module scheduled-gift-payouts
 * @description Pays the scheduled crypto gifts that are due on every chain.
 * Runs hourly through pg_cron.
 *
 * Accepts x-cron-secret equal to CRON_SHARED_SECRET, or the service-role key as
 * a bearer token for a manual run.
 *
 * Does nothing until SCHEDULED_GIFT_PAYOUT_KEY is set: the private key of a
 * wallet that holds only a little of each network's coin for network fees.
 * Anyone may start a due payout, so that wallet needs no rights over the
 * contract and must not be an owner, treasury or charity wallet.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { isScheduledCall } from "../_shared/cron-auth.ts";
import { designationRpcUrl } from "../_shared/designation-chains.ts";
import {
  type FunctionContext,
  getContext,
  runInBackground,
} from "../_shared/function-context.ts";
import {
  SCHEDULED_GIFT_CHAINS,
  type ScheduledGiftChain,
} from "../_shared/scheduled-gift-chains.ts";
import { connectGiftContract } from "./contract.ts";
import { runNetwork } from "./handler.ts";

/** Start no payment after this; the last one can still take 45 seconds */
const TIME_LIMIT_MS = 90_000;

/**
 * Pay the due gifts on one chain
 * @param context - Database access
 * @param chain - Chain to pay on
 * @param privateKey - Wallet that pays the network fees
 * @returns Chain name and result
 */
async function payChain(
  context: FunctionContext,
  chain: ScheduledGiftChain,
  privateKey: string,
) {
  const deadline = Date.now() + TIME_LIMIT_MS;
  const rpcUrl =
    designationRpcUrl(chain.chainId, (name) => Deno.env.get(name)) ?? "";
  try {
    const result = await runNetwork(
      context.supabase,
      chain.name,
      () =>
        connectGiftContract(rpcUrl, chain.chainId, chain.contract, privateKey),
      chain.tokens,
      () => Date.now() < deadline,
    );
    return { network: chain.name, ...(result ?? { busy: true }) };
  } catch (error) {
    // One network's failure must not end the others' runs.
    console.error(`${chain.name} payout run failed:`, (error as Error).message);
    return { network: chain.name, failed: true };
  }
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const context = getContext();
    if (!isScheduledCall(req, context.serviceKey)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const privateKey = Deno.env.get("SCHEDULED_GIFT_PAYOUT_KEY");
    if (!privateKey) return Response.json({ enabled: false });

    const work = Promise.all(
      SCHEDULED_GIFT_CHAINS.map((chain) => payChain(context, chain, privateKey)),
    );
    // The scheduler hangs up after a few seconds; the payments must go on.
    runInBackground(work);
    const networks = await work;
    console.log("Scheduled gift payouts:", JSON.stringify(networks));
    return Response.json({ enabled: true, networks });
  } catch (error) {
    console.error("Scheduled gift payout run failed:", (error as Error).name);
    return Response.json({ error: "Run failed" }, { status: 500 });
  }
});
