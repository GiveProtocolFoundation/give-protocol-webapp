/**
 * Makes a file with everything we store about a person, and links to it.
 * @module privacy-export/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EXPORT_BUCKET, EXPORT_TIMEOUT_MS } from "../_shared/export-files.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";

const HOUR_MS = 60 * 60 * 1000;
const LINK_HOURS = 24;
const FILE_NAME = "give-protocol-data-export.json";

interface ExportRow {
  id: string;
  status: string;
  storage_path: string | null;
  expires_at: string | null;
  requested_at: string;
  completed_at: string | null;
}

/**
 * Whether an export is still being made
 * @param row - Export request
 * @param now - Current time in milliseconds
 * @returns False when it has ended or was cut off
 */
function isBeingMade(row: ExportRow, now: number): boolean {
  const isOpen = row.status === "pending" || row.status === "processing";
  return isOpen && Date.parse(row.requested_at) > now - EXPORT_TIMEOUT_MS;
}

/**
 * Whether an earlier export means the person has to wait. One that failed, that
 * was cut off or whose link has expired left them without a file, so it doesn't.
 * @param row - Earlier export
 * @param now - Current time in milliseconds
 * @returns True when it counts towards the limit
 */
function countsTowardsLimit(row: ExportRow, now: number): boolean {
  if (row.status === "ready") {
    return row.expires_at !== null && Date.parse(row.expires_at) > now;
  }
  return isBeingMade(row, now);
}

/**
 * Find an earlier export that is still available or being made
 * @param supabase - Service-role client
 * @param userId - Person asking
 * @returns That export, or null when they may ask for a new one
 * @throws Error when earlier exports cannot be read
 */
async function findBlockingExport(
  supabase: SupabaseClient,
  userId: string,
): Promise<ExportRow | null> {
  const { data, error } = await supabase
    .from("export_requests")
    .select("*")
    .eq("user_id", userId)
    .in("status", ["pending", "processing", "ready"]);
  if (error) throw new Error(`Could not read exports: ${error.message}`);
  const now = Date.now();
  const rows = (data ?? []) as ExportRow[];
  return rows.find((row) => countsTowardsLimit(row, now)) ?? null;
}

/**
 * Create a link that downloads a file
 * @param supabase - Service-role client
 * @param path - File in the export bucket
 * @param expiresAt - When the link stops working, in milliseconds
 * @returns Signed link
 * @throws Error when storage refuses
 */
async function createLink(
  supabase: SupabaseClient,
  path: string,
  expiresAt: number,
): Promise<string> {
  const seconds = Math.max(1, Math.floor((expiresAt - Date.now()) / 1000));
  const { data, error } = await supabase.storage
    .from(EXPORT_BUCKET)
    .createSignedUrl(path, seconds, { download: FILE_NAME });
  if (error || !data) {
    throw new Error(`Could not create a link: ${error?.message}`);
  }
  return data.signedUrl;
}

/**
 * Make encrypted fields readable. Some volunteer applications keep a field only
 * as `<name>_encrypted`; the file shows it as `<name>`.
 * @param supabase - Service-role client
 * @param record - Row to export
 * @returns The row without encrypted fields and search digests
 * @throws Error when a field cannot be decrypted
 */
async function decryptFields(
  supabase: SupabaseClient,
  record: JsonBody,
): Promise<JsonBody> {
  const readable: JsonBody = {};
  for (const [name, value] of Object.entries(record)) {
    const field = name.replace(/_encrypted$/, "");
    if (name.endsWith("_hmac")) continue;
    if (field === name) {
      readable[name] = value;
    } else if (value && !record[field]) {
      const { data, error } = await supabase.functions.invoke("pii-crypto", {
        body: { operation: "decrypt", value, field },
      });
      if (error) throw new Error(`Could not decrypt ${field}`);
      readable[field] = data.plaintext;
    }
  }
  return readable;
}

/**
 * Make a profile readable. Its contact details are kept as one encrypted text.
 * @param supabase - Service-role client
 * @param profile - Row of profiles, or null when there is none
 * @returns The profile with its contact details under `pii`
 * @throws Error when they cannot be decrypted
 */
async function decryptProfile(
  supabase: SupabaseClient,
  profile: JsonBody | null,
): Promise<JsonBody | null> {
  if (!profile) return null;
  const readable = await decryptFields(supabase, profile);
  if (typeof readable.pii === "string") readable.pii = JSON.parse(readable.pii);
  return readable;
}

/**
 * Collect everything we store about a person
 * @param supabase - Service-role client
 * @param userId - Person asking
 * @returns Content of the file
 * @throws Error when a part cannot be read, so that no file is incomplete
 */
