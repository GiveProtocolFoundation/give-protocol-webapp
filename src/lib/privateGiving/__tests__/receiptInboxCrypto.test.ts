/**
 * @jest-environment node
 */
import { describe, it, expect, jest } from "@jest/globals";
import { webcrypto } from "node:crypto";
import {
  extractAlias,
  handleIncomingEmail,
  type IncomingEmailMessage,
  type ResolvedAlias,
} from "../../../../workers/receipt-inbox/src/handler";
import { createVaultKeys, openInboxEmail } from "../vaultCrypto";
import { generateRecoveryCode } from "../recoveryCode";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto });
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const MESSAGE_ID = "22222222-2222-4222-8222-222222222222";
const ALIAS = "abcd1234efgh5678";
const DOMAIN = "in.giveprotocol.net";

/**
 * Create a mock incoming email message with a ReadableStream body
 * @param body - Raw RFC 5322 email text
 * @param to - Recipient address
 * @param rawSizeOverride - Optional spoofed rawSize header
 * @returns Mock message and captured rejection reason
 */
function makeMessage(
  body: string,
  to = `${ALIAS}@${DOMAIN}`,
  rawSizeOverride?: number,
): { message: IncomingEmailMessage; getRejected: () => string | null } {
  const bytes = new TextEncoder().encode(body);
  let rejected: string | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return {
    message: {
      to,
      rawSize: rawSizeOverride ?? bytes.byteLength,
      raw: stream,
      setReject(reason) {
        rejected = reason;
      },
    },
    getRejected: () => rejected,
  };
}

