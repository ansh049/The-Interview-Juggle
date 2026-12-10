import "dotenv/config";
import { DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { MongoRepository } from "../src/db/mongo-repository.js";
import { computeAtRiskThisWeek } from "../src/domain/conflicts.js";
import { EXPECTED_RISK_IDS } from "../src/seed/expected-risks.js";
import { buildSeedFixture } from "../src/seed/fixture.js";

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    console.log("UNVERIFIED MongoDB live parity: MONGODB_URI is not set.");
    return;
  }

  const clock = new FixedClock(process.env.REFERENCE_CLOCK_ISO?.trim() || DEFAULT_DEMO_CLOCK_ISO);
  const repo = new MongoRepository(uri, process.env.MONGODB_DB_NAME ?? "interview_juggle");
  await repo.init();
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
      throw new Error(`MongoDB risk parity mismatch: ${JSON.stringify(actualIds)}`);
    }
    console.log(
      `VERIFIED MongoDB repository (${repo.constructor.name}): ${seed.interviews.length} interviews, ${actualIds.length}/7 expected risks.`,
    );
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
