import { createHash, randomUUID } from "node:crypto";
import { formatIstDateTime, getIstWeekBounds, type Clock } from "../clock.js";
import type { Repository } from "../db/repository.js";
import {
  assertCanRespondToAssignment,
  assertCanSubmitFeedback,
  assertCoordinator,
  assertInterviewAccess,
  canAccessInterview,
  canViewPanelistFeedback,
} from "../domain/auth.js";
import {
  computeAtRiskThisWeek,
  findBackupPanelists,
  findFreeSlotsForPanelists,
  findPanelistOverlaps,
  intervalsOverlap,
} from "../domain/conflicts.js";
import { buildSourceCitedDebrief, type DebriefReport } from "../domain/debrief.js";
import {
  computeFeedbackMetrics,
  detectProtectedFlags,
  validateFeedback,
  type FeedbackDeadlineMetrics,
  type FeedbackValidationResult,
} from "../domain/feedback-rules.js";
import {
  DomainError,
  type Approval,
  type ApprovalAction,
  type Assignment,
  type Candidate,
  type Feedback,
  type FeedbackRating,
  type Interview,
  type Person,
  type Recommendation,
  type RiskItem,
  type Role,
  type RsvpStatus,
} from "../domain/schemas.js";
import { computeApprovalExpiry } from "../domain/transitions.js";
import type { CalendarAdapter } from "../integrations/calendar.js";
import type { SlackSender } from "../integrations/slack-notify.js";

export interface CoordinatorServiceDeps {
  readonly repo: Repository;
  readonly clock: Clock;
  readonly calendar: CalendarAdapter;
  readonly slack: SlackSender;
}

export interface ApprovalCardSummary {
  readonly approvalId: string;
  readonly action: ApprovalAction;
  readonly interviewId: string;
  readonly interviewVersion: number;
  readonly before: Record<string, unknown>;
  readonly after: Record<string, unknown>;
  readonly reason: string;
  readonly notifyTargets: string[];
  readonly expiresAt: string;
  readonly expiresAtIst: string;
  readonly status: Approval["status"];
}

export function formatApprovalCardText(card: ApprovalCardSummary): string {
  return [
    `*Approval Required (${card.action})* — \`${card.approvalId}\``,
    `• *Interview:* \`${card.interviewId}\` (v${card.interviewVersion})`,
    `• *Before:* ${JSON.stringify(card.before)}`,
    `• *After:* ${JSON.stringify(card.after)}`,
    `• *Reason:* ${card.reason}`,
    `• *Will notify:* ${card.notifyTargets.length > 0 ? card.notifyTargets.join(", ") : "none"}`,
    `• *Expires:* ${card.expiresAtIst}`,
  ].join("\n");
}

export class CoordinatorService {
  private readonly repo: Repository;
  private readonly clock: Clock;
  private readonly calendar: CalendarAdapter;
  private readonly slack: SlackSender;

  constructor(deps: CoordinatorServiceDeps) {
    this.repo = deps.repo;
    this.clock = deps.clock;
    this.calendar = deps.calendar;
    this.slack = deps.slack;
  }

  private async getContextMaps() {
    const [roles, people, candidates, interviews, assignments, feedbacks] = await Promise.all([
      this.repo.listRoles(),
      this.repo.listPeople(),
      this.repo.listCandidates(),
      this.repo.listInterviews(),
      this.repo.listAssignments(),
      this.repo.listFeedbacks(),
    ]);
    return {
      roles,
      people,
      candidates,
      interviews,
      assignments,
      feedbacks,
      roleMap: new Map(roles.map((r) => [r.id, r])),
      peopleMap: new Map(people.map((p) => [p.id, p])),
      candidateMap: new Map(candidates.map((c) => [c.id, c])),
    };
  }

  async listInterviewsForCaller(
    caller: Person,
    filter?: { status?: Interview["status"]; roleId?: string },
  ): Promise<
    Array<{
      interview: Interview;
      candidateName: string;
      roleTitle: string;
      startIst: string;
      endIst: string;
      assignments: Assignment[];
    }>
  > {
    await this.repo.syncTimeDrivenTransitions({ actor: "system:clock", clock: this.clock });
    const { interviews, assignments, roleMap, candidateMap } = await this.getContextMaps();
    const asgByIv = new Map<string, Assignment[]>();
    for (const a of assignments) {
      const list = asgByIv.get(a.interviewId) ?? [];
      list.push(a);
      asgByIv.set(a.interviewId, list);
    }

    return interviews
      .filter((iv) => {
        if (filter?.status && iv.status !== filter.status) return false;
        if (filter?.roleId && iv.roleId !== filter.roleId) return false;
        const role = roleMap.get(iv.roleId);
        if (!role) return false;
        return canAccessInterview(caller, iv, role, asgByIv.get(iv.id) ?? []);
      })
      .map((iv) => ({
        interview: iv,
        candidateName: candidateMap.get(iv.candidateId)?.name ?? iv.candidateId,
        roleTitle: roleMap.get(iv.roleId)?.title ?? iv.roleId,
        startIst: formatIstDateTime(iv.start),
        endIst: formatIstDateTime(iv.end),
        assignments: asgByIv.get(iv.id) ?? [],
      }));
  }

