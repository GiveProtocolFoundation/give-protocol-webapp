/**
 * Cloudflare Email Worker entrypoint for Give Protocol receipt forwarding.
 * Bound to Email Routing on the `in.giveprotocol.net` subdomain.
 * @module workers/receipt-inbox/index
 */

import {
  DEFAULT_MAX_ACCOUNT_BYTES,
  DEFAULT_MAX_EMAIL_BYTES,
  handleIncomingEmail,
  INBOX_BUCKET,
  type CommitInboxOutcome,
  type IncomingEmailMessage,
  type ResolvedAlias,
} from "./handler";

interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  RECEIPT_DOMAIN: string;
  MAX_EMAIL_BYTES?: string;
  MAX_ACCOUNT_BYTES?: string;
}

/**
 * Build Supabase auth headers supporting both new `sb_secret_...` API keys
 * (sent via `apikey` only) and legacy JWT `service_role` keys.
 * @param key - Supabase secret key or legacy service role JWT
 * @returns Request headers for REST and Storage APIs
 */
function supabaseAuthHeaders(key: string): Record<string, string> {
  if (key.startsWith("sb_secret_")) {
    return { apikey: key };
  }
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
  };
}

/**
 * Call Supabase REST RPC to resolve an enabled alias and donor public key
 * @param env - Worker secrets and vars
 * @param alias - Normalized lowercase alias
 * @returns Resolved alias metadata or null
 */
async function resolveAlias(
  env: Env,
  alias: string,
): Promise<ResolvedAlias | null> {
  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/rpc/resolve_receipt_alias`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...supabaseAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
      },
      body: JSON.stringify({ p_alias: alias }),
    },
  );
  if (!response.ok) {
    throw new Error(`Alias lookup failed (${response.status})`);
  }
  const rows = (await response.json()) as ResolvedAlias[];
  return rows[0] ?? null;
}

/**
 * Upload HPKE-encrypted raw email bytes to the private receipt-inbox bucket
 * @param env - Worker secrets and vars
 * @param storagePath - Object path (<user_id>/<message_id>.bin)
 * @param ciphertext - Encrypted email bytes
 */
async function uploadEncrypted(
  env: Env,
  storagePath: string,
  ciphertext: Uint8Array,
): Promise<void> {
  const response = await fetch(
    `${env.SUPABASE_URL}/storage/v1/object/${INBOX_BUCKET}/${storagePath}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        ...supabaseAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
        "x-upsert": "false",
      },
      body: ciphertext,
    },
  );
  if (!response.ok) {
    throw new Error(`Inbox upload failed (${response.status})`);
  }
}

/**
 * Atomically validate quota under lock and insert the receipt_inbox row
 * @param env - Worker secrets and vars
 * @param item - Inbox item metadata and account cap
 * @returns Commit outcome ("inserted" | "quota" | "unavailable")
 */
async function commitInboxItem(
  env: Env,
  item: {
    alias: string;
    id: string;
    key_version: number;
    storage_path: string;
    size_bytes: number;
    max_account_bytes: number;
  },
): Promise<CommitInboxOutcome> {
  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/rpc/create_receipt_inbox_item`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...supabaseAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
      },
      body: JSON.stringify({
        p_alias: item.alias,
        p_id: item.id,
        p_key_version: item.key_version,
        p_storage_path: item.storage_path,
        p_size_bytes: item.size_bytes,
        p_max_account_bytes: item.max_account_bytes,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`Inbox metadata commit failed (${response.status})`);
  }
  const outcome = (await response.json()) as string;
  if (
    outcome === "inserted" ||
    outcome === "quota" ||
    outcome === "unavailable"
  ) {
    return outcome;
  }
  throw new Error("Unexpected inbox commit outcome");
}

/**
 * Best-effort cleanup of an uploaded encrypted blob if metadata insert fails
 * @param env - Worker secrets and vars
 * @param storagePath - Object path (<user_id>/<message_id>.bin)
 */
async function deleteEncrypted(env: Env, storagePath: string): Promise<void> {
  await fetch(
    `${env.SUPABASE_URL}/storage/v1/object/${INBOX_BUCKET}/${storagePath}`,
    {
      method: "DELETE",
      headers: supabaseAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
    },
  );
}

export default {
  async email(message: IncomingEmailMessage, env: Env): Promise<void> {
    await handleIncomingEmail(message, {
      receiptDomain: env.RECEIPT_DOMAIN || "in.giveprotocol.net",
      maxEmailBytes: env.MAX_EMAIL_BYTES
        ? Number(env.MAX_EMAIL_BYTES)
        : DEFAULT_MAX_EMAIL_BYTES,
      maxAccountBytes: env.MAX_ACCOUNT_BYTES
        ? Number(env.MAX_ACCOUNT_BYTES)
        : DEFAULT_MAX_ACCOUNT_BYTES,
      resolveAlias: (alias) => resolveAlias(env, alias),
      uploadEncrypted: (path, bytes) => uploadEncrypted(env, path, bytes),
      deleteEncrypted: (path) => deleteEncrypted(env, path),
      commitInboxItem: (item) => commitInboxItem(env, item),
    });
  },
};
