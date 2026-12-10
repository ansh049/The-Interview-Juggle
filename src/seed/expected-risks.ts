import type { RiskCategory } from "../domain/schemas.js";

export interface ExpectedRiskSpec {
  readonly id: string;
  readonly category: RiskCategory;
  readonly interviewIds: readonly string[];
  readonly personId: string | null;
}

/**
 * Independent expected-risk fixture (Section 9 & 12.3).
 * Constructed from the scenario specification independently of `computeAtRiskThisWeek`.
 */
export const EXPECTED_SEEDED_RISKS: readonly ExpectedRiskSpec[] = [
  {
    id: "risk-declined-backup:int-02:pan-3",
    category: "declined_with_backup",
    interviewIds: ["int-02"],
    personId: "pan-3",
  },
  {
    id: "risk-declined-no-backup:int-03:pan-5",
    category: "declined_no_backup",
    interviewIds: ["int-03"],
    personId: "pan-5",
  },
  {
    id: "risk-feedback-missing:int-06:pan-2",
    category: "feedback_missing_overdue",
    interviewIds: ["int-06"],
    personId: "pan-2",
  },
  {
    id: "risk-feedback-needs-detail:int-07:pan-4",
    category: "feedback_needs_detail",
    interviewIds: ["int-07"],
    personId: "pan-4",
  },
  {
    id: "risk-missing-link:int-05",
    category: "missing_meeting_link",
    interviewIds: ["int-05"],
    personId: null,
  },
  {
    id: "risk-overlap:pan-7:int-04a:int-04b",
    category: "panelist_overlap",
    interviewIds: ["int-04a", "int-04b"],
    personId: "pan-7",
  },
  {
    id: "risk-pending-rsvp:int-01:pan-2",
    category: "pending_rsvp_24h",
    interviewIds: ["int-01"],
    personId: "pan-2",
  },
];

export const EXPECTED_RISK_IDS: readonly string[] = EXPECTED_SEEDED_RISKS.map((r) => r.id).sort();
