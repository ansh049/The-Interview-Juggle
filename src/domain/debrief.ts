import { formatIstDateTime } from "../clock.js";
import { redactFlaggedSentences } from "./feedback-rules.js";
import type {
  Assignment,
  Candidate,
  Feedback,
  Interview,
  Person,
  Recommendation,
  Role,
} from "./schemas.js";

export interface CitedClaim {
  readonly text: string;
  readonly sourceFeedbackIds: string[];
}

export interface PanelistDebriefView {
  readonly feedbackId: string;
  readonly panelistId: string;
  readonly panelistName: string;
  readonly recommendation: Recommendation | null;
  readonly ratings: ReadonlyArray<{
    readonly competencyId: string;
    readonly competencyName: string;
    readonly score: 1 | 2 | 3 | 4;
    readonly evidence: string;
  }>;
  readonly strengths: string[];
  readonly concerns: string[];
  readonly explanation: string | null;
  readonly flagsExcludedCount: number;
}

export interface DebriefReport {
  readonly interviewId: string;
  readonly candidateName: string;
  readonly roleTitle: string;
  readonly round: string;
  readonly scheduledIst: string;
  readonly panelistViews: PanelistDebriefView[];
  readonly agreements: CitedClaim[];
  readonly disagreements: CitedClaim[];
  readonly missingFeedback: Array<{ readonly panelistId: string; readonly panelistName: string }>;
  readonly needsDetailFeedback: Array<{
    readonly panelistId: string;
    readonly panelistName: string;
    readonly feedbackId: string;
  }>;
  readonly excludedFlaggedCount: number;
  readonly insufficientEvidenceNote: string | null;
}

/**
 * Deterministic, source-cited debrief builder (Sections 7 & 12.8).
 * - Excludes any flagged/protected-characteristic remarks.
 * - Every agreement/disagreement claim cites source feedback IDs.
 * - Never ranks candidates or produces an overall hire/no-hire recommendation.
 */
export function buildSourceCitedDebrief(params: {
  interview: Interview;
  candidate: Candidate;
  role: Role;
  assignments: readonly Assignment[];
  feedbacks: readonly Feedback[];
  people: readonly Person[];
}): DebriefReport {
  const { interview, candidate, role, assignments, feedbacks, people } = params;
  const peopleMap = new Map(people.map((p) => [p.id, p]));
  const compMap = new Map(role.competencies.map((c) => [c.id, c.name]));
  const feedbackByPanelist = new Map(
    feedbacks
      .filter((f) => f.interviewId === interview.id)
      .map((f) => [f.panelistId, f]),
  );

  const panelistViews: PanelistDebriefView[] = [];
  const missingFeedback: Array<{ panelistId: string; panelistName: string }> = [];
  const needsDetailFeedback: Array<{
    panelistId: string;
    panelistName: string;
    feedbackId: string;
  }> = [];
  let excludedFlaggedCount = 0;

  const activeAssignments = assignments
    .filter((a) => a.interviewId === interview.id && a.rsvp !== "declined")
    .sort((a, b) => a.personId.localeCompare(b.personId));

  for (const assignment of activeAssignments) {
    const person = peopleMap.get(assignment.personId);
    const panelistName = person?.name ?? assignment.personId;
    const fb = feedbackByPanelist.get(assignment.personId);

    if (!fb) {
      missingFeedback.push({ panelistId: assignment.personId, panelistName });
      continue;
    }

    if (fb.status !== "complete") {
      needsDetailFeedback.push({
        panelistId: assignment.personId,
        panelistName,
        feedbackId: fb.id,
      });
      continue;
    }

    excludedFlaggedCount += fb.flags.length;

    panelistViews.push({
      feedbackId: fb.id,
      panelistId: fb.panelistId,
      panelistName,
      recommendation: fb.recommendation,
      ratings: fb.ratings.map((r) => ({
        competencyId: r.competencyId,
        competencyName: compMap.get(r.competencyId) ?? r.competencyId,
        score: r.score,
        evidence: redactFlaggedSentences(r.evidence),
      })),
      strengths: fb.strengths.map(redactFlaggedSentences).filter(Boolean),
      concerns: fb.concerns.map(redactFlaggedSentences).filter(Boolean),
      explanation: fb.explanation ? redactFlaggedSentences(fb.explanation) : null,
      flagsExcludedCount: fb.flags.length,
    });
  }

  const agreements: CitedClaim[] = [];
  const disagreements: CitedClaim[] = [];

  if (panelistViews.length >= 2) {
    const recs = new Set(panelistViews.map((v) => v.recommendation).filter(Boolean));
    const sourceIds = panelistViews.map((v) => v.feedbackId);
    const allPositive = panelistViews.every(
      (v) => v.recommendation === "yes" || v.recommendation === "strong_yes",
    );
    const allNegative = panelistViews.every(
      (v) => v.recommendation === "no" || v.recommendation === "strong_no",
    );

    if (allPositive || allNegative || recs.size === 1) {
      agreements.push({
        text: `Panelists align in overall direction (${panelistViews.map((v) => `${v.panelistName}: ${v.recommendation}`).join("; ")}).`,
        sourceFeedbackIds: sourceIds,
      });
    } else {
      disagreements.push({
        text: `Panelists differ in recommendation (${panelistViews.map((v) => `${v.panelistName}: ${v.recommendation}`).join("; ")}).`,
        sourceFeedbackIds: sourceIds,
      });
    }

    // Compare shared competencies
    const byComp = new Map<
      string,
      Array<{ feedbackId: string; panelistName: string; score: number }>
    >();
    for (const view of panelistViews) {
      for (const rating of view.ratings) {
        const list = byComp.get(rating.competencyId) ?? [];
        list.push({
          feedbackId: view.feedbackId,
          panelistName: view.panelistName,
          score: rating.score,
        });
        byComp.set(rating.competencyId, list);
      }
    }

    for (const [compId, entries] of [...byComp.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (entries.length < 2) continue;
      const scores = entries.map((e) => e.score);
      const spread = Math.max(...scores) - Math.min(...scores);
      const compName = compMap.get(compId) ?? compId;
      const citation = entries.map((e) => e.feedbackId);
      const detail = entries.map((e) => `${e.panelistName}=${e.score}/4`).join(", ");
      if (spread <= 1 && (Math.min(...scores) >= 3 || Math.max(...scores) <= 2)) {
        agreements.push({
          text: `Aligned assessment on ${compName} (${detail}).`,
          sourceFeedbackIds: citation,
        });
      } else if (spread >= 2) {
        disagreements.push({
          text: `Divergent scores on ${compName} (${detail}).`,
          sourceFeedbackIds: citation,
        });
      }
    }
  }

  const insufficientEvidenceNote =
    panelistViews.length === 0
      ? "Insufficient complete feedback to compare panelist observations yet."
      : missingFeedback.length > 0 || needsDetailFeedback.length > 0
        ? "Incomplete debrief: one or more assigned panelists have missing or needs_detail feedback."
        : null;

  return {
    interviewId: interview.id,
    candidateName: candidate.name,
    roleTitle: role.title,
    round: interview.round,
    scheduledIst: formatIstDateTime(interview.start),
    panelistViews,
    agreements,
    disagreements,
    missingFeedback,
    needsDetailFeedback,
    excludedFlaggedCount,
    insufficientEvidenceNote,
  };
}
