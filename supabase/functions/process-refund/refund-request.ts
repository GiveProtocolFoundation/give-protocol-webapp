/**
 * Request validation for process-refund (MVP-OPS-06).
 * @module process-refund/refund-request
 */

/** Categories an admin may refund under (PPA 9.7, MVP-OPS-06 item 2). */
export const ADMIN_REFUND_CATEGORIES = [
  "duplicate_charge",
  "erroneous_charge",
  "unauthorized_charge",
  "donor_mistake",
  "donor_circumstances",
] as const;

export type AdminRefundCategory = (typeof ADMIN_REFUND_CATEGORIES)[number];

export interface RefundRequest {
  donationId: string;
  category: AdminRefundCategory;
  reason: string;
}

export type ParseResult =
  | { ok: true; value: RefundRequest }
  | { ok: false; error: string };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validate a process-refund request body.
 * A missing category is rejected here as well as in the database, because a
 * donor has no right to a refund on request.
 * @param body - Parsed JSON body
 * @returns The validated request, or an error message
 */
export function parseRefundRequest(body: unknown): ParseResult {
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Body must be a JSON object" };
  }
  const obj = body as Record<string, unknown>;

  if (typeof obj.donationId !== "string" || !UUID_PATTERN.test(obj.donationId)) {
    return { ok: false, error: "Required: donationId (UUID)" };
  }

  if (
    typeof obj.category !== "string" ||
    !(ADMIN_REFUND_CATEGORIES as readonly string[]).includes(obj.category)
  ) {
    return {
      ok: false,
      error: `Required: category, one of ${ADMIN_REFUND_CATEGORIES.join(", ")}. A donor has no right to a refund on request (PPA 9.7).`,
    };
  }

  if (typeof obj.reason !== "string" || obj.reason.trim().length === 0) {
    return { ok: false, error: "Required: reason (non-empty string)" };
  }

  return {
    ok: true,
    value: {
      donationId: obj.donationId,
      category: obj.category as AdminRefundCategory,
      reason: obj.reason.trim(),
    },
  };
}
