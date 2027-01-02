import { describe, expect, it, jest } from "@jest/globals";
import { renderHook, waitFor } from "@testing-library/react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { useRecordTermsAcceptance } from "./useRecordTermsAcceptance";

const mockUseAuth = jest.mocked(useAuth);

/**
 * Set who is signed in
 * @param user - User, or null
 */
function signIn(user: object | null): void {
  mockUseAuth.mockReturnValue({ user } as unknown as ReturnType<
    typeof useAuth
  >);
}

describe("useRecordTermsAcceptance", () => {
  it("records the accepted Terms once the person is signed in", async () => {
    const upsert = jest
      .fn<() => Promise<{ error: null }>>()
      .mockResolvedValue({ error: null });
    jest
      .mocked(supabase.from)
      .mockReturnValue({ upsert } as unknown as ReturnType<
        typeof supabase.from
      >);
    signIn(null);
    const { rerender } = renderHook(useRecordTermsAcceptance);
    expect(upsert).not.toHaveBeenCalled();

    signIn({
      id: "user-9",
      user_metadata: { terms: { version: "v1", locale: "en" } },
    });
    rerender();
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
  });
});
