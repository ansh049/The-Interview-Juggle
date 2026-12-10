import { defineSchedule } from "eve/schedules";
import { createCalendarAdapter } from "../../src/integrations/calendar.js";
import { createSlackSender } from "../../src/integrations/slack-notify.js";
import { runHourlyFeedbackSweep } from "../../src/services/schedule-service.js";
import { getClock, getRepository } from "../lib/runtime.js";

export default defineSchedule({
  cron: "0 * * * *",
  timezone: "Asia/Kolkata",
  async run() {
    const repo = await getRepository();
    const clock = getClock();
    const calendar = createCalendarAdapter();
    const slackSender = createSlackSender();

    await runHourlyFeedbackSweep({
      repo,
      clock,
      calendar,
      slack: slackSender,
    });
  },
});
