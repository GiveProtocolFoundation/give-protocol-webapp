/**
 * Supabase Edge Function: index-onchain-donations
 * @module index-onchain-donations
 * @description Records the gifts made through the donation contracts, so that
 * they appear in donor history and charity totals. Runs every ten minutes
 * through pg_cron. It only reads the networks: it holds no key and sends
 * nothing to them.
 *
 * Accepts x-cron-secret equal to CRON_SHARED_SECRET, or the service-role key as
 * a bearer token for a manual run.
 *
 * The contracts to read are rows of onchain_contracts. Public network addresses
 * are used unless DESIGNATION_RPC_URL_<chainId> is set.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { isScheduledCall } from "../_shared/cron-auth.ts";
import {
  type FunctionContext,
  getContext,
  runInBackground,
} from "../_shared/function-context.ts";
import { openChain } from "./chain.ts";
import {
  describeError,
  indexContract,
  type IndexedContract,
  priceGifts,
} from "./handler.ts";
import { indexRpcUrls } from "./networks.ts";

/** Start no reading after this, and no pricing after the second */
const READ_LIMIT_MS = 75_000;
const PRICE_LIMIT_MS = 105_000;

/**
 * Network addresses for a chain
 * @param chainId - Chain ID
 * @returns RPC URLs, best first
 */
const rpcUrls = (chainId: number): readonly string[] =>
  indexRpcUrls(chainId, (name) => Deno.env.get(name));

/**
 * Read one contract. One network's failure must not end the others' runs.
 * @param context - Database access
 * @param contract - Contract to read
 * @param deadline - Time after which no request starts
 * @returns Chain and result
 */
async function readContract(
  context: FunctionContext,
  contract: IndexedContract,
  deadline: number,
) {
  const { chain_id: chain, address, version } = contract;
  try {
    const result = await indexContract(
      context.supabase,
      contract,
      () => openChain(rpcUrls(chain), chain, { address, version }),
      () => Date.now() < deadline,
    );
    return { chain, version, ...(result ?? { busy: true }) };
  } catch (error) {
    console.error(`Chain ${chain} not read:`, describeError(error));
    return { chain, version, failed: true };
  }
}

/**
 * Read every contract, price what is new and publish what is complete
 * @param context - Database access
 * @returns Summary for the log
 */
async function run(context: FunctionContext) {
  const started = Date.now();
  const { data, error } = await context.supabase
    .from("onchain_contracts")
    .select("chain_id, address, version, is_test")
    .eq("enabled", true);
  if (error) throw new Error(error.message);
  const contracts = (data ?? []) as IndexedContract[];

  const networks = await Promise.all(
    contracts.map((c) => readContract(context, c, started + READ_LIMIT_MS)),
  );
  const mainChains = new Set(
    contracts.filter((c) => !c.is_test).map((c) => c.chain_id),
  );
  const priced = await priceGifts(
    context.supabase,
    [...mainChains],
    (chainId) => openChain(rpcUrls(chainId), chainId),
    () => Date.now() < started + PRICE_LIMIT_MS,
  );
  const published = await context.supabase.rpc("publish_onchain_donations");
  if (published.error) throw new Error(published.error.message);
  return { networks, priced, published: published.data };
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
    const work = run(context);
    // The scheduler hangs up after a few seconds; the reading must go on.
    runInBackground(work);
    const summary = await work;
    console.log("Crypto gifts read:", JSON.stringify(summary));
    return Response.json(summary);
  } catch (error) {
    console.error("Crypto gift run failed:", (error as Error).message);
    return Response.json({ error: "Run failed" }, { status: 500 });
  }
});
