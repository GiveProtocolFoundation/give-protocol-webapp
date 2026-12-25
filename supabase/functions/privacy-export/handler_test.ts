import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import {
  createFakeDatabase,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import { createExport, getExport } from "./handler.ts";

const HOUR_MS = 3_600_000;

/**
 * Get a time relative to now
 * @param hours - Hours from now; negative for the past
 * @returns ISO timestamp
 */
function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * HOUR_MS).toISOString();
}

interface SetupOptions {
  exports?: Row[];
  uploadFails?: boolean;
  collectFails?: boolean;
  applications?: Row[];
  profile?: Row;
}

/**
 * Create a database with storage
 * @param options - Earlier exports and failures
 * @returns The fake database and the stored files
 */
function setUp(options: SetupOptions = {}) {
  const files: Record<string, string> = {};
  const database = createFakeDatabase({
    tables: { export_requests: options.exports ?? [] },
    rpc: {
      export_account: (args) => {
        if (options.collectFails) throw new Error("no such column");
        return {
          account: args.p_user_id,
          profile: options.profile ?? null,
          volunteer_applications: options.applications ?? [],
        };
      },
    },
  });
  Object.assign(database.client, {
    functions: {
      invoke: (_name: string, { body }: { body: Row }) =>
        Promise.resolve(
          body.value === "broken"
            ? { data: null, error: { message: "bad key" } }
            : {
                data: {
                  plaintext:
                    body.value === "v1:pii"
                      ? '{"phone":"555"}'
                      : `plain ${body.value}`,
                },
                error: null,
              },
        ),
    },
    storage: {
      from: () => ({
        upload: async (path: string, file: Blob) => {
          if (options.uploadFails) return { error: { message: "no bucket" } };
          files[path] = await file.text();
          return { error: null };
        },
        createSignedUrl: (path: string, seconds: number) =>
          Promise.resolve({
            data: { signedUrl: `https://files.example/${path}?for=${seconds}` },
            error: null,
          }),
      }),
    },
  });
  return { ...database, files };
}

Deno.test("stores the person's data and links to it", async () => {
  const { client, tables, files } = setUp();
  const { status, body } = await createExport(client, "ada");
  const [row] = tables.export_requests;
  const path = `ada/${row.id}/export.json`;
  assertEquals(status, 202);
  assertEquals(JSON.parse(files[path]), {
    account: "ada",
    profile: null,
    volunteer_applications: [],
  });
  assertEquals([row.status, row.storage_path], ["ready", path]);
  assertEquals(String(body.download_url).includes(path), true);
});

Deno.test("shows encrypted fields as text", async () => {
  const { client, files } = setUp({
    applications: [
      {
        full_name: "Ada",
        full_name_encrypted: "v1:name",
        phone_encrypted: "v1:phone",
        email_hmac: "abc",
      },
    ],
  });
  await createExport(client, "ada");
  assertEquals(JSON.parse(Object.values(files)[0]).volunteer_applications, [
    { full_name: "Ada", phone: "plain v1:phone" },
  ]);
});

Deno.test("shows the encrypted contact details of the profile", async () => {
  const { client, files } = setUp({
    profile: { name: "Ada", pii_encrypted: "v1:pii" },
  });
  await createExport(client, "ada");
  assertEquals(JSON.parse(Object.values(files)[0]).profile, {
    name: "Ada",
    pii: { phone: "555" },
  });
});

for (const [step, options] of [
  ["collecting", { collectFails: true }],
  ["decrypting", { applications: [{ phone_encrypted: "broken" }] }],
  ["storing", { uploadFails: true }],
] as Array<[string, SetupOptions]>) {
  Deno.test(`a failure while ${step} is recorded, not shown`, async () => {
    const { client, tables } = setUp(options);
    const error = await assertRejects(
      () => createExport(client, "ada"),
      HttpError,
    );
    assertEquals(
      error.message,
      "We could not make your export. Try again later.",
    );
    assertEquals(tables.export_requests[0].status, "failed");
  });
}

Deno.test("refuses a second export while the first link works", async () => {
  const expires = hoursFromNow(2);
  const { client } = setUp({
    exports: [
      { id: "e1", user_id: "ada", status: "ready", expires_at: expires },
    ],
  });
  const { status, body } = await createExport(client, "ada");
  assertEquals([status, body.next_allowed_at], [429, expires]);
});

Deno.test("earlier exports without a usable file do not count", async () => {
  const { client } = setUp({
    exports: [
      { user_id: "ada", status: "failed", requested_at: hoursFromNow(-1) },
      { user_id: "ada", status: "ready", expires_at: hoursFromNow(-1) },
      { user_id: "ada", status: "processing", requested_at: hoursFromNow(-2) },
      { user_id: "bob", status: "ready", expires_at: hoursFromNow(5) },
    ],
  });
  assertEquals((await createExport(client, "ada")).status, 202);
});

Deno.test("gives a new link only to the owner, until it expires", async () => {
  const { client } = setUp({
    exports: [
      {
        id: "good",
        user_id: "ada",
        status: "ready",
        storage_path: "ada/good",
        expires_at: hoursFromNow(1),
      },
      {
        id: "old",
        user_id: "ada",
        status: "ready",
        storage_path: "ada/old",
        expires_at: hoursFromNow(-1),
      },
    ],
  });
  const good = await getExport(client, "ada", "good");
  assertEquals(String(good.download_url).includes("ada/good"), true);
  const old = await getExport(client, "ada", "old");
  assertEquals([old.status, old.download_url], ["expired", undefined]);
  const error = await assertRejects(
    () => getExport(client, "bob", "good"),
    HttpError,
  );
  assertEquals(error.status, 404);
});

Deno.test("reports an export that was cut off as failed", async () => {
  const { client } = setUp({
    exports: [
      {
        id: "cut-off",
        user_id: "ada",
        status: "processing",
        requested_at: hoursFromNow(-2),
      },
      {
        id: "running",
        user_id: "ada",
        status: "processing",
        requested_at: hoursFromNow(0),
      },
    ],
  });
  assertEquals((await getExport(client, "ada", "cut-off")).status, "failed");
  assertEquals(
    (await getExport(client, "ada", "running")).status,
    "processing",
  );
});
