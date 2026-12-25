import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createFakeDatabase } from "../_shared/testing/fake-supabase.ts";
import { checkAccess } from "./access.ts";

const SERVICE_KEY = "service-key";

for (const [caller, token, operation, expected] of [
  ["our own functions", SERVICE_KEY, "decrypt", null],
  ["a signed-in person", "ada-token", "decrypt", 403],
  ["the public key", "public-key", "decrypt", 403],
  ["nobody", "", "decrypt", 403],
  ["a signed-in person", "ada-token", "encrypt", null],
  ["a signed-in person", "ada-token", "hmac", null],
  ["the public key", "public-key", "encrypt", 401],
  ["the public key", "public-key", "hmac", 401],
] as Array<[string, string, string, number | null]>) {
  const outcome = expected === null ? "allows" : "refuses";
  Deno.test(`${outcome} ${operation} for ${caller}`, async () => {
    const { client } = createFakeDatabase({
      users: { "ada-token": { id: "ada" } },
    });
    const refusal = await checkAccess(client, SERVICE_KEY, token, operation);
    assertEquals(refusal?.status ?? null, expected);
  });
}
