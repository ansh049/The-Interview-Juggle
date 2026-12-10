import { fetchWithRetry, type RetryOptions } from "./retry.js";

export type SlackMode = "real" | "mock";

export interface SlackSendInput {
  readonly channel: string;
  readonly text: string;
  readonly threadTs?: string;
  readonly blocks?: readonly unknown[];
  readonly idempotencyKey: string;
}

export interface SlackSendResult {
  readonly ok: true;
  readonly mode: SlackMode;
  readonly channel: string;
  readonly ts: string;
  readonly deduplicated: boolean;
}

export interface SlackSender {
  readonly mode: SlackMode;
  postMessage(input: SlackSendInput): Promise<SlackSendResult>;
}

export function resolveSlackMode(): SlackMode {
  const raw = (process.env.SLACK_MODE ?? "mock").trim().toLowerCase();
  if (raw === "real" || raw === "mock") {
    return raw;
  }
  throw new Error(`Invalid SLACK_MODE "${raw}". Expected "real" or "mock".`);
}

export class MockSlackSender implements SlackSender {
  readonly mode: SlackMode = "mock";
  readonly sent: Array<SlackSendInput & { ts: string }> = [];
  private readonly seenKeys = new Map<string, SlackSendResult>();

  async postMessage(input: SlackSendInput): Promise<SlackSendResult> {
    const existing = this.seenKeys.get(input.idempotencyKey);
    if (existing) {
      return { ...existing, deduplicated: true };
    }
    const ts = `${Math.floor(Date.now() / 1000)}.${String(this.sent.length + 1).padStart(6, "0")}`;
    this.sent.push({ ...input, ts });
    const result: SlackSendResult = {
      ok: true,
      mode: "mock",
      channel: input.channel,
      ts,
      deduplicated: false,
    };
    this.seenKeys.set(input.idempotencyKey, result);
    return result;
  }
}

export class RealSlackSender implements SlackSender {
  readonly mode: SlackMode = "real";
  private readonly botToken: string;
  private readonly fetchImpl: typeof fetch;
  private readonly retryOptions: RetryOptions;
  private readonly seenKeys = new Map<string, SlackSendResult>();

  constructor(options: {
    botToken?: string;
    fetchImpl?: typeof fetch;
    retryOptions?: RetryOptions;
  } = {}) {
    const token = (options.botToken ?? process.env.SLACK_BOT_TOKEN ?? "").trim();
    if (!token) {
      throw new Error("SLACK_MODE=real requires SLACK_BOT_TOKEN (no silent fallback to mock).");
    }
    this.botToken = token;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.retryOptions = options.retryOptions ?? {};
  }

  async postMessage(input: SlackSendInput): Promise<SlackSendResult> {
    const existing = this.seenKeys.get(input.idempotencyKey);
    if (existing) {
      return { ...existing, deduplicated: true };
    }

    const res = await fetchWithRetry(
      this.fetchImpl,
      "https://slack.com/api/chat.postMessage",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.botToken}`,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({
          channel: input.channel,
          text: input.text,
          ...(input.threadTs ? { thread_ts: input.threadTs } : {}),
          ...(input.blocks ? { blocks: input.blocks } : {}),
        }),
      },
      this.retryOptions,
    );

    const payload = (await res.json()) as {
      ok?: boolean;
      error?: string;
      channel?: string;
      ts?: string;
    };

    if (!payload.ok || !payload.ts) {
      throw new Error(`Slack chat.postMessage failed: ${payload.error ?? "missing ts"}`);
    }

    const result: SlackSendResult = {
      ok: true,
      mode: "real",
      channel: payload.channel ?? input.channel,
      ts: payload.ts,
      deduplicated: false,
    };
    this.seenKeys.set(input.idempotencyKey, result);
    return result;
  }
}

export function createSlackSender(mode: SlackMode = resolveSlackMode()): SlackSender {
  if (mode === "real") {
    return new RealSlackSender();
  }
  return new MockSlackSender();
}