  async getInterviewDetailForCaller(
    caller: Person,
    interviewId: string,
  ): Promise<{
    interview: Interview;
    candidate: Candidate;
    role: Role;
    startIst: string;
    endIst: string;
    assignments: Assignment[];
    visibleFeedbacks: Feedback[];
  }> {
    await this.repo.syncTimeDrivenTransitions({ actor: "system:clock", clock: this.clock });
    const interview = await this.repo.getInterview(interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${interviewId} not found.`);
    }
    const [role, candidate, assignments, feedbacks] = await Promise.all([
      this.repo.getRole(interview.roleId),
      this.repo.getCandidate(interview.candidateId),
      this.repo.listAssignments(interview.id),
      this.repo.listFeedbacks(interview.id),
    ]);
    if (!role || !candidate) {
      throw new DomainError("NOT_FOUND", `Missing role/candidate for ${interviewId}.`);
    }
    assertInterviewAccess(caller, interview, role, assignments);

    const callerOwnFeedback = feedbacks.find((f) => f.panelistId === caller.id);
    const callerComplete = callerOwnFeedback?.status === "complete";
    const visibleFeedbacks = feedbacks.filter((fb) =>
      canViewPanelistFeedback({
        caller,
        interview,
        role,
        assignments,
        targetPanelistId: fb.panelistId,
        callerFeedbackComplete: callerComplete,
      }),
    );

    return {
      interview,
      candidate,
      role,
      startIst: formatIstDateTime(interview.start),
      endIst: formatIstDateTime(interview.end),
      assignments,
      visibleFeedbacks,
    };
  }

  async findConflicts(caller: Person): Promise<{
    risks: RiskItem[];
    overlaps: ReturnType<typeof findPanelistOverlaps>;
    clockIso: string;
    clockIst: string;
  }> {
    await this.repo.syncTimeDrivenTransitions({ actor: "system:clock", clock: this.clock });
    const { interviews, assignments, people, feedbacks, roleMap } = await this.getContextMaps();

    const scopedInterviews =
      caller.kind === "coordinator"
        ? interviews
        : interviews.filter((iv) => {
            const role = roleMap.get(iv.roleId);
            return role ? canAccessInterview(caller, iv, role, assignments) : false;
          });
    const scopedIds = new Set(scopedInterviews.map((i) => i.id));
    const scopedAsgs = assignments.filter((a) => scopedIds.has(a.interviewId));
    const scopedFeedbacks = feedbacks.filter((f) => scopedIds.has(f.interviewId));

    const risks = computeAtRiskThisWeek({
      interviews: scopedInterviews,
      assignments: scopedAsgs,
      people,
      feedbacks: scopedFeedbacks,
      clock: this.clock,
    });
    const overlaps = findPanelistOverlaps(scopedInterviews, scopedAsgs);

    return {
      risks,
      overlaps,
      clockIso: this.clock.nowIso(),
      clockIst: formatIstDateTime(this.clock.nowIso()),
    };
  }

  async findFreeSlots(params: {
    caller: Person;
    panelistIds: string[];
    windowStartIso: string;
    windowEndIso: string;
    durationMinutes: number;
  }): Promise<Array<{ start: string; end: string; startIst: string; endIst: string }>> {
    if (params.caller.kind === "panelist" && !params.panelistIds.includes(params.caller.id)) {
      throw new DomainError("FORBIDDEN", "Panelists may only inspect slots including themselves.");
    }
    const [interviews, assignments] = await Promise.all([
      this.repo.listInterviews(),
      this.repo.listAssignments(),
    ]);
    return findFreeSlotsForPanelists({
      panelistIds: params.panelistIds,
      windowStartIso: params.windowStartIso,
      windowEndIso: params.windowEndIso,
      durationMinutes: params.durationMinutes,
      interviews,
      assignments,
    }).map((slot) => ({
      ...slot,
      startIst: formatIstDateTime(slot.start),
      endIst: formatIstDateTime(slot.end),
    }));
  }

  async findBackupPanelist(params: {
    caller: Person;
    interviewId: string;
    declinedPersonId: string;
  }): Promise<{
    interviewId: string;
    declinedPersonId: string;
    requiredCompetencies: string[];
    backups: Array<{ id: string; name: string; email: string; competencyIds: string[] }>;
  }> {
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    const [role, assignments, people, interviews] = await Promise.all([
      this.repo.getRole(interview.roleId),
      this.repo.listAssignments(),
      this.repo.listPeople(),
      this.repo.listInterviews(),
    ]);
    if (!role) {
      throw new DomainError("NOT_FOUND", `Role ${interview.roleId} not found.`);
    }
    assertInterviewAccess(params.caller, interview, role, assignments);

    const targetAssignment = assignments.find(
      (a) => a.interviewId === params.interviewId && a.personId === params.declinedPersonId,
    );
    if (!targetAssignment) {
      throw new DomainError(
        "NOT_FOUND",
        `Assignment for ${params.declinedPersonId} on ${params.interviewId} not found.`,
      );
    }

    const backups = findBackupPanelists({
      interview,
      focusCompetencyIds: targetAssignment.focusCompetencyIds,
      excludePersonIds: [params.declinedPersonId],
      people,
      interviews,
      assignments,
    });

    return {
      interviewId: interview.id,
      declinedPersonId: params.declinedPersonId,
      requiredCompetencies: targetAssignment.focusCompetencyIds,
      backups: backups.map((b) => ({
        id: b.id,
        name: b.name,
        email: b.email,
        competencyIds: b.competencyIds,
      })),
    };
  }

  async respondToAssignment(params: {
    caller: Person;
    interviewId: string;
    personId: string;
    rsvp: RsvpStatus;
  }): Promise<{
    interview: Interview;
    assignment: Assignment;
    suggestedBackups: Array<{ id: string; name: string }>;
  }> {
    const assignments = await this.repo.listAssignments(params.interviewId);
    const target = assignments.find((a) => a.personId === params.personId);
    if (!target) {
      throw new DomainError(
        "NOT_FOUND",
        `Assignment for ${params.personId} on ${params.interviewId} not found.`,
      );
    }
    assertCanRespondToAssignment(params.caller, target);

    const updated = await this.repo.respondToAssignment({
      interviewId: params.interviewId,
      personId: params.personId,
      rsvp: params.rsvp,
      actor: params.caller.id,
      clock: this.clock,
    });

    let suggestedBackups: Array<{ id: string; name: string }> = [];
    if (params.rsvp === "declined") {
      const [people, interviews, allAsgs] = await Promise.all([
        this.repo.listPeople(),
        this.repo.listInterviews(),
        this.repo.listAssignments(),
      ]);
      suggestedBackups = findBackupPanelists({
        interview: updated.interview,
        focusCompetencyIds: updated.assignment.focusCompetencyIds,
        excludePersonIds: [params.personId],
        people,
        interviews,
        assignments: allAsgs,
      }).map((b) => ({ id: b.id, name: b.name }));
    }

    return { ...updated, suggestedBackups };
  }

  async createApprovalProposal(params: {
    caller: Person;
    action: ApprovalAction;
    interviewId: string;
    proposedChanges: Record<string, unknown>;
    reason: string;
    notifyTargets: string[];
    idempotencyKey?: string;
  }): Promise<{ approval: Approval; card: ApprovalCardSummary }> {
    assertCoordinator(params.caller);
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    if (interview.status === "cancelled" || interview.status === "completed") {
      throw new DomainError(
        "INVARIANT_VIOLATION",
        `Cannot propose ${params.action} for ${interview.status} interview ${interview.id}.`,
      );
    }

    const createdAt = this.clock.nowIso();
    const expiresAt = computeApprovalExpiry(createdAt, interview.start);
    if (Date.parse(expiresAt) <= this.clock.nowMs()) {
      throw new DomainError("EXPIRED", `Interview ${interview.id} has already started.`);
    }

    const idempotencyKey =
      params.idempotencyKey ??
      `ap:${params.action}:${interview.id}:v${interview.version}:${createHash("sha256")
        .update(JSON.stringify(params.proposedChanges))
        .digest("hex")
        .slice(0, 12)}`;

    const approval: Approval = {
      id: `ap-${randomUUID().slice(0, 8)}`,
      idempotencyKey,
      action: params.action,
      interviewId: interview.id,
      interviewVersion: interview.version,
      proposedChanges: params.proposedChanges,
      reason: params.reason,
      notifyTargets: params.notifyTargets,
      requestedBy: params.caller.id,
      status: "pending",
      expiresAt,
      decidedBy: null,
      decidedAt: null,
      executionError: null,
      createdAt,
    };

    const persisted = await this.repo.createApproval({
      approval,
      actor: params.caller.id,
      clock: this.clock,
    });

    const card: ApprovalCardSummary = {
      approvalId: persisted.id,
      action: persisted.action,
      interviewId: persisted.interviewId,
      interviewVersion: persisted.interviewVersion,
      before: (persisted.proposedChanges.before as Record<string, unknown>) ?? {},
      after: (persisted.proposedChanges.after as Record<string, unknown>) ?? {},
      reason: persisted.reason,
      notifyTargets: persisted.notifyTargets,
      expiresAt: persisted.expiresAt,
      expiresAtIst: formatIstDateTime(persisted.expiresAt),
      status: persisted.status,
    };

    return { approval: persisted, card };
  }

  async proposePanelistChange(params: {
    caller: Person;
    interviewId: string;
    fromPersonId: string;
    toPersonId: string;
    reason: string;
    idempotencyKey?: string;
  }): Promise<{ approval: Approval; card: ApprovalCardSummary }> {
    assertCoordinator(params.caller);
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    const [assignments, people, interviews] = await Promise.all([
      this.repo.listAssignments(),
      this.repo.listPeople(),
      this.repo.listInterviews(),
    ]);
    const currentAsg = assignments.find(
      (a) => a.interviewId === params.interviewId && a.personId === params.fromPersonId,
    );
    if (!currentAsg) {
      throw new DomainError(
        "NOT_FOUND",
        `Panelist ${params.fromPersonId} is not assigned to ${params.interviewId}.`,
      );
    }

    const validBackups = findBackupPanelists({
      interview,
      focusCompetencyIds: currentAsg.focusCompetencyIds,
      excludePersonIds: [params.fromPersonId],
      people,
      interviews,
      assignments,
    });
    if (!validBackups.some((b) => b.id === params.toPersonId)) {
      throw new DomainError(
        "CONFLICT",
        `Backup ${params.toPersonId} is not active, free, and qualified for ${currentAsg.focusCompetencyIds.join(", ")}.`,
      );
    }

    return this.createApprovalProposal({
      caller: params.caller,
      action: "panelist_change",
      interviewId: interview.id,
      proposedChanges: {
        fromPersonId: params.fromPersonId,
        toPersonId: params.toPersonId,
        before: { panelist: params.fromPersonId, rsvp: currentAsg.rsvp },
        after: { panelist: params.toPersonId, rsvp: "pending" },
      },
      reason: params.reason,
      notifyTargets: [params.fromPersonId, params.toPersonId],
      idempotencyKey: params.idempotencyKey,
    });
  }

  async proposeReschedule(params: {
    caller: Person;
    interviewId: string;
    newStart: string;
    newEnd: string;
    reason: string;
    idempotencyKey?: string;
  }): Promise<{ approval: Approval; card: ApprovalCardSummary }> {
    assertCoordinator(params.caller);
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    if (Date.parse(params.newStart) >= Date.parse(params.newEnd)) {
      throw new DomainError("VALIDATION_ERROR", "newStart must be before newEnd.");
    }
    const [assignments, interviews, candidate] = await Promise.all([
      this.repo.listAssignments(),
      this.repo.listInterviews(),
      this.repo.getCandidate(interview.candidateId),
    ]);
    const interviewMap = new Map(interviews.map((i) => [i.id, i]));
    const activeAssignees = assignments.filter(
      (a) => a.interviewId === interview.id && a.rsvp !== "declined",
    );

    for (const asg of activeAssignees) {
      const conflict = assignments.find((otherAsg) => {
        if (otherAsg.personId !== asg.personId || otherAsg.rsvp === "declined") return false;
        const otherIv = interviewMap.get(otherAsg.interviewId);
        if (!otherIv || otherIv.id === interview.id || otherIv.status === "cancelled") return false;
        return intervalsOverlap(params.newStart, params.newEnd, otherIv.start, otherIv.end);
      });
      if (conflict) {
        throw new DomainError(
          "CONFLICT",
          `Panelist ${asg.personId} has a conflicting interview (${conflict.interviewId}) in the proposed slot.`,
        );
      }
    }

    const notifyTargets = [
      ...activeAssignees.map((a) => a.personId),
      ...(candidate ? [candidate.email] : []),
    ];

    return this.createApprovalProposal({
      caller: params.caller,
      action: "reschedule",
      interviewId: interview.id,
      proposedChanges: {
        newStart: params.newStart,
        newEnd: params.newEnd,
        before: { startIst: formatIstDateTime(interview.start), endIst: formatIstDateTime(interview.end) },
        after: { startIst: formatIstDateTime(params.newStart), endIst: formatIstDateTime(params.newEnd) },
      },
      reason: params.reason,
      notifyTargets,
      idempotencyKey: params.idempotencyKey,
    });
  }

  async proposeCancelInterview(params: {
    caller: Person;
    interviewId: string;
    reason: string;
    idempotencyKey?: string;
  }): Promise<{ approval: Approval; card: ApprovalCardSummary }> {
    assertCoordinator(params.caller);
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    const [assignments, candidate] = await Promise.all([
      this.repo.listAssignments(interview.id),
      this.repo.getCandidate(interview.candidateId),
    ]);
    const notifyTargets = [
      ...assignments.filter((a) => a.rsvp !== "declined").map((a) => a.personId),
      ...(candidate ? [candidate.email] : []),
    ];
    return this.createApprovalProposal({
      caller: params.caller,
      action: "cancel_interview",
      interviewId: interview.id,
      proposedChanges: {
        before: { status: interview.status },
        after: { status: "cancelled" },
      },
      reason: params.reason,
      notifyTargets,
      idempotencyKey: params.idempotencyKey,
    });
  }

  /**
   * Decides and atomically executes an approval.
   * - Coordinator-only authorization
   * - Re-checks expiry, interview version, status, and conflicts
   * - Rejection mutates nothing except the approval record
   * - Calendar write failure records `failed_pending_retry`, notifies coordinator, and throws without reporting success
   */
  async executeApprovalDecision(params: {
    caller: Person;
    approvalId: string;
    decision: "approve" | "reject";
  }): Promise<{
    approval: Approval;
    interview: Interview;
    calendarSynced: boolean;
  }> {
    assertCoordinator(params.caller);
    const claimed = await this.repo.decideAndClaimApproval({
      approvalId: params.approvalId,
      decision: params.decision,
      decidedBy: params.caller.id,
      clock: this.clock,
    });

    if (params.decision === "reject") {
      return {
        approval: claimed.approval,
        interview: claimed.interview,
        calendarSynced: false,
      };
    }

    const { approval, interview } = claimed;
    try {
      let updatedInterview = interview;
      const people = await this.repo.listPeople();
      const peopleMap = new Map(people.map((p) => [p.id, p]));

      if (approval.action === "panelist_change") {
        const fromPersonId = String(approval.proposedChanges.fromPersonId ?? "");
        const toPersonId = String(approval.proposedChanges.toPersonId ?? "");
        const [assignments, interviews] = await Promise.all([
          this.repo.listAssignments(),
          this.repo.listInterviews(),
        ]);
        const oldAsg = assignments.find(
          (a) => a.interviewId === interview.id && a.personId === fromPersonId,
        );
        if (!oldAsg) {
          throw new DomainError("CONFLICT", `Original assignment ${fromPersonId} no longer exists.`);
        }
        const validBackups = findBackupPanelists({
          interview,
          focusCompetencyIds: oldAsg.focusCompetencyIds,
          excludePersonIds: [fromPersonId],
          people,
          interviews,
          assignments,
        });
        if (!validBackups.some((b) => b.id === toPersonId)) {
          throw new DomainError(
            "CONFLICT",
            `Backup ${toPersonId} developed a conflict or lost eligibility before approval executed.`,
          );
        }

        const attendeeEmails = assignments
          .filter(
            (a) =>
              a.interviewId === interview.id &&
              a.personId !== fromPersonId &&
              a.rsvp !== "declined",
          )
          .map((a) => peopleMap.get(a.personId)?.email)
          .filter((e): e is string => Boolean(e));
        const newEmail = peopleMap.get(toPersonId)?.email;
        if (newEmail) attendeeEmails.push(newEmail);

        await this.calendar.upsertEvent({
          idempotencyKey: `cal:${approval.idempotencyKey}`,
          eventId: interview.calendarEventId ?? undefined,
          summary: `${interview.round} (${interview.id})`,
          start: interview.start,
          end: interview.end,
          attendees: attendeeEmails,
        });

        const swapped = await this.repo.applyPanelistSwap({
          interviewId: interview.id,
          expectedVersion: approval.interviewVersion,
          fromPersonId,
          toPersonId,
          actor: params.caller.id,
          clock: this.clock,
        });
        updatedInterview = swapped.interview;
      } else if (approval.action === "reschedule") {
        const newStart = String(approval.proposedChanges.newStart ?? "");
        const newEnd = String(approval.proposedChanges.newEnd ?? "");
        const assignments = await this.repo.listAssignments(interview.id);
        const attendeeEmails = assignments
          .filter((a) => a.rsvp !== "declined")
          .map((a) => peopleMap.get(a.personId)?.email)
          .filter((e): e is string => Boolean(e));

        const calRes = await this.calendar.upsertEvent({
          idempotencyKey: `cal:${approval.idempotencyKey}`,
          eventId: interview.calendarEventId ?? undefined,
          summary: `${interview.round} (${interview.id})`,
          start: newStart,
          end: newEnd,
          attendees: attendeeEmails,
        });

        updatedInterview = await this.repo.applyReschedule({
          interviewId: interview.id,
          expectedVersion: approval.interviewVersion,
          newStart,
          newEnd,
          calendarEventId: calRes.eventId,
          actor: params.caller.id,
          clock: this.clock,
        });
      } else if (approval.action === "cancel_interview") {
        if (interview.calendarEventId) {
          await this.calendar.cancelEvent({
            idempotencyKey: `cal:${approval.idempotencyKey}`,
            eventId: interview.calendarEventId,
          });
        }
        updatedInterview = await this.repo.applyCancelInterview({
          interviewId: interview.id,
          expectedVersion: approval.interviewVersion,
          actor: params.caller.id,
          clock: this.clock,
        });
      } else if (approval.action === "calendar_write") {
        const meetingLink = String(
          approval.proposedChanges.meetingLink ?? `https://meet.example.test/${interview.id}`,
        );
        const assignments = await this.repo.listAssignments(interview.id);
        const attendeeEmails = assignments
          .filter((a) => a.rsvp !== "declined")
          .map((a) => peopleMap.get(a.personId)?.email)
          .filter((e): e is string => Boolean(e));
        const calRes = await this.calendar.upsertEvent({
          idempotencyKey: `cal:${approval.idempotencyKey}`,
          eventId: interview.calendarEventId ?? undefined,
          summary: `${interview.round} (${interview.id})`,
          start: interview.start,
          end: interview.end,
          attendees: attendeeEmails,
        });
        updatedInterview = await this.repo.updateInterviewMeetingLink({
          interviewId: interview.id,
          expectedVersion: approval.interviewVersion,
          meetingLink,
          calendarEventId: calRes.eventId,
          actor: params.caller.id,
          clock: this.clock,
        });
      } else if (approval.action === "candidate_message") {
        const channel = String(approval.proposedChanges.channel ?? "candidate-outbox");
        const text = String(approval.proposedChanges.text ?? "");
        await this.slack.postMessage({
          channel,
          text,
          idempotencyKey: `msg:${approval.idempotencyKey}`,
        });
      }

