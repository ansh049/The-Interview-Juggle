import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { SqliteRepository } from "../src/db/sqlite-repository.js";
import { MockCalendarAdapter } from "../src/integrations/calendar.js";
import { MockSlackSender } from "../src/integrations/slack-notify.js";
import { EXPECTED_RISK_IDS } from "../src/seed/expected-risks.js";
import { buildSeedFixture } from "../src/seed/fixture.js";
import { runDailyDigest } from "../src/services/schedule-service.js";

const tempDirs: string[] = [];

function createTempSqlitePath(): string {
  const dir = mkdtempSync(join(tmpdir(), "interview-juggle-step6-"));
  tempDirs.push(dir);
  return join(dir, "test.db");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Step 6: End-to-end daily digest minimum demo", () => {
  it("lists exact expected risk IDs, surfaces int-02 approval card, cancels int-09 reminders, and deduplicates repeat runs", async () => {
    const dbPath = createTempSqlitePath();
    const clock = new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
    const repo = new SqliteRepository(dbPath);
    await repo.init();
    await repo.resetWithSeed(buildSeedFixture(clock));
    const calendar = new MockCalendarAdapter();
    const slack = new MockSlackSender();

    try {
      const first = await runDailyDigest({ repo, clock, calendar, slack });
      expect(first.sent).toBe(true);
      expect(first.deduplicated).toBe(false);
      expect(first.riskIds).toEqual(EXPECTED_RISK_IDS);
      expect(first.approvalCardText).toContain("int-02");
      expect(first.approvalCardText).toContain("pan-3");
      expect(first.approvalCardText).toContain("pan-4");
      expect(slack.sent).toHaveLength(1);

      // Cancelled interview queued reminder was cancelled and received 0 reminders
      const rems = await repo.listReminders("int-09");
      expect(rems[0]?.status).toBe("cancelled");

      // Repeated run with unchanged state sends 0 additional messages
      const second = await runDailyDigest({ repo, clock, calendar, slack });
      expect(second.sent).toBe(false);
      expect(second.deduplicated).toBe(true);
      expect(slack.sent).toHaveLength(1);
    } finally {
      await repo.close();
    }
  });
});
