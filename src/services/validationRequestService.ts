import { supabase } from "@/lib/supabase";
import {
  ActivityType,
  ValidationRequest,
  ValidationResponseInput,
  ValidationQueueItem,
  ValidationStatus,
  RejectionReason,
  REJECTION_REASON_LABELS,
  VALIDATION_WINDOW_DAYS,
  MIN_HOURS_PER_RECORD,
  MAX_HOURS_PER_RECORD,
} from "@/types/selfReportedHours";
import { generateVerificationHash } from "@/utils/volunteer";
import { Logger } from "@/utils/logger";

/**
 * Maps database row to ValidationRequest interface
 * @param row - Database row object
 * @returns ValidationRequest object
 */
function mapRowToValidationRequest(
  row: Record<string, unknown>,
): ValidationRequest {
  return {
    id: row.id as string,
    selfReportedHoursId: row.self_reported_hours_id as string,
    organizationId: row.organization_id as string,
    volunteerId: row.volunteer_id as string,
    status: row.status as ValidationRequest["status"],
    expiresAt: new Date(row.expires_at as string).getTime(),
    respondedAt: row.responded_at
      ? new Date(row.responded_at as string).getTime()
      : undefined,
    respondedBy: row.responded_by as string | undefined,
    approvedHours:
      row.approved_hours !== null && row.approved_hours !== undefined
        ? Number(row.approved_hours)
        : undefined,
    adjustmentNote: row.adjustment_note as string | undefined,
    rejectionReason: row.rejection_reason as RejectionReason | undefined,
    rejectionNotes: row.rejection_notes as string | undefined,
    isResubmission: Boolean(row.is_resubmission),
    originalRequestId: row.original_request_id as string | undefined,
    createdAt: new Date(row.created_at as string).getTime(),
    updatedAt: new Date(row.updated_at as string).getTime(),
  };
}

/**
 * Gets pending validation requests for an organization
 * @param organizationId - The organization's profile ID
 * @returns Array of validation queue items
 */