      const completed = await this.repo.finalizeApprovalExecution({
        approvalId: approval.id,
        status: "completed",
        actor: params.caller.id,
        clock: this.clock,
      });

      return {
        approval: completed,
        interview: updatedInterview,
        calendarSynced: true,
      };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      await this.repo.finalizeApprovalExecution({
        approvalId: approval.id,
        status: "failed_pending_retry",
        executionError: errorMessage,
        actor: params.caller.id,
        clock: this.clock,
      });

      // Notify coordinator on failure; never report success
      const coordChannel = process.env.SLACK_COORDINATOR_CHANNEL_ID || "C_COORD";
      await this.slack
        .postMessage({
          channel: coordChannel,
          text: `Approval \`${approval.id}\` (${approval.action} on \`${approval.interviewId}\`) failed during execution and is marked \`failed_pending_retry\`: ${errorMessage}`,
          idempotencyKey: `ap-fail:${approval.id}`,
        })
        .catch(() => {});

      throw new DomainError(
        "INTEGRATION_ERROR",
        `Approval ${approval.id} failed and is pending retry: ${errorMessage}`,
        { approvalId: approval.id, status: "failed_pending_retry" },
      );
    }
  }

  async retryPendingApprovals(caller: Person): Promise<{
    retried: string[];
    completed: string[];
    stillFailing: Array<{ id: string; error: string }>;
  }> {
    assertCoordinator(caller);
    const approvals = await this.repo.listApprovals();
    const pendingRetry = approvals.filter((a) => a.status === "failed_pending_retry");
    const retried: string[] = [];
    const completed: string[] = [];
    const stillFailing: Array<{ id: string; error: string }> = [];

    for (const ap of pendingRetry) {
      retried.push(ap.id);
      try {
        await this.executeApprovalDecision({
          caller,
          approvalId: ap.id,
          decision: "approve",
        });
        completed.push(ap.id);
      } catch (err) {
        stillFailing.push({
          id: ap.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { retried, completed, stillFailing };
  }

  /**
   * Direct coordinator-approved execution helper used when `eve`'s own HITL
   * approval gate already obtained coordinator approval for a single tool call.
   */
  async executeApprovedPanelistSwapDirect(params: {
    caller: Person;
    interviewId: string;
    fromPersonId: string;
    toPersonId: string;
    reason: string;
    idempotencyKey: string;
  }): Promise<{ approval: Approval; interview: Interview }> {
    const existing = await this.repo.getApprovalByIdempotencyKey(params.idempotencyKey);
    if (existing && existing.status === "completed") {
      const interview = await this.repo.getInterview(params.interviewId);
      if (!interview) throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      return { approval: existing, interview };
    }
    const proposal =
      existing ??
      (
        await this.proposePanelistChange({
          caller: params.caller,
          interviewId: params.interviewId,
          fromPersonId: params.fromPersonId,
          toPersonId: params.toPersonId,
          reason: params.reason,
          idempotencyKey: params.idempotencyKey,
        })
      ).approval;

    const executed = await this.executeApprovalDecision({
      caller: params.caller,
      approvalId: proposal.id,
      decision: "approve",
    });
    return { approval: executed.approval, interview: executed.interview };
  }

  async executeApprovedRescheduleDirect(params: {
    caller: Person;
    interviewId: string;
    newStart: string;
    newEnd: string;
    reason: string;
    idempotencyKey: string;
  }): Promise<{ approval: Approval; interview: Interview }> {
    const existing = await this.repo.getApprovalByIdempotencyKey(params.idempotencyKey);
    if (existing && existing.status === "completed") {
      const interview = await this.repo.getInterview(params.interviewId);
      if (!interview) throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      return { approval: existing, interview };
    }
    const proposal =
      existing ??
      (
        await this.proposeReschedule({
          caller: params.caller,
          interviewId: params.interviewId,
          newStart: params.newStart,
          newEnd: params.newEnd,
          reason: params.reason,
          idempotencyKey: params.idempotencyKey,
        })
      ).approval;

    const executed = await this.executeApprovalDecision({
      caller: params.caller,
      approvalId: proposal.id,
      decision: "approve",
    });
    return { approval: executed.approval, interview: executed.interview };
  }

  async executeApprovedCancelDirect(params: {
    caller: Person;
    interviewId: string;
    reason: string;
    idempotencyKey: string;
  }): Promise<{ approval: Approval; interview: Interview }> {
    const existing = await this.repo.getApprovalByIdempotencyKey(params.idempotencyKey);
    if (existing && existing.status === "completed") {
      const interview = await this.repo.getInterview(params.interviewId);
      if (!interview) throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      return { approval: existing, interview };
    }
    const proposal =
      existing ??
      (
        await this.proposeCancelInterview({
          caller: params.caller,
          interviewId: params.interviewId,
          reason: params.reason,
          idempotencyKey: params.idempotencyKey,
        })
      ).approval;

    const executed = await this.executeApprovalDecision({
      caller: params.caller,
      approvalId: proposal.id,
      decision: "approve",
    });
    return { approval: executed.approval, interview: executed.interview };
  }

  async submitFeedback(params: {
    caller: Person;
    interviewId: string;
    panelistId: string;
    rawText?: string;
    ratings?: FeedbackRating[];
    strengths?: string[];
    concerns?: string[];
    recommendation?: Recommendation | null;
    explanation?: string | null;
    confirm?: boolean;
  }): Promise<{
    feedback: Feedback;
    validation: FeedbackValidationResult;
    flaggedProtectedContent: boolean;
  }> {
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    if (interview.status === "cancelled") {
      throw new DomainError("INVARIANT_VIOLATION", `Interview ${interview.id} is cancelled.`);
    }
    const [role, assignments, existing] = await Promise.all([
      this.repo.getRole(interview.roleId),
      this.repo.listAssignments(interview.id),
      this.repo.getFeedback(interview.id, params.panelistId),
    ]);
    if (!role) {
      throw new DomainError("NOT_FOUND", `Role ${interview.roleId} not found.`);
    }
    assertCanSubmitFeedback(params.caller, interview, assignments, params.panelistId);
    const assignment = assignments.find((a) => a.personId === params.panelistId)!;

    const structuredChanged =
      existing !== null &&
      (params.ratings !== undefined ||
        params.strengths !== undefined ||
        params.concerns !== undefined ||
        params.recommendation !== undefined ||
        params.explanation !== undefined);

    const nextRatings = params.ratings ?? existing?.ratings ?? [];
    const nextStrengths = params.strengths ?? existing?.strengths ?? [];
    const nextConcerns = params.concerns ?? existing?.concerns ?? [];
    const nextRec =
      params.recommendation !== undefined ? params.recommendation : (existing?.recommendation ?? null);
    const nextExplanation =
      params.explanation !== undefined ? params.explanation : (existing?.explanation ?? null);

    // Any structured edit invalidates prior confirmation (Section 12.1)
    let nextConfirmedAt: string | null = structuredChanged
      ? null
      : (existing?.confirmedAt ?? null);
    if (params.confirm === true) {
      nextConfirmedAt = this.clock.nowIso();
    }

    const rawText = existing ? existing.rawText : (params.rawText ?? "");
    const combinedText = [
      rawText,
      ...nextRatings.map((r) => r.evidence),
      ...nextStrengths,
      ...nextConcerns,
      nextExplanation ?? "",
    ].join(" ");
    const flags = detectProtectedFlags(combinedText);

    const preliminaryCheck = validateFeedback({
      feedback: {
        rawText,
        ratings: nextRatings,
        strengths: nextStrengths,
        concerns: nextConcerns,
        recommendation: nextRec,
        explanation: nextExplanation,
        followUpRounds: existing?.followUpRounds ?? 0,
        confirmedAt: nextConfirmedAt,
      },
      assignment,
      competencies: role.competencies,
    });

    if (params.confirm === true && preliminaryCheck.status !== "complete") {
      nextConfirmedAt = null;
    }

    const followUpRounds =
      existing && preliminaryCheck.status !== "complete" && params.confirm !== true
        ? Math.min(2, existing.followUpRounds + 1)
        : (existing?.followUpRounds ?? 0);

    const finalCheck = validateFeedback({
      feedback: {
        rawText,
        ratings: nextRatings,
        strengths: nextStrengths,
        concerns: nextConcerns,
        recommendation: nextRec,
        explanation: nextExplanation,
        followUpRounds,
        confirmedAt: nextConfirmedAt,
      },
      assignment,
      competencies: role.competencies,
    });

    const persisted = await this.repo.upsertFeedback({
      feedback: {
        id: existing?.id ?? `fb-${randomUUID().slice(0, 8)}`,
        interviewId: interview.id,
        panelistId: params.panelistId,
        rawText,
        ratings: nextRatings,
        strengths: nextStrengths,
        concerns: nextConcerns,
        recommendation: nextRec,
        explanation: nextExplanation,
        flags,
        status: finalCheck.status,
        followUpRounds,
        confirmedAt: nextConfirmedAt,
        updatedAt: this.clock.nowIso(),
      },
      actor: params.caller.id,
      clock: this.clock,
    });

    return {
      feedback: persisted,
      validation: finalCheck,
      flaggedProtectedContent: flags.length > 0,
    };
  }

  async getFeedbackStatus(params: {
    caller: Person;
    interviewId: string;
    panelistId?: string;
  }): Promise<{
    interviewId: string;
    items: Array<{
      panelistId: string;
      status: Feedback["status"];
      followUpRounds: number;
      flags: string[];
      validation: FeedbackValidationResult;
      feedback: Feedback | null;
    }>;
  }> {
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    const [role, assignments, feedbacks] = await Promise.all([
      this.repo.getRole(interview.roleId),
      this.repo.listAssignments(interview.id),
      this.repo.listFeedbacks(interview.id),
    ]);
    if (!role) {
      throw new DomainError("NOT_FOUND", `Role ${interview.roleId} not found.`);
    }
    assertInterviewAccess(params.caller, interview, role, assignments);

    const callerFb = feedbacks.find((f) => f.panelistId === params.caller.id);
    const callerComplete = callerFb?.status === "complete";
    const fbMap = new Map(feedbacks.map((f) => [f.panelistId, f]));

    const targetAssignments = assignments.filter((a) => {
      if (a.rsvp === "declined") return false;
      if (params.panelistId && a.personId !== params.panelistId) return false;
      return canViewPanelistFeedback({
        caller: params.caller,
        interview,
        role,
        assignments,
        targetPanelistId: a.personId,
        callerFeedbackComplete: callerComplete,
      });
    });

    return {
      interviewId: interview.id,
      items: targetAssignments.map((a) => {
        const fb = fbMap.get(a.personId) ?? null;
        const validation = validateFeedback({
          feedback: fb,
          assignment: a,
          competencies: role.competencies,
        });
        return {
          panelistId: a.personId,
          status: validation.status,
          followUpRounds: fb?.followUpRounds ?? 0,
          flags: validation.flags,
          validation,
          feedback: fb,
        };
      }),
    };
  }

  async buildDebrief(params: { caller: Person; interviewId: string }): Promise<DebriefReport> {
    if (params.caller.kind === "panelist") {
      throw new DomainError(
        "FORBIDDEN",
        "Debriefs are restricted to coordinators and the role's hiring manager.",
      );
    }
    const interview = await this.repo.getInterview(params.interviewId);
    if (!interview) {
      throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
    }
    const [role, candidate, assignments, feedbacks, people] = await Promise.all([
      this.repo.getRole(interview.roleId),
      this.repo.getCandidate(interview.candidateId),
      this.repo.listAssignments(interview.id),
      this.repo.listFeedbacks(interview.id),
      this.repo.listPeople(),
    ]);
    if (!role || !candidate) {
      throw new DomainError("NOT_FOUND", `Missing role or candidate for ${interview.id}.`);
    }
    assertInterviewAccess(params.caller, interview, role, assignments);

    return buildSourceCitedDebrief({
      interview,
      candidate,
      role,
      assignments,
      feedbacks,
      people,
    });
  }

  async getWeekSummary(caller: Person): Promise<{
    weekStartIst: string;
    weekEndIst: string;
    totalInterviews: number;
    byStatus: Record<string, number>;
    atRiskCount: number;
    riskIds: string[];
    feedbackMetrics: FeedbackDeadlineMetrics;
  }> {
    if (caller.kind === "panelist") {
      throw new DomainError("FORBIDDEN", "Weekly summaries are for coordinators and hiring managers.");
    }
    await this.repo.syncTimeDrivenTransitions({ actor: "system:clock", clock: this.clock });
    const bounds = getIstWeekBounds(this.clock);
    const { interviews, assignments, people, feedbacks, roleMap } = await this.getContextMaps();

    const scopedInterviews = interviews.filter((iv) => {
      if (iv.start < bounds.startUtc || iv.start > bounds.endUtc) return false;
      if (caller.kind === "coordinator") return true;
      return roleMap.get(iv.roleId)?.hiringManagerId === caller.id;
    });

    const ids = new Set(scopedInterviews.map((i) => i.id));
    const scopedAsgs = assignments.filter((a) => ids.has(a.interviewId));
    const scopedFeedbacks = feedbacks.filter((f) => ids.has(f.interviewId));

    const byStatus: Record<string, number> = {};
    for (const iv of scopedInterviews) {
      byStatus[iv.status] = (byStatus[iv.status] ?? 0) + 1;
    }

    const risks = computeAtRiskThisWeek({
      interviews: scopedInterviews,
      assignments: scopedAsgs,
      people,
      feedbacks: scopedFeedbacks,
      clock: this.clock,
    });
    const feedbackMetrics = computeFeedbackMetrics(
      scopedInterviews,
      scopedAsgs,
      scopedFeedbacks,
      this.clock,
    );

    return {
      weekStartIst: formatIstDateTime(bounds.startUtc),
      weekEndIst: formatIstDateTime(bounds.endUtc),
      totalInterviews: scopedInterviews.length,
      byStatus,
      atRiskCount: risks.length,
      riskIds: risks.map((r) => r.id),
      feedbackMetrics,
    };
  }

  async sendInternalMessage(params: {
    caller: Person;
    channel: string;
    text: string;
    idempotencyKey: string;
    interviewId?: string;
    personId?: string;
    reminderType?: string;
  }): Promise<{ sent: boolean; deduplicated: boolean; skippedReason?: string }> {
    assertCoordinator(params.caller);
    if (params.interviewId) {
      const iv = await this.repo.getInterview(params.interviewId);
      if (!iv) {
        throw new DomainError("NOT_FOUND", `Interview ${params.interviewId} not found.`);
      }
      if (iv.status === "cancelled") {
        await this.repo.cancelQueuedRemindersForInterview({
          interviewId: iv.id,
          actor: params.caller.id,
          clock: this.clock,
        });
        return { sent: false, deduplicated: false, skippedReason: "interview_cancelled" };
      }
    }

    const res = await this.slack.postMessage({
      channel: params.channel,
      text: params.text,
      idempotencyKey: params.idempotencyKey,
    });

    if (params.interviewId && params.personId && params.reminderType) {
      await this.repo.upsertReminder({
        reminder: {
          id: `rem-${randomUUID().slice(0, 8)}`,
          uniqueKey: params.idempotencyKey,
          interviewId: params.interviewId,
          personId: params.personId,
          type: params.reminderType,
          status: "sent",
          attempts: 1,
          nextRetryAt: null,
          lastError: null,
          updatedAt: this.clock.nowIso(),
        },
        actor: params.caller.id,
        clock: this.clock,
      });
    }

    return { sent: true, deduplicated: res.deduplicated };
  }
}
