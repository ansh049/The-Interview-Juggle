import { addHoursIso, type Clock } from "../clock.js";
import type {
  Assignment,
  Competency,
  Feedback,
  FeedbackRating,
  FeedbackStatus,
  Interview,
  Recommendation,
} from "./schemas.js";

const VAGUE_EVIDENCE_PATTERNS = [
  /^(good|ok|okay|fine|nice|great|solid|weak|bad|meh|average|lgtm)$/i,
  /^\d+\s*\/\s*\d+$/,
  /^seemed\s+good/i,
];

const PROTECTED_PATTERNS: ReadonlyArray<{ flag: string; regex: RegExp }> = [
  {
    flag: "protected_age",
    regex: /\b(too old|too young|younger candidate|older candidate|looks?\s+(?:young|old)|age\s*\d+|millennial|boomer|gen\s*z|retirement)\b/i,
  },
  {
    flag: "protected_gender",
    regex: /\b(because (?:she|he) is a (?:woman|man)|female candidate|male candidate|maternity|pregnant|pregnancy|masculine|feminine|boys' club)\b/i,
  },
  {
    flag: "protected_religion",
    regex: /\b(religion|religious|muslim|hindu|christian|jewish|sikh|buddhist|atheist|hijab|turban|church|mosque|temple)\b/i,
  },
  {
    flag: "protected_caste",
    regex: /\b(caste|brahmin|dalit|obc|sc\/st|reserved category)\b/i,
  },
  {
    flag: "protected_marital_status",
    regex: /\b(married|unmarried|single mom|single father|divorced|marital status|kids at home|planning a family)\b/i,
  },
  {
    flag: "protected_disability",
    regex: /\b(disabled|disability|wheelchair|autistic|adhd|stutter|speech impediment|mental illness|medical condition)\b/i,
  },
  {
    flag: "protected_appearance",
    regex: /\b(attractive|unattractive|ugly|handsome|pretty|overweight|underweight|skinny|fat|accent is|looks?\s+unprofessional|dressed\s+(?:poorly|weirdly)|hairstyle)\b/i,
  },
];

export function detectProtectedFlags(text: string): string[] {
  const flags = new Set<string>();
  for (const { flag, regex } of PROTECTED_PATTERNS) {
    if (regex.test(text)) {
      flags.add(flag);
    }
  }
  return [...flags];
}

export function redactFlaggedSentences(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept = sentences.filter(
    (sentence) => !PROTECTED_PATTERNS.some(({ regex }) => regex.test(sentence)),
  );
  return kept.join(" ").trim();
}

export function isConcreteEvidence(evidence: string): boolean {
  const trimmed = evidence.trim();
  if (trimmed.length < 15) return false;
  if (VAGUE_EVIDENCE_PATTERNS.some((p) => p.test(trimmed))) return false;
  return trimmed.split(/\s+/).length >= 3;
}

export function requiresConsistencyExplanation(
  recommendation: Recommendation | null,
  ratings: readonly FeedbackRating[],
): boolean {
  if (!recommendation || ratings.length === 0) return false;
  if (
    (recommendation === "yes" || recommendation === "strong_yes") &&
    ratings.some((r) => r.score === 1)
  ) {
    return true;
  }
  if (
    (recommendation === "no" || recommendation === "strong_no") &&
    ratings.every((r) => r.score >= 3)
  ) {
    return true;
  }
  return false;
}

export interface FeedbackValidationResult {
  readonly status: FeedbackStatus;
  readonly missingFocusCompetencyIds: string[];
  readonly vagueEvidenceCompetencyIds: string[];
  readonly missingStrength: boolean;
  readonly missingConcern: boolean;
  readonly missingRecommendation: boolean;
  readonly missingExplanation: boolean;
  readonly needsConfirmation: boolean;
  readonly flags: string[];
  readonly targetedQuestions: string[];
  readonly escalateToCoordinator: boolean;
}

export function validateFeedback(params: {
  feedback: Pick<
    Feedback,
    | "rawText"
    | "ratings"
    | "strengths"
    | "concerns"
    | "recommendation"
    | "explanation"
    | "followUpRounds"
    | "confirmedAt"
  > | null;
  assignment: Assignment;
  competencies: readonly Competency[];
}): FeedbackValidationResult {
  const { feedback, assignment, competencies } = params;
  const competencyNames = new Map(competencies.map((c) => [c.id, c.name]));

  if (!feedback) {
    return {
      status: "missing",
      missingFocusCompetencyIds: [...assignment.focusCompetencyIds],
      vagueEvidenceCompetencyIds: [],
      missingStrength: true,
      missingConcern: true,
      missingRecommendation: true,
      missingExplanation: false,
      needsConfirmation: true,
      flags: [],
      targetedQuestions: buildTargetedQuestions({
        focusCompetencyIds: assignment.focusCompetencyIds,
        missingFocusCompetencyIds: assignment.focusCompetencyIds,
        vagueEvidenceCompetencyIds: [],
        missingStrength: true,
        missingConcern: true,
        missingRecommendation: true,
        missingExplanation: false,
        needsConfirmation: true,
        competencyNames,
      }),
      escalateToCoordinator: false,
    };
  }

  const allText = [
    feedback.rawText,
    ...feedback.ratings.map((r) => r.evidence),
    ...feedback.strengths,
    ...feedback.concerns,
    feedback.explanation ?? "",
  ].join(" ");
  const flags = detectProtectedFlags(allText);

  const ratingByComp = new Map(feedback.ratings.map((r) => [r.competencyId, r]));
  const missingFocusCompetencyIds: string[] = [];
  const vagueEvidenceCompetencyIds: string[] = [];

  for (const compId of assignment.focusCompetencyIds) {
    const r = ratingByComp.get(compId);
    if (!r) {
      missingFocusCompetencyIds.push(compId);
    } else if (!isConcreteEvidence(r.evidence)) {
      vagueEvidenceCompetencyIds.push(compId);
    }
  }

  const cleanStrengths = feedback.strengths.map((s) => s.trim()).filter(Boolean);
  const cleanConcerns = feedback.concerns.map((c) => c.trim()).filter(Boolean);

  const missingStrength = cleanStrengths.length === 0;
  const missingConcern = cleanConcerns.length === 0;
  const missingRecommendation = feedback.recommendation === null;
  const missingExplanation =
    requiresConsistencyExplanation(feedback.recommendation, feedback.ratings) &&
    !(feedback.explanation && feedback.explanation.trim().length >= 15);
  const needsConfirmation = !feedback.confirmedAt;

  const isComplete =
    missingFocusCompetencyIds.length === 0 &&
    vagueEvidenceCompetencyIds.length === 0 &&
    !missingStrength &&
    !missingConcern &&
    !missingRecommendation &&
    !missingExplanation &&
    !needsConfirmation;

  const targetedQuestions = isComplete
    ? []
    : buildTargetedQuestions({
        focusCompetencyIds: assignment.focusCompetencyIds,
        missingFocusCompetencyIds,
        vagueEvidenceCompetencyIds,
        missingStrength,
        missingConcern,
        missingRecommendation,
        missingExplanation,
        needsConfirmation,
        competencyNames,
      });

  return {
    status: isComplete ? "complete" : "needs_detail",
    missingFocusCompetencyIds,
    vagueEvidenceCompetencyIds,
    missingStrength,
    missingConcern,
    missingRecommendation,
    missingExplanation,
    needsConfirmation,
    flags,
    targetedQuestions,
    escalateToCoordinator: !isComplete && feedback.followUpRounds >= 2,
  };
}

function buildTargetedQuestions(params: {
  focusCompetencyIds: readonly string[];
  missingFocusCompetencyIds: readonly string[];
  vagueEvidenceCompetencyIds: readonly string[];
  missingStrength: boolean;
  missingConcern: boolean;
  missingRecommendation: boolean;
  missingExplanation: boolean;
  needsConfirmation: boolean;
  competencyNames: Map<string, string>;
}): string[] {
  const questions: string[] = [];
  const label = (id: string) => params.competencyNames.get(id) ?? id;

  for (const id of params.missingFocusCompetencyIds) {
    questions.push(
      `What 1-4 rating and specific observed example can you share for **${label(id)}**?`,
    );
    if (questions.length >= 2) return questions;
  }

  for (const id of params.vagueEvidenceCompetencyIds) {
    questions.push(
      `For **${label(id)}**, what specific answer, code, or trade-off from the candidate supports your score?`,
    );
    if (questions.length >= 2) return questions;
  }

  if (params.missingStrength || params.missingConcern) {
    questions.push(
      `Please provide at least one concrete strength and one concern (or explicitly write "none observed").`,
    );
    if (questions.length >= 2) return questions;
  }

  if (params.missingRecommendation) {
    questions.push(
      `What is your overall recommendation (\`strong_yes\`, \`yes\`, \`no\`, or \`strong_no\`)?`,
    );
    if (questions.length >= 2) return questions;
  }

  if (params.missingExplanation) {
    questions.push(
      `Your recommendation diverges from your competency ratings—please add a short explanation reconciling the score and recommendation.`,
    );
    if (questions.length >= 2) return questions;
  }

  if (params.needsConfirmation && questions.length === 0) {
    questions.push(
      `All required fields are present. Please reply to confirm this structured feedback summary so it can be finalized.`,
    );
  }

  return questions.slice(0, 2);
}

export interface FeedbackDeadlineMetrics {
  readonly denominator: number;
  readonly onTimeCount: number;
  readonly overdueCount: number;
  readonly onTimeRate: number | null;
}

/**
 * Feedback deadlines per Section 12.4:
 * - Due time = interview end time
 * - Overdue = >24h after interview end without complete feedback
 * - On-time = complete feedback confirmed within 24h of interview end
 * - Denominator = assigned (non-declined) panelists on non-cancelled interviews ended >=24h ago
 */
export function computeFeedbackMetrics(
  interviews: readonly Interview[],
  assignments: readonly Assignment[],
  feedbacks: readonly Feedback[],
  clock: Clock,
): FeedbackDeadlineMetrics {
  const interviewMap = new Map(interviews.map((i) => [i.id, i]));
  const feedbackMap = new Map(
    feedbacks.map((f) => [`${f.interviewId}:${f.panelistId}`, f]),
  );
  const nowMs = clock.nowMs();

  let denominator = 0;
  let onTimeCount = 0;
  let overdueCount = 0;

  for (const assignment of assignments) {
    if (assignment.rsvp === "declined") continue;
    const interview = interviewMap.get(assignment.interviewId);
    if (!interview || interview.status === "cancelled") continue;

    const deadlinePlus24Ms = Date.parse(addHoursIso(interview.end, 24));
    if (nowMs < deadlinePlus24Ms) continue;

    denominator += 1;
    const fb = feedbackMap.get(`${assignment.interviewId}:${assignment.personId}`);
    if (fb && fb.status === "complete" && fb.confirmedAt) {
      if (Date.parse(fb.confirmedAt) <= deadlinePlus24Ms) {
        onTimeCount += 1;
      }
    } else {
      overdueCount += 1;
    }
  }

  return {
    denominator,
    onTimeCount,
    overdueCount,
    onTimeRate: denominator === 0 ? null : Number((onTimeCount / denominator).toFixed(4)),
  };
}
