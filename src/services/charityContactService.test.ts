import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import {
  cancelContactChange,
  fetchCharityContacts,
  openContactChangeLink,
  requestContactChange,
} from "./charityContactService";

interface Reply {
  data: unknown;
  error: unknown;
}

const invoke = jest.fn<(_name: string, _args: unknown) => Promise<Reply>>();
const rpc = jest.fn<(_name: string) => Promise<Reply>>();
Object.assign(supabase, { functions: { invoke }, rpc });

describe("charityContactService", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    rpc.mockReset();
  });

  it("loads the contacts", async () => {
    const contacts = [{ contact: "second_contact" }];
    rpc.mockResolvedValue({ data: contacts, error: null });
    expect(await fetchCharityContacts()).toEqual(contacts);
    expect(rpc).toHaveBeenCalledWith("get_my_charity_contacts");
  });

  it("returns null when the contacts cannot be loaded", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await fetchCharityContacts()).toBeNull();
  });

  it("requests a change", async () => {
    const next = {
      contact: "second_contact",
      name: "Cy",
      email: "cy@example.org",
    } as const;
    expect((await requestContactChange(next)).ok).toBe(true);
    expect(invoke).toHaveBeenCalledWith("charity-contact-change", {
      body: { action: "request", ...next },
    });
  });

  it("cancels a change by contact", async () => {
    await cancelContactChange("second_contact");
    expect(invoke).toHaveBeenCalledWith("charity-contact-change", {
      body: { action: "cancel", contact: "second_contact" },
    });
  });

  it("returns when a confirmed change takes effect", async () => {
    const effectiveAt = "2027-01-04T12:00:00.000Z";
    invoke.mockResolvedValue({
      data: { success: true, effectiveAt },
      error: null,
    });
    expect(await openContactChangeLink("confirm", "tok")).toEqual({
      ok: true,
      effectiveAt,
    });
  });

  it("passes on the server's message", async () => {
    const body = { error: "This link has expired or was already used." };
    invoke.mockResolvedValue({
      data: null,
      error: {
        message: "non-2xx",
        context: { status: 400, json: () => Promise.resolve(body) },
      },
    });
    expect(await openContactChangeLink("cancel", "tok")).toEqual({
      ok: false,
      error: body.error,
    });
  });

  it("reports a request that never reached the server", async () => {
    invoke.mockRejectedValue(new Error("offline"));
    expect(await cancelContactChange("second_contact")).toEqual({
      ok: false,
      error: "offline",
    });
  });
});
