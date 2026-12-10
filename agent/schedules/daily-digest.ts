import { defineSchedule } from "eve/schedules";
import { createCalendarAdapter } from "../../src/integrations/calendar.js";
import { createSlackSender, resolveSlackMode } from "../../src/integrations/slack-notify.js";
import { runDailyDigest } from "../../src/services/schedule-service.js";
import slack from "../channels/slack.js";
import { getClock, getRepository } from "../lib/runtime.js";

export default defineSchedule({
  cron: "0 9 * * *",
  timezone: "Asia/Kolkata",
  async run({ to, waitUntil, appAuth }) {
    const repo = await getRepository();
    const clock = getClock();
    const calendar = createCalendarAdapter();
    const slackSender = createSlackSender();

    const result = await runDailyDigest({
      repo,
      clock,
      calendar,
      slack: slackSender,
    });

    const channelId = process.env.SLACK_COORDINATOR_CHANNEL_ID?.trim();
    if (result.sent && resolveSlackMode() === "real" && channelId) {
      waitUntil(
        to(slack, {
          channelId,
          initialMessage: { markdown: result.digestText },
        }).send(
          `Daily 09:00 IST digest posted (${result.riskIds.length} risks). Coordinate pending approvals.`,
          { auth: appAuth },
        ),
      );
    }
  },
});
