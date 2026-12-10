import "dotenv/config";
import { DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { createRepository } from "../src/db/factory.js";
import { computeAtRiskThisWeek } from "../src/domain/conflicts.js";
import { EXPECTED_RISK_IDS } from "../src/seed/expected-risks.js";
import { buildSeedFixture } from "../src/seed/fixture.js";

/**
 * One-command deterministic reset for the demo (always uses the Thursday 12:00 IST reference clock
 * unless REFERENCE_CLOCK_ISO is explicitly overridden).
 */
async function main(): Promise<void> {
  const clock = new FixedClock(process.env.REFERENCE_CLOCK_ISO?.trim() || DEFAULT_DEMO_CLOCK_ISO);
  const repo = await createRepository();
  try {
    const seed = buildSeedFixture(clock);
    await repo.resetWithSeed(seed);
    const risks = computeAtRiskThisWeek({
      interviews: await repo.listInterviews(),
      assignments: await repo.listAssignments(),
      people: await repo.listPeople(),
      feedbacks: await repo.listFeedbacks(),
      clock,
    });
    const actualIds = risks.map((r) => r.id).sort();
    if (JSON.stringify(actualIds) !== JSON.stringify([...EXPECTED_RISK_IDS])) {
      throw new Error(
        `Reset risk verification failed! Expected ${JSON.stringify(EXPECTED_RISK_IDS)}, got ${JSON.stringify(actualIds)}`,
      );
    }
    console.log(
      `Reset complete: ${seed.interviews.length} interviews, ${actualIds.length} expected risks verified (${clock.nowIso()}).`,
    );
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
