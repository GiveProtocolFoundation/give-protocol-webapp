import { useState, useEffect, useCallback } from "react";
import type {
  CfiaAcceptance,
  CfiaAcceptanceFlowState,
  RecordCfiaAcceptanceParams,
} from "@/types/cfiaAcceptance";
import {
  getCfiaAcceptance,
  recordCfiaAcceptance,
} from "@/services/cfiaAcceptanceService";
import { Logger } from "@/utils/logger";

/**
 * The current Platform Participation Agreement (PPA) legal text version
 * identifier (MVP-CHR-09). Updated when new legal text is finalized and
 * deployed. While legal sign-off is pending, PPA_ENABLED remains false so the
 * acceptance flow stays hidden from the UI.
 */
export const PPA_CURRENT_VERSION = "ppa-v3.1";

/**
 * Feature gate: set to true once the PPA v3.1 legal text is signed off by
 * counsel and ready for charity acceptance. Until then, the entire flow is
 * hidden from the UI.
 */
export const PPA_ENABLED = false;

/** @deprecated Use PPA_CURRENT_VERSION instead. */
export const CFIA_CURRENT_VERSION = PPA_CURRENT_VERSION;

/** @deprecated Use PPA_ENABLED instead. */
export const CFIA_ENABLED = PPA_ENABLED;

interface UseCfiaAcceptanceResult {
  /** Current flow state */
  flowState: CfiaAcceptanceFlowState;
  /** The existing acceptance record, if any */
  acceptance: CfiaAcceptance | null;
  /** Whether the CFIA feature is enabled */
  isEnabled: boolean;
  /** Submit a new acceptance */
  submit: (
    _params: Omit<
      RecordCfiaAcceptanceParams,
      "charityProfileId" | "legalTextVersion"
    >,
  ) => Promise<boolean>;
  /** Advance from reviewing to signing */
  proceedToSigning: () => void;
  /** Go back from signing to reviewing */
  backToReviewing: () => void;
  /** Error message if in error state */
  errorMessage: string | null;
}

/**
 * Hook managing the CFIA acceptance flow for a given charity profile.
 * Loads existing acceptance on mount; provides submit/state-transition helpers.
 *
 * @param charityProfileId - The charity profile UUID
 * @returns CFIA acceptance state and actions
 */
export function useCfiaAcceptance(
  charityProfileId: string | null,
): UseCfiaAcceptanceResult {
  const [flowState, setFlowState] =
    useState<CfiaAcceptanceFlowState>("loading");
  const [acceptance, setAcceptance] = useState<CfiaAcceptance | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Load existing acceptance on mount
  useEffect(() => {
    let cancelled = false;

    /** Loads the existing PPA acceptance from the database (`cfia_acceptances`). */
    const load = async () => {
      if (!charityProfileId || !PPA_ENABLED) {
        setFlowState(PPA_ENABLED ? "loading" : "not_available");
        return;
      }

      try {
        const existing = await getCfiaAcceptance(
          charityProfileId,
          PPA_CURRENT_VERSION,
        );
        if (cancelled) return;

        if (existing) {
          setAcceptance(existing);
          setFlowState("accepted");
        } else {
          setFlowState("pending");
        }
      } catch (err) {
        if (cancelled) return;
        Logger.error("Failed to load CFIA acceptance", {
          error: err instanceof Error ? err.message : String(err),
          charityProfileId,
        });
        setFlowState("error");
        setErrorMessage("Failed to load agreement status.");
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [charityProfileId]);

  const proceedToSigning = useCallback(() => {
    setFlowState("signing");
  }, []);

  const backToReviewing = useCallback(() => {
    setFlowState("reviewing");
  }, []);

  const submit = useCallback(
    async (
      params: Omit<
        RecordCfiaAcceptanceParams,
        "charityProfileId" | "legalTextVersion"
      >,
    ): Promise<boolean> => {
      if (!charityProfileId) return false;

      setFlowState("submitting");
      setErrorMessage(null);

      try {
        const result = await recordCfiaAcceptance({
          charityProfileId,
          legalTextVersion: PPA_CURRENT_VERSION,
          ...params,
        });

        if (result) {
          setAcceptance(result);
          setFlowState("accepted");
          return true;
        }

        setFlowState("error");
        setErrorMessage("Failed to record acceptance. Please try again.");
        return false;
      } catch (err) {
        Logger.error("CFIA acceptance submission failed", {
          error: err instanceof Error ? err.message : String(err),
          charityProfileId,
        });
        setFlowState("error");
        setErrorMessage("An unexpected error occurred. Please try again.");
        return false;
      }
    },
    [charityProfileId],
  );

  return {
    flowState,
    acceptance,
    isEnabled: PPA_ENABLED,
    submit,
    proceedToSigning,
    backToReviewing,
    errorMessage,
  };
}
