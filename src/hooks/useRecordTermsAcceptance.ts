import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { recordTermsAcceptance } from "@/services/termsAcceptanceService";
import { Logger } from "@/utils/logger";

/** Stores the Terms a person accepted at sign-up once they are signed in */
export function useRecordTermsAcceptance(): void {
  const { user } = useAuth();

  useEffect(
    /** Repeats after a token refresh, but sends each version once */
    function recordOnSignIn() {
      if (!user) return;
      recordTermsAcceptance(user).catch((error) => {
        Logger.error("Terms acceptance was not recorded", {
          error: String(error),
        });
      });
    },
    [user],
  );
}
