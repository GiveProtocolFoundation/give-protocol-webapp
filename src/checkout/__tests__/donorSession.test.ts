import { beforeEach, describe, expect, it } from "@jest/globals";
import { findDonor } from "../donorSession";
import { config, fakeBackend } from "../testing/fakes";

const KEY = "sb-project-auth-token";

/**
 * A session as supabase-js stores it
 * @param accessToken - Token
 * @param minutes - Minutes until it ends
 * @param email - Email of the account
 * @returns Session
 */
function sessionOf(
  accessToken: string,
  minutes: number,
  email = "ana@example.com",
): Record<string, unknown> {
  return {
    access_token: accessToken,
    refresh_token: `refresh-${accessToken}`,
    expires_at: Date.now() / 1000 + minutes * 60,
    user: { email, user_metadata: { name: "Ana Donor" } },
  };
}

describe("findDonor", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("finds nobody for a guest or a damaged session", async () => {
    expect(await findDonor(config)).toBeNull();
    localStorage.setItem(KEY, "not json");
    expect(await findDonor(config)).toBeNull();
  });

  it("uses a session that lasts, without a request", async () => {
    const requests = fakeBackend({});
    localStorage.setItem(KEY, JSON.stringify(sessionOf("one", 50)));
    expect(await findDonor(config)).toEqual({
      accessToken: "one",
      name: "Ana Donor",
      email: "ana@example.com",
    });
    expect(requests).toHaveLength(0);
  });

  it("renews a session that ends soon and stores it for the app", async () => {
    const requests = fakeBackend({ token: [{ body: sessionOf("two", 60) }] });
    localStorage.setItem(KEY, JSON.stringify(sessionOf("one", 5)));
    expect((await findDonor(config))?.accessToken).toBe("two");
    expect(requests[0].body).toEqual({ refresh_token: "refresh-one" });
    expect(localStorage.getItem(KEY)).toContain("refresh-two");
  });

  it("treats a donor whose session cannot be renewed as a guest", async () => {
    fakeBackend({ token: [{ status: 400, body: { error: "invalid" } }] });
    localStorage.setItem(KEY, JSON.stringify(sessionOf("one", -5)));
    expect(await findDonor(config)).toBeNull();
  });

  it("hides the placeholder email of a wallet account", async () => {
    const session = sessionOf("one", 50, "0xabc@wallet.giveprotocol.io");
    localStorage.setItem(KEY, JSON.stringify(session));
    expect((await findDonor(config))?.email).toBe("");
  });
});
