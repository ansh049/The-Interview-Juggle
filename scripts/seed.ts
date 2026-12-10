import "dotenv/config";
import { createClockFromEnv, DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { createRepository } from "../src/db/factory.js";
import { computeAtRiskThisWeek } from "../src/domain/conflicts.js";
import { EXPECTED_RISK_IDS } from "../src/seed/expected-risks.js";
import { buildSeedFixture } from "../src/seed/fixture.js";

async function main(): Promise<void> {
  const clock = process.env.REFERENCE_CLOCK_ISO
    ? createClockFromEnv()
    : new FixedClock(DEFAULT_DEMO_CLOCK_ISO);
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
    console.log(
      `Seeded ${seed.interviews.length} interviews, ${seed.people.length} people (${seed.people.filter((p) => p.kind === "panelist").length} panelists), ${seed.roles.length} roles at reference clock ${clock.nowIso()}.`,
    );
    console.log("Computed risk IDs:", actualIds);
    if (JSON.stringify(actualIds) !== JSON.stringify([...EXPECTED_RISK_IDS])) {
      throw new Error(
        `Seeded risk IDs mismatch! Expected ${JSON.stringify(EXPECTED_RISK_IDS)}, got ${JSON.stringify(actualIds)}`,
      );
    }
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
