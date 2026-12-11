import "dotenv/config";
import { createCalendarAdapter, resolveCalendarMode } from "../src/integrations/calendar.js";
import { createSlackSender, resolveSlackMode } from "../src/integrations/slack-notify.js";

async function main(): Promise<void> {
  const slackMode = resolveSlackMode();
  const calendarMode = resolveCalendarMode();

  console.log(`Slack mode: ${slackMode}`);
  console.log(`Calendar mode: ${calendarMode}`);

  if (slackMode === "real") {
    const channel = process.env.SLACK_COORDINATOR_CHANNEL_ID?.trim();
    const signingSecret = process.env.SLACK_SIGNING_SECRET?.trim();
    if (!process.env.SLACK_BOT_TOKEN?.trim()) {
      throw new Error("SLACK_MODE=real requires SLACK_BOT_TOKEN.");
    }
    if (!signingSecret) {
      throw new Error("SLACK_MODE=real requires SLACK_SIGNING_SECRET for inbound Slack request verification.");
    }
    if (!channel) {
      throw new Error("SLACK_MODE=real requires SLACK_COORDINATOR_CHANNEL_ID.");
    }
    const sender = createSlackSender("real");
    const res = await sender.postMessage({
      channel,
      text: "Interview Juggle Step 2 verification ping.",
      idempotencyKey: `verify-step2-${Date.now()}`,
    });
    console.log("VERIFIED real Slack chat.postMessage:", res);
  } else {
    console.log(
      "UNVERIFIED real Slack message (SLACK_MODE=mock; set SLACK_MODE=real, SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET, SLACK_COORDINATOR_CHANNEL_ID to test live).",
    );
    const mockSlack = createSlackSender("mock");
    const res = await mockSlack.postMessage({
      channel: "C_MOCK_COORD",
      text: "Interview Juggle Step 2 mock verification ping.",
      idempotencyKey: "verify-step2-mock",
    });
    console.log("Verified mock Slack sender:", res);
  }

  if (calendarMode === "real") {
    const cal = createCalendarAdapter("real");
    const now = new Date();
    const weekLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const events = await cal.listEvents({
      timeMin: now.toISOString(),
      timeMax: weekLater.toISOString(),
    });
    console.log(`VERIFIED real Google Calendar listEvents: ${events.length} events returned.`);
  } else {
    console.log(
      "UNVERIFIED real Google Calendar read (CALENDAR_MODE=mock; set CALENDAR_MODE=real and GOOGLE_CALENDAR_OAUTH_TOKEN to test live).",
    );
    const mockCal = createCalendarAdapter("mock");
    const events = await mockCal.listEvents({
      timeMin: "2026-12-07T00:00:00.000Z",
      timeMax: "2026-12-14T00:00:00.000Z",
    });
    console.log(`Verified mock Calendar adapter: ${events.length} events returned.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
