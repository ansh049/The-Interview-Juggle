import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  addHoursIso,
  DEFAULT_DEMO_CLOCK_ISO,
  FixedClock,
  formatIstDateTime,
  getIstWeekBounds,
} from "../src/clock.js";
import { SqliteRepository } from "../src/db/sqlite-repository.js";
import { canViewPanelistFeedback } from "../src/domain/auth.js";
import { computeAtRiskThisWeek, findBackupPanelists } from "../src/domain/conflicts.js";
import { buildSourceCitedDebrief } from "../src/domain/debrief.js";
import { computeFeedbackMetrics, validateFeedback } from "../src/domain/feedback-rules.js";
import { DomainError } from "../src/domain/schemas.js";
import expectedRiskJson from "../src/seed/expected-risks.json" with { type: "json" };
import { EXPECTED_RISK_IDS } from "../src/seed/expected-risks.js";
import { buildSeedFixture } from "../src/seed/fixture.js";

const tempDirs: string[] = [];

function createTempSqlitePath(): string {
  const dir = mkdtempSync(join(tmpdir(), "interview-juggle-"));
  tempDirs.push(dir);
  return join(dir, "test.db");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Step 3: Durable SQLite layer, seed determinism & domain invariants", () => {
  it("formats Asia/Kolkata timestamps and week bounds accurately from Thursday 12:00 IST clock", () => {
    const clock = new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
    expect(formatIstDateTime(clock.nowIso())).toContain("12:00 IST");
    const bounds = getIstWeekBounds(clock);
    expect(bounds.startUtc).toBe("2026-12-06T18:30:00.000Z"); // Mon 00:00 IST
    expect(bounds.endUtc).toBe("2026-12-13T18:29:59.999Z"); // Sun 23:59:59.999 IST
  });

  it("seeds exact counts, persists durably to SQLite, and matches expected risk IDs 1:1", async () => {
    const dbPath = createTempSqlitePath();
    const clock = new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
    const seed = buildSeedFixture(clock);

    expect(seed.interviews).toHaveLength(30);
    expect(seed.roles).toHaveLength(3);
    expect(seed.people.filter((p) => p.kind === "panelist")).toHaveLength(8);
    expect(seed.people.filter((p) => p.kind === "coordinator")).toHaveLength(1);
    expect(seed.people.filter((p) => p.kind === "hiring_manager")).toHaveLength(3);

    const repo1 = new SqliteRepository(dbPath);
    await repo1.init();
    await repo1.resetWithSeed(seed);
    await repo1.close();

    // Re-open from disk to prove durable SQLite persistence
    const repo2 = new SqliteRepository(dbPath);
    await repo2.init();
    try {
      const interviews = await repo2.listInterviews();
      const assignments = await repo2.listAssignments();
      const people = await repo2.listPeople();
      const feedbacks = await repo2.listFeedbacks();

      const risks = computeAtRiskThisWeek({ interviews, assignments, people, feedbacks, clock });
      const actualIds = risks.map((r) => r.id).sort();
      expect(actualIds).toEqual(EXPECTED_RISK_IDS);
      expect(actualIds).toEqual([...expectedRiskJson.expectedRiskIds].sort());

      // Verify backup logic for Scenarios 2 & 3
      const int02 = interviews.find((i) => i.id === "int-02")!;
      const asg02Declined = assignments.find((a) => a.interviewId === "int-02" && a.rsvp === "declined")!;
      const backups02 = findBackupPanelists({
        interview: int02,
        focusCompetencyIds: asg02Declined.focusCompetencyIds,
        excludePersonIds: [asg02Declined.personId],
        people,
        interviews,
        assignments,
      });
      expect(backups02.map((b) => b.id)).toContain("pan-4");

      const int03 = interviews.find((i) => i.id === "int-03")!;
      const asg03Declined = assignments.find((a) => a.interviewId === "int-03" && a.rsvp === "declined")!;
      const backups03 = findBackupPanelists({
        interview: int03,
        focusCompetencyIds: asg03Declined.focusCompetencyIds,
        excludePersonIds: [asg03Declined.personId],
        people,
        interviews,
        assignments,
      });
      expect(backups03).toHaveLength(0);
    } finally {
      await repo2.close();
    }
  });

  it("enforces interview lifecycle transitions, version increments, and cancelled invariants", async () => {
    const dbPath = createTempSqlitePath();
    const clock = new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
    const repo = new SqliteRepository(dbPath);
    await repo.init();
    await repo.resetWithSeed(buildSeedFixture(clock));

    try {
      // Responding accepted on int-01 pan-2 transitions scheduled -> confirmed and increments version
      const res = await repo.respondToAssignment({
        interviewId: "int-01",
        personId: "pan-2",
        rsvp: "accepted",
        actor: "pan-2",
        clock,
      });
      expect(res.interview.status).toBe("confirmed");
      expect(res.interview.version).toBe(2);

      // Declining reverts confirmed -> scheduled and increments version
      const declined = await repo.respondToAssignment({
        interviewId: "int-01",
        personId: "pan-2",
        rsvp: "declined",
        actor: "pan-2",
        clock,
      });
      expect(declined.interview.status).toBe("scheduled");
      expect(declined.interview.version).toBe(3);

      // Advancing clock past all interview ends never completes cancelled int-09
      const futureClock = new FixedClock(addHoursIso(DEFAULT_DEMO_CLOCK_ISO, 200));
      await repo.syncTimeDrivenTransitions({ actor: "system", clock: futureClock });
      const int09 = await repo.getInterview("int-09");
      expect(int09?.status).toBe("cancelled");
      await expect(
        repo.respondToAssignment({
          interviewId: "int-09",
          personId: "pan-8",
          rsvp: "declined",
          actor: "pan-8",
          clock: futureClock,
        }),
      ).rejects.toBeInstanceOf(DomainError);
    } finally {
      await repo.close();
    }
  });

  it("enforces feedback rules, deadlines, panelist visibility, and source-cited debriefs", async () => {
    const clock = new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
    const seed = buildSeedFixture(clock);

    // Scenario 7: "Seemed good, 7/10" yields needs_detail + max 2 targeted questions
    const int07Asg = seed.assignments.find((a) => a.interviewId === "int-07" && a.personId === "pan-4")!;
    const roleBackend = seed.roles.find((r) => r.id === "role-backend")!;
    const fb07 = seed.feedbacks.find((f) => f.interviewId === "int-07" && f.panelistId === "pan-4")!;
    const validation = validateFeedback({
      feedback: fb07,
      assignment: int07Asg,
      competencies: roleBackend.competencies,
    });
    expect(validation.status).toBe("needs_detail");
    expect(validation.targetedQuestions.length).toBeGreaterThan(0);
    expect(validation.targetedQuestions.length).toBeLessThanOrEqual(2);

    // Scenario 8: Debrief shows disagreement with source feedback IDs and never ranks/recommends hire
    const int08 = seed.interviews.find((i) => i.id === "int-08")!;
    const cand09 = seed.candidates.find((c) => c.id === int08.candidateId)!;
    const debrief = buildSourceCitedDebrief({
      interview: int08,
      candidate: cand09,
      role: roleBackend,
      assignments: seed.assignments,
      feedbacks: seed.feedbacks,
      people: seed.people,
    });
    expect(debrief.panelistViews).toHaveLength(2);
    expect(debrief.disagreements.length).toBeGreaterThanOrEqual(1);
    for (const d of debrief.disagreements) {
      expect(d.sourceFeedbackIds.length).toBeGreaterThan(0);
    }

    // Panelist cannot see others' feedback before submitting own complete feedback
    const pan2 = seed.people.find((p) => p.id === "pan-2")!;
    const int06 = seed.interviews.find((i) => i.id === "int-06")!;
    expect(
      canViewPanelistFeedback({
        caller: pan2,
        interview: int06,
        role: roleBackend,
        assignments: seed.assignments,
        targetPanelistId: "pan-1",
        callerFeedbackComplete: false,
      }),
    ).toBe(false);
    expect(
      canViewPanelistFeedback({
        caller: pan2,
        interview: int06,
        role: roleBackend,
        assignments: seed.assignments,
        targetPanelistId: "pan-1",
        callerFeedbackComplete: true,
      }),
    ).toBe(true);

    // Feedback deadline metrics exclude cancelled interviews and count overdue >24h
    const metrics = computeFeedbackMetrics(
      seed.interviews,
      seed.assignments,
      seed.feedbacks,
      clock,
    );
    // int-06 (2 assignees: 1 on-time, 1 overdue) + int-11..int-18 (8 on-time) => denominator 10, onTime 9, overdue 1
    expect(metrics.denominator).toBe(10);
    expect(metrics.onTimeCount).toBe(9);
    expect(metrics.overdueCount).toBe(1);
    expect(metrics.onTimeRate).toBe(0.9);
  });
});
