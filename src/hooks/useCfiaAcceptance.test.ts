import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { renderHook, waitFor } from "@testing-library/react";
import { supabase } from "@/lib/supabase";
import {
  PPA_CURRENT_VERSION,
  PPA_ENABLED,
  CFIA_CURRENT_VERSION,
  CFIA_ENABLED,
  useCfiaAcceptance,
} from "./useCfiaAcceptance";

describe("useCfiaAcceptance (MVP-CHR-09 PPA v3.1)", () => {
  beforeEach(() => {
    (supabase.rpc as ReturnType<typeof jest.fn>).mockReset();
  });

  it("exposes PPA v3.1 version and keeps the feature flag disabled pending legal sign-off", () => {
    expect(PPA_CURRENT_VERSION).toBe("ppa-v3.1");
    expect(CFIA_CURRENT_VERSION).toBe("ppa-v3.1");
    expect(PPA_ENABLED).toBe(false);
    expect(CFIA_ENABLED).toBe(false);
  });

  it("stays in not_available state without querying the DB while PPA_ENABLED is false", async () => {
    const { result } = renderHook(() => useCfiaAcceptance("cp-123"));

    await waitFor(() => {
      expect(result.current.flowState).toBe("not_available");
    });
    expect(result.current.isEnabled).toBe(false);
    expect(result.current.acceptance).toBeNull();
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});
