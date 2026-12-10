import type { Clock } from "../clock.js";
import type {
  AlertState,
  Approval,
  ApprovalStatus,
  Assignment,
  AuditLog,
  Candidate,
  Feedback,
  Interview,
  InterviewStatus,
  Person,
  Reminder,
  Role,
  RsvpStatus,
} from "../domain/schemas.js";

export interface SeedPayload {
  readonly roles: readonly Role[];
  readonly people: readonly Person[];
  readonly candidates: readonly Candidate[];
  readonly interviews: readonly Interview[];
  readonly assignments: readonly Assignment[];
  readonly feedbacks: readonly Feedback[];
  readonly reminders: readonly Reminder[];
  readonly approvals: readonly Approval[];
  readonly auditLogs: readonly AuditLog[];
}

export interface Repository {
  init(): Promise<void>;
  close(): Promise<void>;
  resetWithSeed(seed: SeedPayload): Promise<void>;

  // Reads
  listRoles(): Promise<Role[]>;
  getRole(roleId: string): Promise<Role | null>;
  listPeople(): Promise<Person[]>;
  getPerson(personId: string): Promise<Person | null>;
  getPersonBySlackId(slackId: string): Promise<Person | null>;
  listCandidates(): Promise<Candidate[]>;
  getCandidate(candidateId: string): Promise<Candidate | null>;
  listInterviews(): Promise<Interview[]>;
  getInterview(interviewId: string): Promise<Interview | null>;
  listAssignments(interviewId?: string): Promise<Assignment[]>;
  listFeedbacks(interviewId?: string): Promise<Feedback[]>;
  getFeedback(interviewId: string, panelistId: string): Promise<Feedback | null>;
  listReminders(interviewId?: string): Promise<Reminder[]>;
  listApprovals(interviewId?: string): Promise<Approval[]>;
  getApproval(approvalId: string): Promise<Approval | null>;
  getApprovalByIdempotencyKey(idempotencyKey: string): Promise<Approval | null>;
  listAuditLogs(target?: string): Promise<AuditLog[]>;
  getAlertState(dedupKey: string): Promise<AlertState | null>;

  // Domain writes (atomic, versioned, audited)
  respondToAssignment(params: {
    interviewId: string;
    personId: string;
    rsvp: RsvpStatus;
    actor: string;
    clock: Clock;
  }): Promise<{ interview: Interview; assignment: Assignment }>;

  syncTimeDrivenTransitions(params: {
    actor: string;
    clock: Clock;
  }): Promise<Interview[]>;

  upsertFeedback(params: {
    feedback: Feedback;
    actor: string;
    clock: Clock;
  }): Promise<Feedback>;

  createApproval(params: {
    approval: Approval;
    actor: string;
    clock: Clock;
  }): Promise<Approval>;

  decideAndClaimApproval(params: {
    approvalId: string;
    decision: "approve" | "reject";
    decidedBy: string;
    clock: Clock;
  }): Promise<{ approval: Approval; interview: Interview }>;

  finalizeApprovalExecution(params: {
    approvalId: string;
    status: Extract<ApprovalStatus, "completed" | "failed_pending_retry">;
    executionError?: string | null;
    actor: string;
    clock: Clock;
  }): Promise<Approval>;

  applyPanelistSwap(params: {
    interviewId: string;
    expectedVersion: number;
    fromPersonId: string;
    toPersonId: string;
    actor: string;
    clock: Clock;
  }): Promise<{ interview: Interview; removedAssignment: Assignment; addedAssignment: Assignment }>;

  applyReschedule(params: {
    interviewId: string;
    expectedVersion: number;
    newStart: string;
    newEnd: string;
    newStatus?: InterviewStatus;
    calendarEventId?: string | null;
    meetingLink?: string | null;
    actor: string;
    clock: Clock;
  }): Promise<Interview>;

  applyCancelInterview(params: {
    interviewId: string;
    expectedVersion: number;
    actor: string;
    clock: Clock;
  }): Promise<Interview>;

  updateInterviewMeetingLink(params: {
    interviewId: string;
    expectedVersion: number;
    meetingLink: string;
    calendarEventId?: string | null;
    actor: string;
    clock: Clock;
  }): Promise<Interview>;

  upsertReminder(params: {
    reminder: Reminder;
    actor: string;
    clock: Clock;
  }): Promise<Reminder>;

  cancelQueuedRemindersForInterview(params: {
    interviewId: string;
    actor: string;
    clock: Clock;
  }): Promise<number>;

  upsertAlertState(state: AlertState): Promise<void>;
  appendAuditLog(entry: AuditLog): Promise<void>;
}
