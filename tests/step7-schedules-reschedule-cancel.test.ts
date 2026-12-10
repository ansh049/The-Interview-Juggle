import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addHoursIso, DEFAULT_DEMO_CLOCK_ISO, FixedClock, istToUtcIso } from "../src/clock.js";
import { SqliteRepository } from "../src/db/sqlite-repository.js";
import { MockCalendarAdapter } from "../src/integrations/calendar.js";
import { MockSlackSender } from "../src/integrations/slack-notify.js";
import { buildSeedFixture } from "../src/seed/fixture.js";
import { CoordinatorService } from "../src/services/coordinator-service.js";
import {
  runHourlyFeedbackSweep,
  runHourlyRiskScan,
  runWeeklySummary,
} from "../src/services/schedule-service.js";

const tempDirs: string[] = [];

function createTempSqlitePath(): string {
  const dir = mkdtempSync(join(tmpdir(), "interview-juggle-step7-"));
  tempDirs.push(dir);
  return join(dir, "test.db");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function setupHarness(clockIso = DEFAULT_DEMO_CLOCK_ISO) {
  const dbPath = createTempSqlitePath();
  const clock = new FixedClock(clockIso);
  const repo = new SqliteRepository(dbPath);
  await repo.init();
  await repo.resetWithSeed(buildSeedFixture(clock));
  const calendar = new MockCalendarAdapter();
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
  };
}

describe("Step 7: Remaining schedules, idempotency, reschedule, and cancellation", () => {
  it("deduplicates repeated hourly risk scans when state is unchanged", async () => {
    const { repo, clock, calendar, slack } = await setupHarness();
    try {
      const first = await runHourlyRiskScan({ repo, clock, calendar, slack });
      expect(first.sent).toBe(true);
      expect(first.alertedRiskIds.length).toBe(5);
      expect(slack.sent).toHaveLength(1);

      const second = await runHourlyRiskScan({ repo, clock, calendar, slack });
      expect(second.sent).toBe(false);
      expect(second.deduplicated).toBe(true);
      expect(slack.sent).toHaveLength(1);
    } finally {
      await repo.close();
    }
  });

  it("sweeps feedback reminders (+0h, +4h, +24h, +48h) idempotently and never sends to cancelled interviews", async () => {
    const { repo, clock, calendar, slack } = await setupHarness();
    try {
      const sweep1 = await runHourlyFeedbackSweep({ repo, clock, calendar, slack });
      expect(sweep1.sentCount).toBeGreaterThan(0);
      expect(sweep1.cancelledSkippedCount).toBe(1);

      // Cancelled int-09 must NEVER receive any sent feedback reminder
      const sentForInt09 = slack.sent.filter((m) => m.text.includes("int-09"));
      expect(sentForInt09).toHaveLength(0);
      expect((await repo.listReminders("int-09"))[0]?.status).toBe("cancelled");

      // Repeated sweep at same clock sends 0 additional messages
      const countAfterFirst = slack.sent.length;
      const sweep2 = await runHourlyFeedbackSweep({ repo, clock, calendar, slack });
      expect(sweep2.sentCount).toBe(0);
      expect(sweep2.escalatedCount).toBe(0);
      expect(slack.sent).toHaveLength(countAfterFirst);

      // Advance clock +48h -> escalates overdue int-06 pan-2
      const clockPlus48 = new FixedClock(addHoursIso(DEFAULT_DEMO_CLOCK_ISO, 48));
      const sweep48 = await runHourlyFeedbackSweep({
        repo,
        clock: clockPlus48,
        calendar,
        slack,
      });
      expect(sweep48.escalatedCount).toBeGreaterThanOrEqual(1);
      expect(slack.sent.some((m) => m.text.includes("Escalation (+48h)") && m.text.includes("int-06"))).toBe(
        true,
      );
    } finally {
      await repo.close();
    }
  });

  it("produces idempotent weekly summary with Monday-Sunday IST metrics", async () => {
    const { repo, clock, calendar, slack } = await setupHarness();
    try {
      const res1 = await runWeeklySummary({ repo, clock, calendar, slack });
      expect(res1.sent).toBe(true);
      expect(res1.summaryText).toContain("Total interviews: 30");
      expect(res1.summaryText).toContain("9/10 (90%)");

      const res2 = await runWeeklySummary({ repo, clock, calendar, slack });
      expect(res2.sent).toBe(false);
    } finally {
      await repo.close();
    }
  });

  it("enforces conflict check and coordinator approval for rescheduling and cancellation", async () => {
    const { repo, service, coord } = await setupHarness();
    try {
      // Propose reschedule into pan-1's existing slot int-01 (Fri 10:00-11:00 IST) -> CONFLICT
      await expect(
        service.proposeReschedule({
          caller: coord,
          interviewId: "int-02",
          newStart: istToUtcIso("2026-12-11", "10:00"),
          newEnd: istToUtcIso("2026-12-11", "11:00"),
          reason: "Test conflict",
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });

      // Propose reschedule into clean Sun 16:00-17:00 IST slot
      const { approval: reschAp } = await service.proposeReschedule({
        caller: coord,
        interviewId: "int-03",
        newStart: istToUtcIso("2026-12-13", "16:00"),
        newEnd: istToUtcIso("2026-12-13", "17:00"),
        reason: "No Friday backup; move to Sunday",
      });
      const reschDone = await service.executeApprovalDecision({
        caller: coord,
        approvalId: reschAp.id,
        decision: "approve",
      });
      expect(reschDone.interview.version).toBe(2);
      expect(reschDone.interview.start).toBe(istToUtcIso("2026-12-13", "16:00"));

      // Cancel int-05 with approval
      const { approval: cancelAp } = await service.proposeCancelInterview({
        caller: coord,
        interviewId: "int-05",
        reason: "Candidate withdrew",
      });
      const cancelDone = await service.executeApprovalDecision({
        caller: coord,
        approvalId: cancelAp.id,
        decision: "approve",
      });
      expect(cancelDone.interview.status).toBe("cancelled");
      expect(cancelDone.interview.version).toBe(2);
    } finally {
      await repo.close();
    }
  });
});
