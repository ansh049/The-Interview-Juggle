import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addHoursIso, DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { SqliteRepository } from "../src/db/sqlite-repository.js";
import { computeAtRiskThisWeek } from "../src/domain/conflicts.js";
import { DomainError } from "../src/domain/schemas.js";
import { MockCalendarAdapter, type CalendarAdapter } from "../src/integrations/calendar.js";
import { MockSlackSender } from "../src/integrations/slack-notify.js";
import { buildSeedFixture } from "../src/seed/fixture.js";
import { CoordinatorService, formatApprovalCardText } from "../src/services/coordinator-service.js";

const tempDirs: string[] = [];

function createTempSqlitePath(): string {
  const dir = mkdtempSync(join(tmpdir(), "interview-juggle-step4-"));
  tempDirs.push(dir);
  return join(dir, "test.db");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function setupHarness(clockIso = DEFAULT_DEMO_CLOCK_ISO, calendarOverride?: CalendarAdapter) {
  const dbPath = createTempSqlitePath();
  const clock = new FixedClock(clockIso);
  const repo = new SqliteRepository(dbPath);
  await repo.init();
  await repo.resetWithSeed(buildSeedFixture(clock));
  const calendar = calendarOverride ?? new MockCalendarAdapter();
  const slack = new MockSlackSender();
  const service = new CoordinatorService({ repo, clock, calendar, slack });
  const people = await repo.listPeople();
  return {
    repo,
    clock,
    calendar,
    slack,
    service,
    coord: people.find((p) => p.id === "coord-1")!,
    panelist: people.find((p) => p.id === "pan-4")!,
    hm: people.find((p) => p.id === "hm-1")!,
  };
}

describe("Step 4: Decline, backup proposal, approval card, and atomic execution", () => {
  it("leaves interview unchanged before approval and after rejection", async () => {
    const { repo, service, coord } = await setupHarness();
    try {
      const before = await repo.getInterview("int-02");
      const { approval, card } = await service.proposePanelistChange({
        caller: coord,
        interviewId: "int-02",
        fromPersonId: "pan-3",
        toPersonId: "pan-4",
        reason: "pan-3 declined; pan-4 is free and covers comp-debugging.",
      });
      const cardText = formatApprovalCardText(card);
      expect(cardText).toContain("Before:");
      expect(cardText).toContain("After:");
      expect(cardText).toContain("Reason:");
      expect(cardText).toContain("Will notify:");

      // Before decision: unchanged
      expect((await repo.getInterview("int-02"))?.version).toBe(before?.version);
      const asgsBefore = await repo.listAssignments("int-02");
      expect(asgsBefore.some((a) => a.personId === "pan-3" && a.rsvp === "declined")).toBe(true);

      // Rejection: unchanged, approval becomes rejected
      const rej = await service.executeApprovalDecision({
        caller: coord,
        approvalId: approval.id,
        decision: "reject",
      });
      expect(rej.approval.status).toBe("rejected");
      expect((await repo.getInterview("int-02"))?.version).toBe(before?.version);
      const asgsAfter = await repo.listAssignments("int-02");
      expect(asgsAfter.some((a) => a.personId === "pan-4")).toBe(false);
    } finally {
      await repo.close();
    }
  });

  it("executes approved backup swap once and resolves the declined risk", async () => {
    const { repo, service, coord, clock } = await setupHarness();
    try {
      const backups = await service.findBackupPanelist({
        caller: coord,
        interviewId: "int-02",
        declinedPersonId: "pan-3",
      });
      expect(backups.backups.map((b) => b.id)).toContain("pan-4");

      const { approval } = await service.proposePanelistChange({
        caller: coord,
        interviewId: "int-02",
        fromPersonId: "pan-3",
        toPersonId: "pan-4",
        reason: "Swap declined pan-3 to backup pan-4.",
      });

      const executed = await service.executeApprovalDecision({
        caller: coord,
        approvalId: approval.id,
        decision: "approve",
      });
      expect(executed.approval.status).toBe("completed");
      expect(executed.interview.version).toBe(2);

      const asgs = await repo.listAssignments("int-02");
      expect(asgs.some((a) => a.personId === "pan-4" && a.rsvp === "pending")).toBe(true);
      expect(asgs.some((a) => a.personId === "pan-3")).toBe(false);

      const risks = computeAtRiskThisWeek({
        interviews: await repo.listInterviews(),
        assignments: await repo.listAssignments(),
        people: await repo.listPeople(),
        feedbacks: await repo.listFeedbacks(),
        clock,
      });
      expect(risks.some((r) => r.id === "risk-declined-backup:int-02:pan-3")).toBe(false);

      // Double approval fails
      await expect(
        service.executeApprovalDecision({
          caller: coord,
          approvalId: approval.id,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    } finally {
      await repo.close();
    }
  });

  it("rejects unauthorized, stale, and expired approvals", async () => {
    const { repo, service, coord, panelist, hm, clock } = await setupHarness();
    try {
      // Non-coordinators cannot propose or approve
      await expect(
        service.proposePanelistChange({
          caller: panelist,
          interviewId: "int-02",
          fromPersonId: "pan-3",
          toPersonId: "pan-4",
          reason: "Unauthorized test",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const { approval: staleApproval } = await service.proposePanelistChange({
        caller: coord,
        interviewId: "int-02",
        fromPersonId: "pan-3",
        toPersonId: "pan-4",
        reason: "Stale check",
        idempotencyKey: "stale-test-key",
      });

      await expect(
        service.executeApprovalDecision({
          caller: hm,
          approvalId: staleApproval.id,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Mutate interview version -> approval becomes stale
      await repo.respondToAssignment({
        interviewId: "int-02",
        personId: "pan-1",
        rsvp: "accepted",
        actor: "pan-1",
        clock,
      });

      await expect(
        service.executeApprovalDecision({
          caller: coord,
          approvalId: staleApproval.id,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "STALE_VERSION" });
      expect((await repo.getApproval(staleApproval.id))?.status).toBe("stale");

      // Expired approval (advance clock past +4h)
      const { approval: expApproval } = await service.proposePanelistChange({
        caller: coord,
        interviewId: "int-02",
        fromPersonId: "pan-3",
        toPersonId: "pan-4",
        reason: "Expiry check",
        idempotencyKey: "exp-test-key",
      });

      const expiredService = new CoordinatorService({
        repo,
        clock: new FixedClock(addHoursIso(DEFAULT_DEMO_CLOCK_ISO, 5)),
        calendar: new MockCalendarAdapter(),
        slack: new MockSlackSender(),
      });
      await expect(
        expiredService.executeApprovalDecision({
          caller: coord,
          approvalId: expApproval.id,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "EXPIRED" });
      expect((await repo.getApproval(expApproval.id))?.status).toBe("expired");
    } finally {
      await repo.close();
    }
  });

  it("marks failed_pending_retry and alerts coordinator when calendar write fails", async () => {
    const failingCal: CalendarAdapter = {
      mode: "mock",
      async listEvents() {
        return [];
      },
      async upsertEvent() {
        throw new Error("Calendar 503 upstream outage");
      },
      async cancelEvent() {
        throw new Error("Calendar 503 upstream outage");
      },
    };
    const { repo, service, coord, slack } = await setupHarness(DEFAULT_DEMO_CLOCK_ISO, failingCal);
    try {
      const { approval } = await service.proposePanelistChange({
        caller: coord,
        interviewId: "int-02",
        fromPersonId: "pan-3",
        toPersonId: "pan-4",
        reason: "Test calendar outage recovery",
      });

      await expect(
        service.executeApprovalDecision({
          caller: coord,
          approvalId: approval.id,
          decision: "approve",
        }),
      ).rejects.toBeInstanceOf(DomainError);

      const persistedApproval = await repo.getApproval(approval.id);
      expect(persistedApproval?.status).toBe("failed_pending_retry");
      expect(persistedApproval?.executionError).toContain("Calendar 503");

      // Assignment was NOT mutated since calendar write failed first
      const asgs = await repo.listAssignments("int-02");
      expect(asgs.some((a) => a.personId === "pan-3")).toBe(true);
      expect(asgs.some((a) => a.personId === "pan-4")).toBe(false);

      // Coordinator notified of failure
      expect(slack.sent.some((m) => m.text.includes("failed_pending_retry"))).toBe(true);
    } finally {
      await repo.close();
    }
  });
});
