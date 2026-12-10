import { addHoursIso, type Clock } from "../clock.js";
import {
  DomainError,
  type Approval,
  type Assignment,
  type Interview,
  type InterviewStatus,
} from "./schemas.js";

/**
 * Computes the deterministic next interview status from its current status,
 * active assignments, and reference clock (Section 12.2):
 * - Cancelled interviews NEVER become completed or confirmed.
 * - After `end`, non-cancelled interviews become `completed`.
 * - If all active assignments are `accepted`, status becomes `confirmed`.
 * - If any assignment is `pending` or `declined`, status cannot be `confirmed` (`scheduled`).
 */
export function deriveInterviewStatus(
  interview: Interview,
  assignments: readonly Assignment[],
  clock: Clock,
): InterviewStatus {
  if (interview.status === "cancelled") {
    return "cancelled";
  }
  if (clock.nowMs() >= Date.parse(interview.end)) {
    return "completed";
  }
  const active = assignments.filter((a) => a.interviewId === interview.id);
  if (active.length > 0 && active.every((a) => a.rsvp === "accepted")) {
    return "confirmed";
  }
  if (interview.status === "rescheduling") {
    return "rescheduling";
  }
  return "scheduled";
}

/**
 * Approval expiry is min(createdAt + 4h, interview.start) per Section 6.
 */
export function computeApprovalExpiry(createdAtIso: string, interviewStartIso: string): string {
  const plus4h = addHoursIso(createdAtIso, 4);
  return Date.parse(plus4h) <= Date.parse(interviewStartIso) ? plus4h : interviewStartIso;
}

export function assertApprovalExecutable(params: {
  approval: Approval;
  interview: Interview;
  clock: Clock;
}): void {
  const { approval, interview, clock } = params;
  if (approval.status === "rejected") {
    throw new DomainError("FORBIDDEN", `Approval ${approval.id} was already rejected.`);
  }
  if (approval.status === "completed") {
    throw new DomainError("CONFLICT", `Approval ${approval.id} was already executed.`);
  }
  if (approval.status === "executing") {
    throw new DomainError("CONFLICT", `Approval ${approval.id} is already executing.`);
  }
  if (approval.status === "expired" || clock.nowMs() >= Date.parse(approval.expiresAt)) {
    throw new DomainError("EXPIRED", `Approval ${approval.id} expired at ${approval.expiresAt}.`);
  }
  if (
    approval.status === "stale" ||
    approval.interviewVersion !== interview.version ||
    interview.status === "cancelled" ||
    interview.status === "completed"
  ) {
    throw new DomainError(
      "STALE_VERSION",
      `Approval ${approval.id} is stale (expected interview version ${approval.interviewVersion}, current ${interview.version}, status ${interview.status}).`,
    );
  }
  if (approval.status !== "pending" && approval.status !== "failed_pending_retry" && approval.status !== "approved") {
    throw new DomainError(
      "INVARIANT_VIOLATION",
      `Approval ${approval.id} is in non-executable state ${approval.status}.`,
    );
  }
}
