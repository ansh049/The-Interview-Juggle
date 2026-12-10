import { z } from "zod";

export const ErrorCodeSchema = z.enum([
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "VALIDATION_ERROR",
  "STALE_VERSION",
  "EXPIRED",
  "INVARIANT_VIOLATION",
  "INTEGRATION_ERROR",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }

  toStructured(): { ok: false; code: ErrorCode; message: string; details?: Record<string, unknown> } {
    return {
      ok: false,
      code: this.code,
      message: this.message,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export const CompetencySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
});
export type Competency = z.infer<typeof CompetencySchema>;

export const RoleSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  hiringManagerId: z.string().min(1),
  competencies: z.array(CompetencySchema).min(1),
});
export type Role = z.infer<typeof RoleSchema>;

export const CandidateStageSchema = z.enum(["applied", "interviewing", "decision", "closed"]);
export type CandidateStage = z.infer<typeof CandidateStageSchema>;

export const CandidateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  roleId: z.string().min(1),
  stage: CandidateStageSchema,
});
export type Candidate = z.infer<typeof CandidateSchema>;

export const PersonKindSchema = z.enum(["coordinator", "panelist", "hiring_manager"]);
export type PersonKind = z.infer<typeof PersonKindSchema>;

export const PersonSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  slackId: z.string().min(1).nullable().optional(),
  kind: PersonKindSchema,
  active: z.boolean(),
  competencyIds: z.array(z.string()),
});
export type Person = z.infer<typeof PersonSchema>;

export const InterviewStatusSchema = z.enum([
  "scheduled",
  "confirmed",
  "completed",
  "cancelled",
  "rescheduling",
]);
export type InterviewStatus = z.infer<typeof InterviewStatusSchema>;

export const InterviewSchema = z.object({
  id: z.string().min(1),
  candidateId: z.string().min(1),
  roleId: z.string().min(1),
  round: z.string().min(1),
  start: z.string().datetime({ offset: true }),
  end: z.string().datetime({ offset: true }),
  meetingLink: z.string().url().nullable().optional(),
  calendarEventId: z.string().min(1).nullable().optional(),
  status: InterviewStatusSchema,
  version: z.number().int().positive(),
});
export type Interview = z.infer<typeof InterviewSchema>;

export const RsvpStatusSchema = z.enum(["pending", "accepted", "declined"]);
export type RsvpStatus = z.infer<typeof RsvpStatusSchema>;

export const AssignmentSchema = z.object({
  id: z.string().min(1),
  interviewId: z.string().min(1),
  personId: z.string().min(1),
  rsvp: RsvpStatusSchema,
  focusCompetencyIds: z.array(z.string()).min(1),
});
export type Assignment = z.infer<typeof AssignmentSchema>;

export const FeedbackRatingSchema = z.object({
  competencyId: z.string().min(1),
  score: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  evidence: z.string().min(1),
});
export type FeedbackRating = z.infer<typeof FeedbackRatingSchema>;

export const RecommendationSchema = z.enum(["strong_yes", "yes", "no", "strong_no"]);
export type Recommendation = z.infer<typeof RecommendationSchema>;

export const FeedbackStatusSchema = z.enum(["missing", "needs_detail", "complete"]);
export type FeedbackStatus = z.infer<typeof FeedbackStatusSchema>;

export const FeedbackSchema = z.object({
  id: z.string().min(1),
  interviewId: z.string().min(1),
  panelistId: z.string().min(1),
  rawText: z.string(),
  ratings: z.array(FeedbackRatingSchema),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
  recommendation: RecommendationSchema.nullable(),
  explanation: z.string().nullable().optional(),
  flags: z.array(z.string()),
  status: FeedbackStatusSchema,
  followUpRounds: z.number().int().min(0),
  confirmedAt: z.string().datetime({ offset: true }).nullable().optional(),
  updatedAt: z.string().datetime({ offset: true }),
});
export type Feedback = z.infer<typeof FeedbackSchema>;

export const ReminderStatusSchema = z.enum([
  "queued",
  "sent",
  "cancelled",
  "failed",
  "escalated",
]);
export type ReminderStatus = z.infer<typeof ReminderStatusSchema>;

export const ReminderSchema = z.object({
  id: z.string().min(1),
  uniqueKey: z.string().min(1),
  interviewId: z.string().min(1),
  personId: z.string().min(1),
  type: z.string().min(1),
  status: ReminderStatusSchema,
  attempts: z.number().int().min(0),
  nextRetryAt: z.string().datetime({ offset: true }).nullable().optional(),
  lastError: z.string().nullable().optional(),
  updatedAt: z.string().datetime({ offset: true }),
});
export type Reminder = z.infer<typeof ReminderSchema>;

export const ApprovalActionSchema = z.enum([
  "panelist_change",
  "reschedule",
  "cancel_interview",
  "calendar_write",
  "candidate_message",
]);
export type ApprovalAction = z.infer<typeof ApprovalActionSchema>;

export const ApprovalStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
  "expired",
  "stale",
  "executing",
  "completed",
  "failed_pending_retry",
]);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const ApprovalSchema = z.object({
  id: z.string().min(1),
  idempotencyKey: z.string().min(1),
  action: ApprovalActionSchema,
  interviewId: z.string().min(1),
  interviewVersion: z.number().int().positive(),
  proposedChanges: z.record(z.string(), z.unknown()),
  reason: z.string().min(1),
  notifyTargets: z.array(z.string()),
  requestedBy: z.string().min(1),
  status: ApprovalStatusSchema,
  expiresAt: z.string().datetime({ offset: true }),
  decidedBy: z.string().nullable().optional(),
  decidedAt: z.string().datetime({ offset: true }).nullable().optional(),
  executionError: z.string().nullable().optional(),
  createdAt: z.string().datetime({ offset: true }),
});
export type Approval = z.infer<typeof ApprovalSchema>;

export const AuditLogSchema = z.object({
  id: z.string().min(1),
  actor: z.string().min(1),
  action: z.string().min(1),
  target: z.string().min(1),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  time: z.string().datetime({ offset: true }),
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

export const AlertStateSchema = z.object({
  dedupKey: z.string().min(1),
  payloadHash: z.string().min(1),
  lastSentAt: z.string().datetime({ offset: true }),
});
export type AlertState = z.infer<typeof AlertStateSchema>;

export const RiskCategorySchema = z.enum([
  "pending_rsvp_24h",
  "declined_with_backup",
  "declined_no_backup",
  "panelist_overlap",
  "missing_meeting_link",
  "feedback_missing_overdue",
  "feedback_needs_detail",
]);
export type RiskCategory = z.infer<typeof RiskCategorySchema>;

export const RiskItemSchema = z.object({
  id: z.string().min(1),
  category: RiskCategorySchema,
  severity: z.enum(["high", "medium"]),
  interviewIds: z.array(z.string()).min(1),
  personId: z.string().nullable().optional(),
  summary: z.string(),
  nextAction: z.string(),
  suggestedBackupIds: z.array(z.string()).optional(),
});
export type RiskItem = z.infer<typeof RiskItemSchema>;
