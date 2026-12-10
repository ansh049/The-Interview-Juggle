import "dotenv/config";
import { DEFAULT_DEMO_CLOCK_ISO, FixedClock } from "../src/clock.js";
import { createRepository } from "../src/db/factory.js";
import { createCalendarAdapter } from "../src/integrations/calendar.js";
import { createSlackSender } from "../src/integrations/slack-notify.js";
import {
  runDailyDigest,
  runHourlyFeedbackSweep,
  runHourlyRiskScan,
  runWeeklySummary,
} from "../src/services/schedule-service.js";

async function main(): Promise<void> {
  const job = process.argv[2] ?? "daily-digest";
  const clock = new FixedClock(process.env.REFERENCE_CLOCK_ISO?.trim() || DEFAULT_DEMO_CLOCK_ISO);
  const repo = await createRepository();
  const calendar = createCalendarAdapter();
  const slack = createSlackSender();

  try {
    if (job === "daily-digest") {
      const res = await runDailyDigest({ repo, clock, calendar, slack });
      console.log(JSON.stringify(res, null, 2));
    } else if (job === "hourly-risks") {
      const res = await runHourlyRiskScan({ repo, clock, calendar, slack });
      console.log(JSON.stringify(res, null, 2));
    } else if (job === "hourly-feedback") {
      const res = await runHourlyFeedbackSweep({ repo, clock, calendar, slack });
      console.log(JSON.stringify(res, null, 2));
    } else if (job === "weekly-summary") {
      const res = await runWeeklySummary({ repo, clock, calendar, slack });
      console.log(JSON.stringify(res, null, 2));
    } else {
      throw new Error(
        `Unknown schedule "${job}". Expected daily-digest | hourly-risks | hourly-feedback | weekly-summary.`,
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
