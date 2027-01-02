import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import { TERMS_VERSION } from "@/constants/terms";
import {
  recordTermsAcceptance,
  rememberTermsAcceptance,
} from "./termsAcceptanceService";

const USER = { id: "user-1" };
const upsert = jest.fn<() => Promise<{ error: { message: string } | null }>>();

describe("recordTermsAcceptance", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    upsert.mockReset().mockResolvedValue({ error: null });
    jest
      .mocked(supabase.from)
      .mockReturnValue({ upsert } as unknown as ReturnType<
        typeof supabase.from
      >);
  });

  it("records nothing when nothing was accepted", async () => {
    await recordTermsAcceptance({ ...USER, user_metadata: { terms: "yes" } });
    sessionStorage.setItem("gp-terms-pending", "{broken");
    await recordTermsAcceptance(USER);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("records an acceptance from this tab once", async () => {
    rememberTermsAcceptance("de");
    await recordTermsAcceptance(USER);
    rememberTermsAcceptance("de");
    await recordTermsAcceptance(USER);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      { user_id: "user-1", terms_version: TERMS_VERSION, locale: "de" },
      { onConflict: "user_id,terms_version", ignoreDuplicates: true },
    );
    expect(sessionStorage.getItem("gp-terms-pending")).toBeNull();
  });

  it("records an acceptance sent with the account", async () => {
    await recordTermsAcceptance({
      ...USER,
      user_metadata: { terms: { version: "2026-01-01", locale: "es" } },
    });
    expect(upsert).toHaveBeenCalledWith(
      { user_id: "user-1", terms_version: "2026-01-01", locale: "es" },
      expect.anything(),
    );
  });

  it("tries again after a failure", async () => {
    rememberTermsAcceptance();
    upsert.mockResolvedValueOnce({ error: { message: "offline" } });
    await recordTermsAcceptance(USER);
    await recordTermsAcceptance(USER);
    expect(upsert).toHaveBeenCalledTimes(2);
  });
});