async function collectData(
  supabase: SupabaseClient,
  userId: string,
): Promise<JsonBody> {
  const { data, error } = await supabase.rpc("export_account", {
    p_user_id: userId,
  });
  if (error) throw new Error(`Could not collect the data: ${error.message}`);
  const applications: JsonBody[] = data.volunteer_applications ?? [];
  return {
    ...data,
    profile: await decryptProfile(supabase, data.profile ?? null),
    volunteer_applications: await Promise.all(
      applications.map((application) => decryptFields(supabase, application)),
    ),
  };
}

/**
 * Collect the data, store the file and link to it
 * @param supabase - Service-role client
 * @param userId - Person asking
 * @param requestId - Their export request
 * @returns Response body
 * @throws Error when a step fails
 */
async function makeFile(
  supabase: SupabaseClient,
  userId: string,
  requestId: string,
): Promise<JsonBody> {
  const content = await collectData(supabase, userId);
  const path = `${userId}/${requestId}/export.json`;
  const file = new Blob([JSON.stringify(content, null, 2)], {
    type: "application/json",
  });
  // Saved first, so that the nightly clean-up and a deletion find the file even
  // if this run is cut off.
  const expiresAt = Date.now() + LINK_HOURS * HOUR_MS;
  const expiry = new Date(expiresAt).toISOString();
  const { error: pathError } = await supabase
    .from("export_requests")
    .update({ storage_path: path, expires_at: expiry })
    .eq("id", requestId);
  if (pathError) throw new Error(`Could not save: ${pathError.message}`);

  // Not cached, so that a deleted file is gone within about a minute
  const { error: uploadError } = await supabase.storage
    .from(EXPORT_BUCKET)
    .upload(path, file, { contentType: "application/json", cacheControl: "0" });
  if (uploadError) {
    throw new Error(`Could not store the file: ${uploadError.message}`);
  }
  const link = await createLink(supabase, path, expiresAt);

  const { error } = await supabase
    .from("export_requests")
    .update({ status: "ready", completed_at: new Date().toISOString() })
    .eq("id", requestId);
  if (error) throw new Error(`Could not finish: ${error.message}`);

  return {
    request_id: requestId,
    status: "ready",
    download_url: link,
    expires_at: expiry,
  };
}

/**
 * Make an export for a person
 * @param supabase - Service-role client
 * @param userId - Person asking
 * @returns Status and body of the response
 * @throws HttpError when the export could not be made
 */
export async function createExport(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ status: number; body: JsonBody }> {
  const blocking = await findBlockingExport(supabase, userId);
  if (blocking) {
    return {
      status: 429,
      body: {
        error: "You already have an export. You can ask for a new one later.",
        next_allowed_at:
          blocking.expires_at ??
          new Date(
            Date.parse(blocking.requested_at) + EXPORT_TIMEOUT_MS,
          ).toISOString(),
        existing_request_id: blocking.id,
      },
    };
  }

  const { data, error } = await supabase
    .from("export_requests")
    .insert({ user_id: userId, status: "processing" })
    .select("id")
    .single();
  if (error || !data) {
    throw new Error(`Could not start the export: ${error?.message}`);
  }

  try {
    return { status: 202, body: await makeFile(supabase, userId, data.id) };
  } catch (failure) {
    const message =
      failure instanceof Error ? failure.message : String(failure);
    console.error(`Export ${data.id} failed: ${message}`);
    await supabase
      .from("export_requests")
      .update({ status: "failed", error_message: message })
      .eq("id", data.id);
    throw new HttpError(500, "We could not make your export. Try again later.");
  }
}

/**
 * Tell a person how their export stands, with a new link when it is ready
 * @param supabase - Service-role client
 * @param userId - Person asking
 * @param requestId - Their export request
 * @returns Response body
 * @throws HttpError 404 when the request is not theirs
 */
export async function getExport(
  supabase: SupabaseClient,
  userId: string,
  requestId: string,
): Promise<JsonBody> {
  const { data } = await supabase
    .from("export_requests")
    .select("*")
    .eq("id", requestId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) throw new HttpError(404, "Export request not found");

  const row = data as ExportRow;
  const answer: JsonBody = {
    request_id: row.id,
    status: row.status,
    requested_at: row.requested_at,
  };
  const wasCutOff =
    (row.status === "pending" || row.status === "processing") &&
    !isBeingMade(row, Date.now());
  if (wasCutOff) return { ...answer, status: "failed" };
  if (row.status !== "ready" || !row.storage_path || !row.expires_at) {
    return answer;
  }
  const expiresAt = Date.parse(row.expires_at);
  if (expiresAt <= Date.now()) return { ...answer, status: "expired" };
  return {
    ...answer,
    download_url: await createLink(supabase, row.storage_path, expiresAt),
    expires_at: row.expires_at,
    completed_at: row.completed_at,
  };
}