describe("Cloudflare Email Worker & browser HPKE interoperability", () => {
  it("normalizes and validates aliases strictly for the configured domain", () => {
    expect(extractAlias(` ${ALIAS.toUpperCase()}@${DOMAIN} `, DOMAIN)).toBe(
      ALIAS,
    );
    expect(extractAlias(`${ALIAS}@giveprotocol.io`, DOMAIN)).toBeNull();
    expect(extractAlias(`short@${DOMAIN}`, DOMAIN)).toBeNull();
  });

  it("encrypts raw email bytes that open cleanly in the browser and rejects moved ciphertext", async () => {
    const keys = await createVaultKeys(generateRecoveryCode(), USER_ID, 1000);
    const rawEmail =
      "From: Charity <receipts@charity.org>\r\nSubject: Thank you\r\n\r\nDonation: $50.00";
    let uploadedPath = "";
    let uploadedBytes: Uint8Array | null = null;
    const committedItems: Array<Record<string, unknown>> = [];

    const { message, getRejected } = makeMessage(rawEmail);
    await handleIncomingEmail(message, {
      receiptDomain: DOMAIN,
      resolveAlias: () =>
        Promise.resolve<ResolvedAlias>({
          user_id: USER_ID,
          public_key: keys.publicKey,
          key_version: 1,
          daily_limit: 25,
          today_count: 0,
          total_bytes: 0,
        }),
      uploadEncrypted: (path, bytes) => {
        uploadedPath = path;
        uploadedBytes = bytes;
        return Promise.resolve();
      },
      commitInboxItem: (item) => {
        committedItems.push(item);
        return Promise.resolve("inserted");
      },
      generateId: () => MESSAGE_ID,
    });

    expect(getRejected()).toBeNull();
    expect(uploadedPath).toBe(`${USER_ID}/${MESSAGE_ID}.bin`);
    expect(committedItems).toHaveLength(1);
    expect(committedItems[0]).toMatchObject({
      alias: ALIAS,
      id: MESSAGE_ID,
      key_version: 1,
      storage_path: `${USER_ID}/${MESSAGE_ID}.bin`,
    });

    const encrypted = uploadedBytes as unknown as Uint8Array;
    expect(new TextDecoder().decode(encrypted)).not.toContain(
      "Donation: $50.00",
    );

    // Browser decrypts using the donor's non-extractable private key
    const decrypted = await openInboxEmail(keys.keyPair, encrypted, {
      userId: USER_ID,
      messageId: MESSAGE_ID,
      keyVersion: 1,
    });
    expect(new TextDecoder().decode(decrypted)).toBe(rawEmail);

    // Moved to another inbox row -> rejected cleanly
    await expect(
      openInboxEmail(keys.keyPair, encrypted, {
        userId: USER_ID,
        messageId: "33333333-3333-4333-8333-333333333333",
        keyVersion: 1,
      }),
    ).rejects.toThrow("private_giving:record_unreadable");
  });

  it("answers unknown and disabled aliases with the exact same rejection", async () => {
    const unknown = makeMessage("hello", `zzzz9999yyyy8888@${DOMAIN}`);
    await handleIncomingEmail(unknown.message, {
      receiptDomain: DOMAIN,
      resolveAlias: () => Promise.resolve(null),
      uploadEncrypted: jest.fn(() => Promise.resolve()),
      commitInboxItem: jest.fn(() => Promise.resolve("inserted")),
    });

    const disabled = makeMessage("hello", `${ALIAS}@${DOMAIN}`);
    await handleIncomingEmail(disabled.message, {
      receiptDomain: DOMAIN,
      resolveAlias: () => Promise.resolve(null),
      uploadEncrypted: jest.fn(() => Promise.resolve()),
      commitInboxItem: jest.fn(() => Promise.resolve("inserted")),
    });

    expect(unknown.getRejected()).toBe("Recipient unavailable");
    expect(disabled.getRejected()).toBe(unknown.getRejected());
  });

  it("rejects messages over 10 MB, over snapshot quota, and concurrent deliveries losing the atomic quota lock", async () => {
    const tooBig = makeMessage("x", `${ALIAS}@${DOMAIN}`, 10 * 1024 * 1024 + 1);
    const resolveAlias = jest.fn(() => Promise.resolve(null));
    await handleIncomingEmail(tooBig.message, {
      receiptDomain: DOMAIN,
      resolveAlias,
      uploadEncrypted: jest.fn(() => Promise.resolve()),
      commitInboxItem: jest.fn(() => Promise.resolve("inserted")),
    });
    expect(tooBig.getRejected()).toBe("Message exceeds maximum size");
    expect(resolveAlias).not.toHaveBeenCalled();

    const overDaily = makeMessage("hello");
    await handleIncomingEmail(overDaily.message, {
      receiptDomain: DOMAIN,
      resolveAlias: () =>
        Promise.resolve({
          user_id: USER_ID,
          public_key: "x".repeat(87),
          key_version: 1,
          daily_limit: 5,
          today_count: 5,
          total_bytes: 0,
        }),
      uploadEncrypted: jest.fn(() => Promise.resolve()),
      commitInboxItem: jest.fn(() => Promise.resolve("inserted")),
    });
    expect(overDaily.getRejected()).toBe("Recipient temporarily unavailable");

    // Concurrent race: snapshot passed (today_count = 4 < 5), atomic RPC returns "quota"
    const keys = await createVaultKeys(generateRecoveryCode(), USER_ID, 1000);
    const deleteEncrypted = jest.fn(() => Promise.resolve());
    const concurrentLoser = makeMessage("concurrent receipt");
    await handleIncomingEmail(concurrentLoser.message, {
      receiptDomain: DOMAIN,
      resolveAlias: () =>
        Promise.resolve({
          user_id: USER_ID,
          public_key: keys.publicKey,
          key_version: 1,
          daily_limit: 5,
          today_count: 4,
          total_bytes: 0,
        }),
      uploadEncrypted: () => Promise.resolve(),
      deleteEncrypted,
      commitInboxItem: () => Promise.resolve("quota"),
      generateId: () => MESSAGE_ID,
    });
    expect(concurrentLoser.getRejected()).toBe(
      "Recipient temporarily unavailable",
    );
    expect(deleteEncrypted).toHaveBeenCalledWith(
      `${USER_ID}/${MESSAGE_ID}.bin`,
    );
  });

  it("propagates storage and metadata failures and cleans up uploaded blobs on metadata failure", async () => {
    const keys = await createVaultKeys(generateRecoveryCode(), USER_ID, 1000);
    const { message } = makeMessage("hello");
    await expect(
      handleIncomingEmail(message, {
        receiptDomain: DOMAIN,
        resolveAlias: () =>
          Promise.resolve({
            user_id: USER_ID,
            public_key: keys.publicKey,
            key_version: 1,
            daily_limit: 25,
            today_count: 0,
            total_bytes: 0,
          }),
        uploadEncrypted: () => Promise.reject(new Error("storage down")),
        commitInboxItem: jest.fn(() => Promise.resolve("inserted")),
      }),
    ).rejects.toThrow("storage down");

    const deleteEncrypted = jest.fn(() => Promise.resolve());
    const retryMsg = makeMessage("hello");
    await expect(
      handleIncomingEmail(retryMsg.message, {
        receiptDomain: DOMAIN,
        resolveAlias: () =>
          Promise.resolve({
            user_id: USER_ID,
            public_key: keys.publicKey,
            key_version: 1,
            daily_limit: 25,
            today_count: 0,
            total_bytes: 0,
          }),
        uploadEncrypted: () => Promise.resolve(),
        deleteEncrypted,
        commitInboxItem: () => Promise.reject(new Error("db commit failed")),
        generateId: () => MESSAGE_ID,
      }),
    ).rejects.toThrow("db commit failed");
    expect(deleteEncrypted).toHaveBeenCalledWith(
      `${USER_ID}/${MESSAGE_ID}.bin`,
    );
  });
});
