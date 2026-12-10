import { addHoursIso, formatIstDateTime, type Clock } from "../clock.js";
import type {
  Assignment,
  Feedback,
  Interview,
  Person,
  RiskItem,
} from "./schemas.js";

export function intervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  const a0 = Date.parse(startA);
  const a1 = Date.parse(endA);
  const b0 = Date.parse(startB);
  const b1 = Date.parse(endB);
  return a0 < b1 && b0 < a1;
}

export interface OverlapConflict {
  readonly id: string;
  readonly personId: string;
  readonly interviewAId: string;
  readonly interviewBId: string;
}

/**
 * Finds overlapping active (non-declined) interviews per panelist.
 * Per Section 12.3, each overlapping interview pair produces ONE conflict ID.
 */
export function findPanelistOverlaps(
  interviews: readonly Interview[],
  assignments: readonly Assignment[],
): OverlapConflict[] {
  const interviewMap = new Map(interviews.map((i) => [i.id, i]));
  const byPerson = new Map<string, Interview[]>();

  for (const assignment of assignments) {
    if (assignment.rsvp === "declined") continue;
    const interview = interviewMap.get(assignment.interviewId);
    if (!interview || interview.status === "cancelled") continue;
    const list = byPerson.get(assignment.personId) ?? [];
    list.push(interview);
    byPerson.set(assignment.personId, list);
  }

  const conflicts: OverlapConflict[] = [];
  for (const [personId, list] of [...byPerson.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sorted = [...list].sort((a, b) => a.id.localeCompare(b.id));
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const intA = sorted[i]!;
        const intB = sorted[j]!;
        if (intervalsOverlap(intA.start, intA.end, intB.start, intB.end)) {
          conflicts.push({
            id: `risk-overlap:${personId}:${intA.id}:${intB.id}`,
            personId,
            interviewAId: intA.id,
            interviewBId: intB.id,
          });
        }
      }
    }
  }

  return conflicts;
}

/**
 * Returns active panelists who are:
 * 1) not already actively assigned to `interview`
 * 2) free during [interview.start, interview.end] (no overlapping non-cancelled, non-declined assignment)
 * 3) skilled in ALL `focusCompetencyIds` required for the slot
 */
