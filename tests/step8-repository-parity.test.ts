import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { MongoRepository } from "../src/db/mongo-repository.js";
import type { Repository } from "../src/db/repository.js";
import { SqliteRepository } from "../src/db/sqlite-repository.js";
import { computeAtRiskThisWeek } from "../src/domain/conflicts.js";
import { MockCalendarAdapter, type CalendarAdapter } from "../src/integrations/calendar.js";
import { MockSlackSender } from "../src/integrations/slack-notify.js";
import { EXPECTED_RISK_IDS } from "../src/seed/expected-risks.js";
import { buildSeedFixture } from "../src/seed/fixture.js";
import { CoordinatorService } from "../src/services/coordinator-service.js";

const tempDirs: string[] = [];

function createTempSqlitePath(): string {
  const dir = mkdtempSync(join(tmpdir(), "interview-juggle-step8-"));
  tempDirs.push(dir);
  return join(dir, "test.db");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function runSharedRepositoryBehavioralSuite(
  label: string,
  createRepo: () => Promise<Repository>,
) {
  describe(`Repository behavioral parity & concurrency (${label})`, () => {
    it("enforces seed parity, concurrent single-winner approval claim, and failed_pending_retry recovery", async () => {
      const clock = new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
      const repo = await createRepo();
      await repo.init();
      await repo.resetWithSeed(buildSeedFixture(clock));

      try {
        const risks = computeAtRiskThisWeek({
          interviews: await repo.listInterviews(),
          assignments: await repo.listAssignments(),
          people: await repo.listPeople(),
          feedbacks: await repo.listFeedbacks(),
          clock,
        });
        expect(risks.map((r) => r.id).sort()).toEqual(EXPECTED_RISK_IDS);

        const coord = (await repo.getPerson("coord-1"))!;
        const failOnceCal: CalendarAdapter = {
          mode: "mock",
          async listEvents() {
            return [];
          },
          async upsertEvent() {
            throw new Error("Transient 503");
          },
          async cancelEvent() {
            return { cancelled: true, mode: "mock" };
          },
        };

        const failingSvc = new CoordinatorService({
          repo,
          clock,
          calendar: failOnceCal,
          slack: new MockSlackSender(),
        });
        const { approval } = await failingSvc.proposePanelistChange({
          caller: coord,
          interviewId: "int-02",
          fromPersonId: "pan-3",
          toPersonId: "pan-4",
          reason: "Test retry recovery",
        });

        await expect(
          failingSvc.executeApprovalDecision({
            caller: coord,
            approvalId: approval.id,
            decision: "approve",
          }),
        ).rejects.toMatchObject({ code: "INTEGRATION_ERROR" });
        expect((await repo.getApproval(approval.id))?.status).toBe("failed_pending_retry");

        // Recover once calendar comes back online
        const healthyCal = new MockCalendarAdapter();
        const recoveredSvc = new CoordinatorService({
          repo,
          clock,
          calendar: healthyCal,
          slack: new MockSlackSender(),
        });
        const retryResult = await recoveredSvc.retryPendingApprovals(coord);
        expect(retryResult.completed).toEqual([approval.id]);
        expect(retryResult.stillFailing).toEqual([]);
        expect((await repo.getInterview("int-02"))?.version).toBe(2);

        // Concurrent double-approval race on a second proposal: only ONE wins
        const { approval: raceAp } = await recoveredSvc.proposeReschedule({
          caller: coord,
          interviewId: "int-03",
          newStart: "2026-12-13T10:30:00.000Z",
          newEnd: "2026-12-13T11:30:00.000Z",
          reason: "Race test",
        });

        const results = await Promise.allSettled([
          recoveredSvc.executeApprovalDecision({
            caller: coord,
            approvalId: raceAp.id,
            decision: "approve",
          }),
          recoveredSvc.executeApprovalDecision({
            caller: coord,
            approvalId: raceAp.id,
            decision: "approve",
          }),
        ]);
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect((await repo.getInterview("int-03"))?.version).toBe(2);
      } finally {
        await repo.close();
      }
    });
  });
}

runSharedRepositoryBehavioralSuite(
  "SqliteRepository",
  async () => new SqliteRepository(createTempSqlitePath()),
);

const testMongoUri = process.env.TEST_MONGODB_URI?.trim();
if (testMongoUri) {
  runSharedRepositoryBehavioralSuite(
    "MongoRepository",
    async () => new MongoRepository(testMongoUri, "interview_juggle_test"),
  );
}

describe("MongoRepository configuration validation", () => {
  it("throws INTEGRATION_ERROR when MONGODB_URI is empty", () => {
    expect(() => new MongoRepository("")).toThrow(/MONGODB_URI/);
  });
});
