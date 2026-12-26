/**
 * One step of loading the IRS charity lists: continues the running download
 * from where the last call stopped.
 * @module teos-refresh/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { readLines, unzipFirstFile } from "./irs-file.ts";

/** Pages: https://www.irs.gov/charities-non-profits/tax-exempt-organization-search-bulk-data-downloads */
export const IRS_FILES = {
  pub78: "https://apps.irs.gov/pub/epostcard/data-download-pub78.zip",
  revocations:
    "https://apps.irs.gov/pub/epostcard/data-download-revocation.zip",
} as const;

type Stage = keyof typeof IRS_FILES;

/** Row returned by the database function teos_refresh_claim */
interface Claim {
  run_id: string;
  run_stage: Stage;
  run_offset: number;
  run_pub78_version: string | null;
  run_revoc_version: string | null;
  last_pub78_version: string | null;
  last_revoc_version: string | null;
}

export interface StepOptions {
  supabase: SupabaseClient;
  fetchFile: typeof fetch;
  /** Size of the pieces sent to the database */
  chunkBytes: number;
  /** Stop after sending this much; the next call continues */
  maxBytes: number;
}

/**
 * Call a database function
 * @param supabase - Service-role client
 * @param name - Function name
 * @param args - Its arguments
 * @returns Its result
 * @throws When the call fails
 */
async function callDatabase(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

/**
 * Request an IRS file
 * @param fetchFile - Fetch function
 * @param stage - Which file
 * @param method - HEAD to look only at its version
 * @returns Successful response
 * @throws When the IRS answers with an error
 */
async function requestFile(
  fetchFile: typeof fetch,
  stage: Stage,
  method: "GET" | "HEAD",
): Promise<Response> {
  const response = await fetchFile(IRS_FILES[stage], {
    method,
    headers: { "User-Agent": "GiveProtocol-teos-refresh/1.0" },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`IRS ${stage} file: HTTP ${response.status}`);
  }
  return response;
}

/**
 * Tell one release of a file from the next
 * @param response - Response for the file
 * @returns Version text
 * @throws When the IRS sent nothing that identifies the release
 */
function versionOf(response: Response): string {
  const version =
    response.headers.get("last-modified") ?? response.headers.get("etag");
  if (!version) throw new Error("The IRS sent no file date");
  return version;
}

/**
 * Compare the files on the IRS site with what this run and the last one read
 * @param options - Step options
 * @param claim - Run being worked on
 * @returns True when the run is finished because nothing changed
 */
async function startDownload(
  { supabase, fetchFile }: StepOptions,
  claim: Claim,
): Promise<boolean> {
  const pub78 = versionOf(await requestFile(fetchFile, "pub78", "HEAD"));
  const revoc = versionOf(await requestFile(fetchFile, "revocations", "HEAD"));
  const isUnchanged =
    pub78 === claim.last_pub78_version && revoc === claim.last_revoc_version;
  await callDatabase(
    supabase,
    isUnchanged ? "teos_refresh_unchanged" : "teos_refresh_begin",
    { p_run: claim.run_id, p_pub78_version: pub78, p_revoc_version: revoc },
  );
  claim.run_pub78_version = pub78;
  claim.run_revoc_version = revoc;
  return isUnchanged;
}

/**
 * Send the next part of the current file to the database
 * @param options - Step options
 * @param claim - Run being worked on
 */
async function loadPart(options: StepOptions, claim: Claim): Promise<void> {
  const { supabase, fetchFile, chunkBytes, maxBytes } = options;
  const stage = claim.run_stage;
  const response = await requestFile(fetchFile, stage, "GET");
  const expected =
    stage === "pub78" ? claim.run_pub78_version : claim.run_revoc_version;
  if (versionOf(response) !== expected || !response.body) {
    await response.body?.cancel();
    // Offset 0 of the first file makes the next call compare versions again.
    await callDatabase(supabase, "teos_refresh_begin", {
      p_run: claim.run_id,
      p_pub78_version: null,
      p_revoc_version: null,
    });
    throw new Error(`The IRS replaced the ${stage} file during the download`);
  }
  let offset = claim.run_offset;
  const lines = readLines(unzipFirstFile(response.body), offset, chunkBytes);
  for await (const chunk of lines) {
    const isAccepted = await callDatabase(supabase, "teos_refresh_append", {
      p_run: claim.run_id,
      p_stage: stage,
      p_offset: offset,
      p_next_offset: chunk.nextOffset,
      p_chunk: chunk.text,
      p_is_last: chunk.isLast,
    });
    offset = chunk.nextOffset;
    if (isAccepted !== true || offset - claim.run_offset >= maxBytes) return;
  }
}

/**
 * Continue the running refresh, if there is one that no other call works on
 * @param options - Step options
 */
export async function runStep(options: StepOptions): Promise<void> {
  const { supabase } = options;
  const [claim] = (await callDatabase(
    supabase,
    "teos_refresh_claim",
  )) as Claim[];
  if (!claim) return;
  let problem: string | null = null;
  try {
    const isStart = claim.run_stage === "pub78" && claim.run_offset === 0;
    if (isStart && (await startDownload(options, claim))) return;
    await loadPart(options, claim);
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
    console.error("TEOS refresh step failed:", problem);
  }
  await callDatabase(supabase, "teos_refresh_release", {
    p_run: claim.run_id,
    p_error: problem,
  });
}
