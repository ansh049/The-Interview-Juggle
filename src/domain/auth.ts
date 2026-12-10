import {
  DomainError,
  type Assignment,
  type Interview,
  type Person,
  type Role,
} from "./schemas.js";

export function assertCoordinator(caller: Person): void {
  if (!caller.active) {
    throw new DomainError("FORBIDDEN", `Caller ${caller.id} is inactive.`);
  }
  if (caller.kind !== "coordinator") {
    throw new DomainError(
      "FORBIDDEN",
      `Action requires coordinator role; caller ${caller.id} is ${caller.kind}.`,
    );
  }
}

export function canAccessInterview(
  caller: Person,
  interview: Interview,
  role: Role,
  assignments: readonly Assignment[],
): boolean {
  if (!caller.active) return false;
  if (caller.kind === "coordinator") return true;
  if (caller.kind === "hiring_manager") {
    return role.hiringManagerId === caller.id;
  }
  return assignments.some((a) => a.interviewId === interview.id && a.personId === caller.id);
}

export function assertInterviewAccess(
  caller: Person,
  interview: Interview,
  role: Role,
  assignments: readonly Assignment[],
): void {
  if (!canAccessInterview(caller, interview, role, assignments)) {
    throw new DomainError(
      "FORBIDDEN",
      `Caller ${caller.id} (${caller.kind}) cannot access interview ${interview.id}.`,
    );
  }
}

/**
 * Panelists may see only their own feedback until they have submitted `complete`
 * feedback for that interview. Hiring managers see only their own roles;
 * coordinators see all.
 */
export function canViewPanelistFeedback(params: {
  caller: Person;
  interview: Interview;
  role: Role;
  assignments: readonly Assignment[];
  targetPanelistId: string;
  callerFeedbackComplete: boolean;
}): boolean {
  const { caller, interview, role, assignments, targetPanelistId, callerFeedbackComplete } = params;
  if (!canAccessInterview(caller, interview, role, assignments)) {
    return false;
  }
  if (caller.kind === "coordinator" || caller.kind === "hiring_manager") {
    return true;
  }
  if (caller.id === targetPanelistId) {
    return true;
  }
  return callerFeedbackComplete;
}

export function assertCanRespondToAssignment(caller: Person, assignment: Assignment): void {
  if (!caller.active) {
    throw new DomainError("FORBIDDEN", `Caller ${caller.id} is inactive.`);
  }
  if (caller.kind === "coordinator") {
    return;
  }
  if (assignment.personId !== caller.id) {
    throw new DomainError(
      "FORBIDDEN",
      `Caller ${caller.id} can only respond to their own assignment (not ${assignment.personId}).`,
    );
  }
}

export function assertCanSubmitFeedback(
  caller: Person,
  interview: Interview,
  assignments: readonly Assignment[],
  panelistId: string,
): void {
  if (!caller.active) {
    throw new DomainError("FORBIDDEN", `Caller ${caller.id} is inactive.`);
  }
  if (caller.id !== panelistId) {
    throw new DomainError(
      "FORBIDDEN",
      `Caller ${caller.id} cannot submit feedback on behalf of ${panelistId}.`,
    );
  }
  const assigned = assignments.some(
    (a) =>
      a.interviewId === interview.id && a.personId === panelistId && a.rsvp !== "declined",
  );
  if (!assigned) {
    throw new DomainError(
      "FORBIDDEN",
      `Panelist ${panelistId} has no active assignment for interview ${interview.id}.`,
    );
  }
}