export async function getOrganizationValidationQueue(
  organizationId: string,
): Promise<ValidationQueueItem[]> {
  // Fetch validation requests with their self-reported hours in a single query.
  // `volunteer_id` points at auth.users, which PostgREST does not expose, so it
  // cannot be embedded like self_reported_hours_id. Volunteer display names are
  // fetched separately below. GDPR Art. 5(1)(c): only the display name is read.
  const { data, error } = await supabase
    .from("validation_requests")
    .select(
      `
      *,
      self_reported_hours!self_reported_hours_id (*)
    `,
    )
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) {
    Logger.error("Error fetching validation queue", { error, organizationId });
    throw new Error(`Failed to fetch validation queue: ${error.message}`);
  }

  if (!data || data.length === 0) {
    return [];
  }

  const volunteerIds = [
    ...new Set(
      data
        .map((row) => row.volunteer_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const volunteerNames = new Map<string, string>();
  if (volunteerIds.length > 0) {
    const { data: profiles, error: profilesError } = await supabase
      .from("profiles")
      .select("user_id, name")
      .in("user_id", volunteerIds);

    if (profilesError) {
      Logger.warn("Error fetching volunteer names for validation queue", {
        error: profilesError,
        organizationId,
      });
    } else {
      for (const profile of profiles ?? []) {
        if (profile.user_id && profile.name) {
          volunteerNames.set(profile.user_id as string, profile.name as string);
        }
      }
    }
  }

  const now = new Date().getTime();

  return data.map((row) => {
    const hours = (row.self_reported_hours ?? {}) as Record<string, unknown>;
    const daysRemaining = Math.ceil(
      (new Date(row.expires_at as string).getTime() - now) /
        (1000 * 60 * 60 * 24),
    );

    return {
      id: row.id as string,
      volunteerName:
        volunteerNames.get(row.volunteer_id as string) ?? "Anonymous Volunteer",
      activityDate: (hours.activity_date as string) ?? "",
      hours: Number(hours.hours ?? 0),
      activityType: hours.activity_type as ActivityType,
      description: (hours.description as string) ?? "",
      location: (hours.location as string) ?? undefined,
      createdAt: (row.created_at as string) ?? "",
      daysRemaining: Math.max(0, daysRemaining),
      isResubmission: Boolean(row.is_resubmission),
    };
  });
}

/**
 * Gets count of pending validation requests for an organization
 * @param organizationId - The organization's profile ID
 * @returns Number of pending requests
 */
export async function getValidationQueueCount(
  organizationId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from("validation_requests")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("status", "pending");

  if (error) {
    Logger.error("Error fetching validation queue count", {
      error,
      organizationId,
    });
    return 0;
  }

  return count || 0;
}

/**
 * Reject approved hours outside the allowed per-record range.
 * @param input - The validation response input
 * @throws If approved hours are out of range
 */
function assertApprovedHoursInRange(input: ValidationResponseInput): void {
  if (!input.approved || input.approvedHours === undefined) return;
  if (
    input.approvedHours < MIN_HOURS_PER_RECORD ||
    input.approvedHours > MAX_HOURS_PER_RECORD
  ) {
    throw new Error(
      `Approved hours must be between ${MIN_HOURS_PER_RECORD} and ${MAX_HOURS_PER_RECORD}`,
    );
  }
}

interface HoursUpdateParams {
  input: ValidationResponseInput;
  request: { self_reported_hours_id: string; organization_id: string };
  hoursData: Record<string, unknown> | null;
  respondedBy: string;
  now: string;
  approvedHours: number | null;
  adjustmentNote: string | null;
}

/**
 * Build the self_reported_hours update for a validation decision.
 * @param params - Decision, request, current hours row and normalised values
 * @returns Column updates
 */
function buildHoursUpdate(params: HoursUpdateParams): Record<string, unknown> {
  const { input, request, hoursData, respondedBy, now } = params;
  const hoursUpdate: Record<string, unknown> = {
    validation_status: input.approved
      ? ValidationStatus.VALIDATED
      : ValidationStatus.REJECTED,
    approved_hours: params.approvedHours,
    adjustment_note: params.adjustmentNote,
    rejection_reason: input.rejectionReason || null,
    rejection_notes: input.rejectionNotes || null,
  };

  if (!input.approved) return hoursUpdate;

  hoursUpdate.validated_at = now;
  hoursUpdate.validated_by = respondedBy;
  if (hoursData) {
    hoursUpdate.verification_hash = generateVerificationHash({
      hoursId: request.self_reported_hours_id,
      volunteerId: hoursData.volunteer_id as string,
      organizationId: request.organization_id,
      hours: params.approvedHours ?? (hoursData.hours as number),
      activityDate: hoursData.activity_date as string,
      activityType: hoursData.activity_type as string,
      validatedAt: now,
    });
  }
  return hoursUpdate;
}

/**
 * Reason text for the volunteer email: the adjustment note when approved,
 * otherwise the rejection reason and notes.
 * @param input - The validation response input
 * @param adjustmentNote - Normalised adjustment note
 * @returns Reason text or null
 */
function decisionReasonText(
  input: ValidationResponseInput,
  adjustmentNote: string | null,
): string | null {
  if (input.approved) return adjustmentNote;
  const parts = [
    input.rejectionReason
      ? REJECTION_REASON_LABELS[input.rejectionReason]
      : null,
    input.rejectionNotes?.trim() || null,
  ].filter(Boolean);
  return parts.join(": ") || null;
}

interface DecisionNotification {
  input: ValidationResponseInput;
  volunteerId: string;
  hoursData: Record<string, unknown>;
  newStatus: string;
  approvedHours: number | null;
  adjustmentNote: string | null;
}

/**
 * Fire-and-forget email telling the volunteer the decision.
 * @param n - Decision details
 */
function notifyVolunteerOfDecision(n: DecisionNotification): void {
  const submitted = Number(n.hoursData.hours ?? 0);
  supabase.functions
    .invoke("volunteer-hours-email", {
      body: {
        volunteerId: n.volunteerId,
        volunteerDisplayName: null,
        orgName: (n.hoursData.organization_name as string | null) ?? null,
        hoursReported: submitted,
        hoursApproved: n.input.approved ? (n.approvedHours ?? submitted) : null,
        hoursSubmitted: submitted,
        activityDate: String(n.hoursData.activity_date ?? ""),
        activityDescription: (n.hoursData.description as string | null) ?? null,
        newStatus: n.newStatus,
        reason: decisionReasonText(n.input, n.adjustmentNote),
        validationRequestId: n.input.requestId,
      },
    })
    .catch((emailErr) => {
      Logger.warn("Failed to invoke volunteer-hours-email", {
        error: emailErr,
        requestId: n.input.requestId,
      });
    });
}

/**
 * Processes a validation response (approve or reject)
 * @param input - The validation response input
 * @param respondedBy - The user ID of the responder
 */
export async function processValidationResponse(
  input: ValidationResponseInput,
  respondedBy: string,
): Promise<void> {
  // Get the request
  const { data: request, error: requestError } = await supabase
    .from("validation_requests")
    .select("self_reported_hours_id, status, organization_id, volunteer_id")
    .eq("id", input.requestId)
    .single();

  if (requestError) {
    Logger.error("Error fetching validation request", {
      error: requestError,
      requestId: input.requestId,
    });
    throw new Error("Validation request not found");
  }

  if (request.status !== "pending") {
    throw new Error("This request has already been processed");
  }

  assertApprovedHoursInRange(input);

  const newStatus = input.approved ? "approved" : "rejected";
  const now = new Date().toISOString();

  // Fetch the underlying self-reported hours record (for hash + email notification)
  const { data: hoursData } = await supabase
    .from("self_reported_hours")
    .select("*")
    .eq("id", request.self_reported_hours_id)
    .single();

  const normalizedApprovedHours =
    input.approved && input.approvedHours !== undefined
      ? input.approvedHours
      : null;
  const normalizedAdjustmentNote =
    input.approved && input.adjustmentNote?.trim()
      ? input.adjustmentNote.trim()
      : null;

  // Update the validation request
  const { error: updateRequestError } = await supabase
    .from("validation_requests")
    .update({
      status: newStatus,
      responded_at: now,
      responded_by: respondedBy,
      approved_hours: normalizedApprovedHours,
      adjustment_note: normalizedAdjustmentNote,
      rejection_reason: input.rejectionReason || null,
      rejection_notes: input.rejectionNotes || null,
    })
    .eq("id", input.requestId);

  if (updateRequestError) {
    Logger.error("Error updating validation request", {
      error: updateRequestError,
      requestId: input.requestId,
    });
    throw new Error(`Failed to update request: ${updateRequestError.message}`);
  }

  const hoursUpdate = buildHoursUpdate({
    input,
    request,
    hoursData,
    respondedBy,
    now,
    approvedHours: normalizedApprovedHours,
    adjustmentNote: normalizedAdjustmentNote,
  });

  // Update the hours record
  const { error: updateHoursError } = await supabase
    .from("self_reported_hours")
    .update(hoursUpdate)
    .eq("id", request.self_reported_hours_id);

  if (updateHoursError) {
    Logger.error("Error updating hours record", {
      error: updateHoursError,
      hoursId: request.self_reported_hours_id,
    });
    throw new Error(
      `Failed to update hours record: ${updateHoursError.message}`,
    );
  }

  // Fire-and-forget email notification to the volunteer
  if (hoursData && request.volunteer_id) {
    notifyVolunteerOfDecision({
      input,
      volunteerId: request.volunteer_id,
      hoursData,
      newStatus,
      approvedHours: normalizedApprovedHours,
      adjustmentNote: normalizedAdjustmentNote,
    });
  }
}

/**
 * Batch approves multiple validation requests
 * @param requestIds - Array of request IDs to approve
 * @param respondedBy - The user ID of the responder
 * @returns Results with success and failed arrays
 */
export async function batchApproveRequests(
  requestIds: string[],
  respondedBy: string,
): Promise<{ success: string[]; failed: string[] }> {
  const results = { success: [] as string[], failed: [] as string[] };

  for (const requestId of requestIds) {
    try {
      await processValidationResponse(
        { requestId, approved: true },
        respondedBy,
      );
      results.success.push(requestId);
    } catch (error) {
      Logger.error("Batch approve failed for request", {
        requestId,
        error: error instanceof Error ? error.message : String(error),
      });
      results.failed.push(requestId);
    }
  }

  return results;
}

/**
 * Batch rejects multiple validation requests
 * @param requestIds - Array of request IDs to reject
 * @param respondedBy - The user ID of the responder
 * @param rejectionReason - The reason for rejection
 * @param rejectionNotes - Optional notes
 * @returns Results with success and failed arrays
 */
export async function batchRejectRequests(
  requestIds: string[],
  respondedBy: string,
  rejectionReason: RejectionReason,
  rejectionNotes?: string,
): Promise<{ success: string[]; failed: string[] }> {
  const results = { success: [] as string[], failed: [] as string[] };

  for (const requestId of requestIds) {
    try {
      await processValidationResponse(
        { requestId, approved: false, rejectionReason, rejectionNotes },
        respondedBy,
      );
      results.success.push(requestId);
    } catch (error) {
      Logger.error("Batch reject failed for request", {
        requestId,
        error: error instanceof Error ? error.message : String(error),
      });
      results.failed.push(requestId);
    }
  }

  return results;
}

/**
 * Cancels a pending validation request
 * @param requestId - The request ID
 * @param volunteerId - The volunteer's user ID (for ownership check)
 */
export async function cancelValidationRequest(
  requestId: string,
  volunteerId: string,
): Promise<void> {
  // Get the request
  const { data: request, error: requestError } = await supabase
    .from("validation_requests")
    .select("volunteer_id, self_reported_hours_id, status")
    .eq("id", requestId)
    .single();

  if (requestError) {
    throw new Error("Request not found");
  }

  if (request.volunteer_id !== volunteerId) {
    throw new Error("Access denied");
  }

  if (request.status !== "pending") {
    throw new Error("Can only cancel pending requests");
  }

  // Update request status
  const { error: updateRequestError } = await supabase
    .from("validation_requests")
    .update({ status: "cancelled" })
    .eq("id", requestId);

  if (updateRequestError) {
    throw new Error(`Failed to cancel request: ${updateRequestError.message}`);
  }

  // Update hours record
  const { error: updateHoursError } = await supabase
    .from("self_reported_hours")
    .update({
      validation_status: ValidationStatus.UNVALIDATED,
      validation_request_id: null,
    })
    .eq("id", request.self_reported_hours_id);

  if (updateHoursError) {
    Logger.warn("Failed to update hours after cancellation", {
      error: updateHoursError,
    });
  }
}

/**
 * Resubmits a rejected validation request (appeal)
 * @param originalRequestId - The original rejected request ID
 * @param volunteerId - The volunteer's user ID
 */
export async function resubmitValidationRequest(
  originalRequestId: string,
  volunteerId: string,
): Promise<string> {
  // Get the original request
  const { data: originalRequest, error: requestError } = await supabase
    .from("validation_requests")
    .select("*, self_reported_hours:self_reported_hours_id (activity_date)")
    .eq("id", originalRequestId)
    .single();

  if (requestError) {
    throw new Error("Original request not found");
  }

  if (originalRequest.volunteer_id !== volunteerId) {
    throw new Error("Access denied");
  }

  if (originalRequest.status !== "rejected") {
    throw new Error("Can only resubmit rejected requests");
  }

  // Check if validation window is still open
  const hoursData = originalRequest.self_reported_hours as {
    activity_date: string;
  } | null;
  if (!hoursData) {
    throw new Error("Hours record not found");
  }

  const activityDate = new Date(hoursData.activity_date);
  const expiresAt = new Date(activityDate);
  expiresAt.setDate(expiresAt.getDate() + VALIDATION_WINDOW_DAYS);

  if (expiresAt < new Date()) {
    throw new Error("Validation window has expired");
  }

  // Create new request as resubmission
  const { data: newRequest, error: insertError } = await supabase
    .from("validation_requests")
    .insert({
      self_reported_hours_id: originalRequest.self_reported_hours_id,
      organization_id: originalRequest.organization_id,
      volunteer_id: volunteerId,
      expires_at: expiresAt.toISOString(),
      is_resubmission: true,
      original_request_id: originalRequestId,
    })
    .select("id")
    .single();

  if (insertError) {
    throw new Error(`Failed to create resubmission: ${insertError.message}`);
  }

  // Update hours record
  await supabase
    .from("self_reported_hours")
    .update({
      validation_status: ValidationStatus.PENDING,
      validation_request_id: newRequest.id,
      rejection_reason: null,
      rejection_notes: null,
    })
    .eq("id", originalRequest.self_reported_hours_id);

  return newRequest.id;
}

/**
 * Gets validation request history for a specific hours record
 * @param selfReportedHoursId - The hours record ID
 * @param volunteerId - The volunteer's user ID (for ownership check)
 * @returns Array of validation requests
 */
export async function getValidationHistory(
  selfReportedHoursId: string,
  volunteerId: string,
): Promise<ValidationRequest[]> {
  const { data, error } = await supabase
    .from("validation_requests")
    .select("*")
    .eq("self_reported_hours_id", selfReportedHoursId)
    .eq("volunteer_id", volunteerId)
    .order("created_at", { ascending: false });

  if (error) {
    Logger.error("Error fetching validation history", {
      error,
      selfReportedHoursId,
    });
    throw new Error(`Failed to fetch history: ${error.message}`);
  }

  return (data || []).map(mapRowToValidationRequest);
}
