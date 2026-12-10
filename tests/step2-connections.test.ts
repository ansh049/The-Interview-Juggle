import { describe, expect, it } from "vitest";
import {
  GoogleCalendarRealAdapter,
  MockCalendarAdapter,
  createCalendarAdapter,
} from "../src/integrations/calendar.js";
import {
  MockSlackSender,
  RealSlackSender,
  createSlackSender,
} from "../src/integrations/slack-notify.js";
import { ExternalServiceError, fetchWithRetry } from "../src/integrations/retry.js";
import slackChannel from "../agent/channels/slack.js";

describe("Step 2: Connections, Slack signature & resilience", () => {
  it("never falls back silently when CALENDAR_MODE=real lacks GOOGLE_CALENDAR_OAUTH_TOKEN", () => {
    const prevMode = process.env.CALENDAR_MODE;
    const prevToken = process.env.GOOGLE_CALENDAR_OAUTH_TOKEN;
    process.env.CALENDAR_MODE = "real";
    delete process.env.GOOGLE_CALENDAR_OAUTH_TOKEN;
    try {
      expect(() => createCalendarAdapter("real")).toThrow(/GOOGLE_CALENDAR_OAUTH_TOKEN/);
    } finally {
      if (prevMode === undefined) delete process.env.CALENDAR_MODE;
      else process.env.CALENDAR_MODE = prevMode;
      if (prevToken !== undefined) process.env.GOOGLE_CALENDAR_OAUTH_TOKEN = prevToken;
    }
  });

  it("never falls back silently when SLACK_MODE=real lacks SLACK_BOT_TOKEN", () => {
    const prevToken = process.env.SLACK_BOT_TOKEN;
    delete process.env.SLACK_BOT_TOKEN;
    try {
      expect(() => createSlackSender("real")).toThrow(/SLACK_BOT_TOKEN/);
    } finally {
      if (prevToken !== undefined) process.env.SLACK_BOT_TOKEN = prevToken;
    }
  });

  it("retries transient 429/503 responses and stops after maxAttempts", async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls += 1;
      if (calls < 3) {
        return new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "0" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const res = await fetchWithRetry(
      fakeFetch,
      "https://example.test/api",
      { method: "GET" },
      { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5, sleep: async () => {} },
    );
    expect(res.status).toBe(200);
    expect(calls).toBe(3);

    const always400: typeof fetch = async () => new Response("bad request", { status: 400 });
    await expect(
      fetchWithRetry(
        always400,
        "https://example.test/bad",
        { method: "GET" },
        { maxAttempts: 3, baseDelayMs: 1, sleep: async () => {} },
      ),
    ).rejects.toBeInstanceOf(ExternalServiceError);
  });

  it("deduplicates writes by idempotencyKey in mock Slack and mock Calendar adapters", async () => {
    const slack = new MockSlackSender();
    const first = await slack.postMessage({
      channel: "C123",
      text: "Digest",
      idempotencyKey: "digest-2026-12-10",
    });
    const second = await slack.postMessage({
      channel: "C123",
      text: "Digest",
      idempotencyKey: "digest-2026-12-10",
    });
    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(slack.sent).toHaveLength(1);

    const cal = new MockCalendarAdapter();
    const c1 = await cal.upsertEvent({
      idempotencyKey: "cal-1",
      summary: "Interview",
      start: "2026-12-10T09:00:00.000Z",
      end: "2026-12-10T10:00:00.000Z",
      attendees: ["p1@example.com"],
    });
    const c2 = await cal.upsertEvent({
      idempotencyKey: "cal-1",
      summary: "Interview",
      start: "2026-12-10T09:00:00.000Z",
      end: "2026-12-10T10:00:00.000Z",
      attendees: ["p1@example.com"],
    });
    expect(c1.eventId).toBe(c2.eventId);
    const listed = await cal.listEvents({
      timeMin: "2026-12-10T08:00:00.000Z",
      timeMax: "2026-12-10T11:00:00.000Z",
    });
    expect(listed).toHaveLength(1);
  });

  it("supports real Slack & Google Calendar adapters against injected fetch", async () => {
    const slack = new RealSlackSender({
      botToken: "xoxb-test",
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: true, channel: "C99", ts: "170000.001" }), {
          status: 200,
        }),
    });
    const sent = await slack.postMessage({
      channel: "C99",
      text: "Hello",
      idempotencyKey: "k1",
    });
    expect(sent.mode).toBe("real");
    expect(sent.ts).toBe("170000.001");

    const cal = new GoogleCalendarRealAdapter({
      oauthToken: "ya29.test",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                id: "evt-1",
                summary: "Backend Screen",
                start: { dateTime: "2026-12-10T10:00:00Z" },
                end: { dateTime: "2026-12-10T11:00:00Z" },
                attendees: [{ email: "pan@example.com" }],
              },
            ],
          }),
          { status: 200 },
        ),
    });
    const events = await cal.listEvents({
      timeMin: "2026-12-10T00:00:00Z",
      timeMax: "2026-12-11T00:00:00Z",
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.id).toBe("evt-1");
  });

  it("defines Slack channel route /eve/v1/slack with signature verification", async () => {
    const slackRoute = slackChannel.routes?.find((r) => r.path === "/eve/v1/slack");
    expect(slackRoute).toBeDefined();
    const prevSecret = process.env.SLACK_SIGNING_SECRET;
    process.env.SLACK_SIGNING_SECRET = "test-signing-secret";
    try {
      const req = new Request("http://localhost/eve/v1/slack", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "url_verification", challenge: "abc" }),
      });
      const res = await slackRoute!.handler(
        req,
        {
          waitUntil: () => {},
          from: () => {
            throw new Error("should not dispatch unsigned request");
          },
          resolveSession: async () => undefined,
        } as never,
      );
      expect(res).toBeInstanceOf(Response);
      expect((res as Response).status).toBe(401);
    } finally {
      if (prevSecret === undefined) delete process.env.SLACK_SIGNING_SECRET;
      else process.env.SLACK_SIGNING_SECRET = prevSecret;
    }
  });
});
