export type PersonKind = "coordinator" | "panelist" | "hiring_manager";
export type InterviewStatus = "scheduled" | "confirmed" | "completed" | "cancelled" | "rescheduling";
export type RsvpStatus = "pending" | "accepted" | "declined";
export type Recommendation = "strong_yes" | "yes" | "no" | "strong_no";
export type FeedbackStatus = "missing" | "needs_detail" | "complete";
export type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "stale"
  | "executing"
  | "completed"
  | "failed_pending_retry";
export type ApprovalAction =
  | "panelist_change"
  | "reschedule"
  | "cancel_interview"
  | "calendar_write"
  | "candidate_message";
export type RiskCategory =
  | "pending_rsvp_24h"
  | "declined_with_backup"
  | "declined_no_backup"
  | "panelist_overlap"
  | "missing_meeting_link"
  | "feedback_missing_overdue"
  | "feedback_needs_detail";

export interface Competency {
  id: string;
  name: string;
  description: string;
}

export interface Role {
  id: string;
  title: string;
  hiringManagerId: string;
  competencies: Competency[];
}

export interface Candidate {
  id: string;
  name: string;
  email: string;
  roleId: string;
  stage: string;
}

export interface Person {
  id: string;
  name: string;
  email: string;
  slackId?: string | null;
  kind: PersonKind;
  active: boolean;
  competencyIds: string[];
}

export interface Interview {
  id: string;
  candidateId: string;
  roleId: string;
  round: string;
  start: string;
  end: string;
  startIst: string;
  endIst: string;
  meetingLink?: string | null;
  calendarEventId?: string | null;
  status: InterviewStatus;
  version: number;
}

export interface Assignment {
  id: string;
  interviewId: string;
  personId: string;
  rsvp: RsvpStatus;
  focusCompetencyIds: string[];
}

export interface FeedbackRating {
  competencyId: string;
  score: 1 | 2 | 3 | 4;
  evidence: string;
}

export interface Feedback {
  id: string;
  interviewId: string;
  panelistId: string;
  rawText: string;
  ratings: FeedbackRating[];
  strengths: string[];
  concerns: string[];
  recommendation: Recommendation | null;
  explanation?: string | null;
  flags: string[];
  status: FeedbackStatus;
  followUpRounds: number;
  confirmedAt?: string | null;
  updatedAt: string;
  redacted?: boolean;
}

export interface Reminder {
  id: string;
  uniqueKey: string;
  interviewId: string;
  personId: string;
  type: string;
  status: string;
  attempts: number;
  updatedAt: string;
}

export interface Approval {
  id: string;
  idempotencyKey: string;
  action: ApprovalAction;
  interviewId: string;
  interviewVersion: number;
  proposedChanges: Record<string, unknown>;
  reason: string;
  notifyTargets: string[];
  requestedBy: string;
  status: ApprovalStatus;
  expiresAt: string;
  decidedBy?: string | null;
  decidedAt?: string | null;
  executionError?: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  action: string;
  target: string;
  before: unknown;
  after: unknown;
  time: string;
}

export interface RiskItem {
  id: string;
  category: RiskCategory;
  severity: "high" | "medium";
  interviewIds: string[];
  personId?: string | null;
  summary: string;
  nextAction: string;
  suggestedBackupIds?: string[];
}

export interface WeekSummary {
  weekBoundsIst: { start: string; end: string };
  totalInterviews: number;
  byStatus: Record<string, number>;
  atRiskCount: number;
  riskIds: string[];
  feedbackMetrics: {
    onTimeRate: number | null;
    onTimeCount: number;
    denominator: number;
    overdueCount: number;
    medianSubmitHours: number | null;
  };
  pendingApprovals: number;
}

export interface IntegrationSummary {
  dbAdapter: string;
  dbConfigured: boolean;
  calendarMode: string;
  calendarConfigured: boolean;
  slackMode: string;
  slackConfigured: boolean;
  llmProvider: string;
  llmModel: string;
  llmKeyConfigured: boolean;
  strictAuth: boolean;
  personaSwitchAllowed: boolean;
}

export interface StudioState {
  ok: true;
  clockIso: string;
  clockIst: string;
  caller: Person;
  roles: Role[];
  people: Person[];
  candidates: Candidate[];
  interviews: Interview[];
  assignments: Assignment[];
  feedbacks: Feedback[];
  reminders: Reminder[];
  approvals: Approval[];
  auditLogs: AuditLog[];
  risks: RiskItem[];
  weekSummary: WeekSummary;
  integrations?: IntegrationSummary;
}

export interface FreeSlot {
  start: string;
  end: string;
  startIst: string;
  endIst: string;
  panelistIds: string[];
}

export interface BackupCandidate {
  person: Person;
  overlapCount: number;
  free: boolean;
  missingCompetencies: string[];
  weeklyLoadCount: number;
}

export interface CitedClaim {
  text: string;
  sourceFeedbackIds: string[];
}

export interface PanelistDebriefView {
  feedbackId: string;
  panelistId: string;
  panelistName: string;
  recommendation: Recommendation | null;
  ratings: Array<{
    competencyId: string;
    competencyName: string;
    score: 1 | 2 | 3 | 4;
    evidence: string;
  }>;
  strengths: string[];
  concerns: string[];
  explanation: string | null;
  flagsExcludedCount: number;
}

export interface DebriefReport {
  interviewId: string;
  candidateName: string;
  roleTitle: string;
  round: string;
  scheduledIst: string;
  panelistViews: PanelistDebriefView[];
  agreements: CitedClaim[];
  disagreements: CitedClaim[];
  missingFeedback: Array<{ panelistId: string; panelistName: string }>;
  needsDetailFeedback: Array<{
    panelistId: string;
    panelistName: string;
    feedbackId: string;
  }>;
  excludedFlaggedCount: number;
  insufficientEvidenceNote: string | null;
}