export function findBackupPanelists(params: {
  interview: Interview;
  focusCompetencyIds: readonly string[];
  excludePersonIds?: readonly string[];
  people: readonly Person[];
  interviews: readonly Interview[];
  assignments: readonly Assignment[];
}): Person[] {
  const { interview, focusCompetencyIds, excludePersonIds = [], people, interviews, assignments } =
    params;

  const excluded = new Set(excludePersonIds);
  const interviewMap = new Map(interviews.map((i) => [i.id, i]));

  const currentAssignees = new Set(
    assignments
      .filter((a) => a.interviewId === interview.id && a.rsvp !== "declined")
      .map((a) => a.personId),
  );

  return people
    .filter((person) => {
      if (!person.active || person.kind !== "panelist") return false;
      if (excluded.has(person.id) || currentAssignees.has(person.id)) return false;

      const skillSet = new Set(person.competencyIds);
      if (!focusCompetencyIds.every((comp) => skillSet.has(comp))) return false;

      const hasOverlap = assignments.some((a) => {
        if (a.personId !== person.id || a.rsvp === "declined") return false;
        const other = interviewMap.get(a.interviewId);
        if (!other || other.id === interview.id || other.status === "cancelled") return false;
        return intervalsOverlap(interview.start, interview.end, other.start, other.end);
      });

      return !hasOverlap;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function findFreeSlotsForPanelists(params: {
  panelistIds: readonly string[];
  windowStartIso: string;
  windowEndIso: string;
  durationMinutes: number;
  interviews: readonly Interview[];
  assignments: readonly Assignment[];
}): Array<{ start: string; end: string }> {
  const { panelistIds, windowStartIso, windowEndIso, durationMinutes, interviews, assignments } =
    params;
  const interviewMap = new Map(interviews.map((i) => [i.id, i]));
  const panelistSet = new Set(panelistIds);

  const busyIntervals: Array<{ start: string; end: string }> = [];
  for (const a of assignments) {
    if (!panelistSet.has(a.personId) || a.rsvp === "declined") continue;
    const iv = interviewMap.get(a.interviewId);
    if (!iv || iv.status === "cancelled") continue;
    busyIntervals.push({ start: iv.start, end: iv.end });
  }

  const durationMs = durationMinutes * 60 * 1000;
  const stepMs = 30 * 60 * 1000;
  const startMs = Date.parse(windowStartIso);
  const endMs = Date.parse(windowEndIso);
  const slots: Array<{ start: string; end: string }> = [];

  for (let cursor = startMs; cursor + durationMs <= endMs; cursor += stepMs) {
    const slotStart = new Date(cursor).toISOString();
    const slotEnd = new Date(cursor + durationMs).toISOString();
    const istHour = new Date(cursor + 5.5 * 60 * 60 * 1000).getUTCHours();
    if (istHour < 9 || istHour >= 18) continue;

    const busy = busyIntervals.some((b) => intervalsOverlap(slotStart, slotEnd, b.start, b.end));
    if (!busy) {
      slots.push({ start: slotStart, end: slotEnd });
    }
  }
  return slots;
}

export interface RiskComputationInput {
  readonly interviews: readonly Interview[];
  readonly assignments: readonly Assignment[];
  readonly people: readonly Person[];
  readonly feedbacks: readonly Feedback[];
  readonly clock: Clock;
}

/**
 * Deterministic "At risk this week" calculator (Sections 9 & 12):
 * 1) Pending RSVP within 24h
 * 2) Declined assignment with valid backup
 * 3) Declined assignment with no backup
 * 4) Overlapping interview pair for one panelist (1 risk per pair)
 * 5) Upcoming interview with missing meeting link
 * 6) Feedback missing >24h after interview end (non-cancelled)
 * 7) Feedback with status `needs_detail` (non-cancelled)
 */
export function computeAtRiskThisWeek(input: RiskComputationInput): RiskItem[] {
  const { interviews, assignments, people, feedbacks, clock } = input;
  const nowMs = clock.nowMs();
  const plus24hMs = Date.parse(addHoursIso(clock.nowIso(), 24));
  const interviewMap = new Map(interviews.map((i) => [i.id, i]));
  const feedbackMap = new Map(
    feedbacks.map((f) => [`${f.interviewId}:${f.panelistId}`, f]),
  );

  const risks: RiskItem[] = [];

  for (const assignment of [...assignments].sort((a, b) => a.id.localeCompare(b.id))) {
    const interview = interviewMap.get(assignment.interviewId);
    if (!interview || interview.status === "cancelled") continue;

    const startMs = Date.parse(interview.start);
    const endMs = Date.parse(interview.end);

    if (
      assignment.rsvp === "pending" &&
      interview.status !== "completed" &&
      startMs > nowMs &&
      startMs <= plus24hMs
    ) {
      risks.push({
        id: `risk-pending-rsvp:${interview.id}:${assignment.personId}`,
        category: "pending_rsvp_24h",
        severity: "high",
        interviewIds: [interview.id],
        personId: assignment.personId,
        summary: `Pending RSVP from ${assignment.personId} for ${interview.id} (${formatIstDateTime(interview.start)}).`,
        nextAction: `Nudge ${assignment.personId} to accept or decline before ${formatIstDateTime(interview.start)}.`,
      });
    }

    if (assignment.rsvp === "declined" && interview.status !== "completed" && endMs > nowMs) {
      const backups = findBackupPanelists({
        interview,
        focusCompetencyIds: assignment.focusCompetencyIds,
        excludePersonIds: [assignment.personId],
        people,
        interviews,
        assignments,
      });
      if (backups.length > 0) {
        risks.push({
          id: `risk-declined-backup:${interview.id}:${assignment.personId}`,
          category: "declined_with_backup",
          severity: "high",
          interviewIds: [interview.id],
          personId: assignment.personId,
          summary: `${assignment.personId} declined ${interview.id} (${formatIstDateTime(interview.start)}); backup available: ${backups.map((b) => b.id).join(", ")}.`,
          nextAction: `Request coordinator approval to swap ${assignment.personId} -> ${backups[0]!.id}.`,
          suggestedBackupIds: backups.map((b) => b.id),
        });
      } else {
        risks.push({
          id: `risk-declined-no-backup:${interview.id}:${assignment.personId}`,
          category: "declined_no_backup",
          severity: "high",
          interviewIds: [interview.id],
          personId: assignment.personId,
          summary: `${assignment.personId} declined ${interview.id} (${formatIstDateTime(interview.start)}); no qualified free backup available.`,
          nextAction: `Propose reschedule or escalate to coordinator for ${interview.id}.`,
          suggestedBackupIds: [],
        });
      }
    }

    // Feedback risks for ended non-cancelled interviews
    if (assignment.rsvp !== "declined" && endMs <= nowMs) {
      const fb = feedbackMap.get(`${interview.id}:${assignment.personId}`);
      const overdueAtMs = Date.parse(addHoursIso(interview.end, 24));
      if (!fb) {
        if (nowMs > overdueAtMs) {
          risks.push({
            id: `risk-feedback-missing:${interview.id}:${assignment.personId}`,
            category: "feedback_missing_overdue",
            severity: "high",
            interviewIds: [interview.id],
            personId: assignment.personId,
            summary: `Feedback from ${assignment.personId} for ${interview.id} is missing >24h after interview end.`,
            nextAction: `Send overdue reminder or escalate to coordinator for ${assignment.personId}.`,
          });
        }
      } else if (fb.status === "needs_detail") {
        risks.push({
          id: `risk-feedback-needs-detail:${interview.id}:${assignment.personId}`,
          category: "feedback_needs_detail",
          severity: "medium",
          interviewIds: [interview.id],
          personId: assignment.personId,
          summary: `Feedback from ${assignment.personId} for ${interview.id} needs detail (vague/incomplete).`,
          nextAction: `Run feedback-coach follow-up with ${assignment.personId}.`,
        });
      }
    }
  }

  // Missing meeting links on upcoming non-cancelled interviews
  for (const interview of [...interviews].sort((a, b) => a.id.localeCompare(b.id))) {
    if (interview.status === "cancelled" || interview.status === "completed") continue;
    if (Date.parse(interview.start) > nowMs && !interview.meetingLink) {
      risks.push({
        id: `risk-missing-link:${interview.id}`,
        category: "missing_meeting_link",
        severity: "high",
        interviewIds: [interview.id],
        personId: null,
        summary: `Upcoming interview ${interview.id} (${formatIstDateTime(interview.start)}) has no meeting link.`,
        nextAction: `Generate or attach a meeting link and request approval for calendar update.`,
      });
    }
  }

  // Overlapping pairs
  for (const conflict of findPanelistOverlaps(interviews, assignments)) {
    risks.push({
      id: conflict.id,
      category: "panelist_overlap",
      severity: "high",
      interviewIds: [conflict.interviewAId, conflict.interviewBId],
      personId: conflict.personId,
      summary: `Panelist ${conflict.personId} has overlapping interviews: ${conflict.interviewAId} and ${conflict.interviewBId}.`,
      nextAction: `Swap panelist or reschedule one of ${conflict.interviewAId} / ${conflict.interviewBId} with coordinator approval.`,
    });
  }

  return risks.sort((a, b) => a.id.localeCompare(b.id));
}
