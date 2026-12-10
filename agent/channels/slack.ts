import { defaultSlackAuth, slackChannel } from "eve/channels/slack";

/**
 * Slack channel integration using portable credentials (`SLACK_BOT_TOKEN` and
 * `SLACK_SIGNING_SECRET`). Inbound requests are HMAC-SHA256 verified by eve's
 * Slack channel runtime before any hook executes.
 */
export default slackChannel({
  messageContext: {
    users: { email: true },
  },
  threadContext: {
    since: "last-agent-reply",
  },
  approvalChannel: () => "thread",
  onAppMention(ctx, message) {
    return { auth: defaultSlackAuth(message, ctx) };
  },
  onDirectMessage(ctx, message) {
    return { auth: defaultSlackAuth(message, ctx) };
  },
  onAnswers(ctx) {
    return { auth: ctx.defaultAuth };
  },
});
