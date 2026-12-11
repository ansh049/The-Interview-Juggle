import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import "dotenv/config";
import type { AgentStaticModelDefinition } from "eve";
import { mockModel } from "eve/evals";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
const RETIRED_GROQ_MODELS = new Set(["llama-3.1-8b-instant", "groq/llama-3.1-8b-instant"]);

interface RateLimitState {
  remainingTokens: number | null;
  resetAtMs: number;
}

class GroqPromptBudgetError extends Error {}

const groqRateState: RateLimitState = {
  remainingTokens: null,
  resetAtMs: 0,
};

interface GroqWaiter {
  resolve: (release: () => void) => void;
  reject: (error: unknown) => void;
  signal?: AbortSignal | null;
  onAbort?: () => void;
}

let activeGroqCalls = 0;
const groqWaiters: GroqWaiter[] = [];

function resolveMaxConcurrentGroqCalls(): number {
  const raw = Number(process.env.GROQ_MAX_CONCURRENT_REQUESTS ?? "2");
  return Number.isFinite(raw) ? Math.max(1, Math.min(4, Math.floor(raw))) : 2;
}

function acquireGroqSlot(signal?: AbortSignal | null): Promise<() => void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }

  if (activeGroqCalls < resolveMaxConcurrentGroqCalls() && groqWaiters.length === 0) {
    activeGroqCalls += 1;
    return Promise.resolve(createGroqRelease());
  }

  return new Promise((resolve, reject) => {
    const waiter: GroqWaiter = { resolve, reject, signal };
    if (signal) {
      waiter.onAbort = () => {
        const index = groqWaiters.indexOf(waiter);
        if (index >= 0) groqWaiters.splice(index, 1);
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal.addEventListener("abort", waiter.onAbort, { once: true });
    }
    groqWaiters.push(waiter);
  });
}

function createGroqRelease(): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    while (groqWaiters.length > 0) {
      const next = groqWaiters.shift()!;
      if (next.signal?.aborted) {
        next.signal.removeEventListener("abort", next.onAbort!);
        next.reject(new DOMException("Aborted", "AbortError"));
        continue;
      }
      next.signal?.removeEventListener("abort", next.onAbort!);
      next.resolve(createGroqRelease());
      return;
    }
    activeGroqCalls -= 1;
  };
}

async function withGroqSlot<T>(task: () => Promise<T>, signal?: AbortSignal | null): Promise<T> {
  const release = await acquireGroqSlot(signal);
  try {
    return await task();
  } finally {
    release();
  }
}

function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function parseDurationToMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.ceil(Number(trimmed) * 1000);
  }
  let totalMs = 0;
  let matched = false;
  for (const match of trimmed.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/gi)) {
    matched = true;
    const val = Number(match[1]);
    const unit = match[2]!.toLowerCase();
    if (unit === "ms") totalMs += val;
    else if (unit === "s") totalMs += val * 1000;
    else if (unit === "m") totalMs += val * 60_000;
    else if (unit === "h") totalMs += val * 3_600_000;
  }
  return matched ? Math.ceil(totalMs) : null;
}

function updateRateLimitFromHeaders(headers: Headers): void {
  const remainingRaw = headers.get("x-ratelimit-remaining-tokens");
  const resetRaw = headers.get("x-ratelimit-reset-tokens");
  if (remainingRaw !== null) {
    const rem = Number(remainingRaw);
    if (Number.isFinite(rem)) {
      groqRateState.remainingTokens = rem;
    }
  }
  const resetMs = parseDurationToMs(resetRaw);
  if (resetMs !== null) {
    groqRateState.resetAtMs = Date.now() + resetMs;
  }
}

function resolveMaxPromptTokens(): number {
  const raw = Number(process.env.GROQ_MAX_PROMPT_TOKENS ?? "5000");
  return Number.isFinite(raw) ? Math.max(1000, Math.min(7000, Math.floor(raw))) : 5000;
}

function estimateRequestTokens(body: Record<string, unknown>): number {
  return Math.ceil(JSON.stringify(body).length / 4);
}

function trimOldConversationTurns(body: Record<string, unknown>): number {
  const messages = body.messages;
  if (!Array.isArray(messages)) return 0;

  const maxPromptTokens = resolveMaxPromptTokens();
  let estimatedTokens = estimateRequestTokens(body);
  while (estimatedTokens > maxPromptTokens) {
    const userIndexes = messages.flatMap((message, index) => {
      if (!message || typeof message !== "object") return [];
      return (message as { role?: unknown }).role === "user" ? [index] : [];
    });
    if (userIndexes.length < 2) break;

    const firstUser = userIndexes[0]!;
    const nextUser = userIndexes[1]!;
    const keptMessages = messages.filter((message, index) => {
      if (index < firstUser || index >= nextUser) return true;
      if (!message || typeof message !== "object") return false;
      const role = (message as { role?: unknown }).role;
      return role === "system" || role === "developer";
    });
    if (keptMessages.length === messages.length) break;
    body.messages = keptMessages;
    estimatedTokens = estimateRequestTokens(body);
  }

  if (estimatedTokens > maxPromptTokens) {
    throw new GroqPromptBudgetError(
      `Groq request still needs about ${estimatedTokens.toLocaleString()} prompt tokens after trimming older chat turns; the configured GROQ_MAX_PROMPT_TOKENS limit is ${maxPromptTokens.toLocaleString()}. Shorten the current request or reduce the tools/context sent to the model.`,
    );
  }
  return estimatedTokens;
}

function resolveGroqKey(): string {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) return groqKey;

  const gatewayKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (gatewayKey && gatewayKey.startsWith("gsk_")) {
    return gatewayKey;
  }
  return "";
}

export function resolveGroqModelId(): string {
  const raw = process.env.EVE_MODEL?.trim();
  if (!raw || RETIRED_GROQ_MODELS.has(raw)) {
    return DEFAULT_GROQ_MODEL;
  }
  return raw.replace(/^groq\//, "");
}

export function resolveAgentModel(roleLabel: string): AgentStaticModelDefinition {
  if (process.env.EVE_MOCK_MODEL === "1") {
    return mockModel({
      modelId: `interview-juggle-${roleLabel}`,
      provider: "mock",
      respond: ({ lastUserMessage }) => {
        const text = (lastUserMessage ?? "").trim();
        return `[${roleLabel}] Interview Juggle mock response for: "${text}"`;
      },
    });
  }

  const groqModelId = resolveGroqModelId();

  const groq = createOpenAICompatible({
    name: "groq",
    baseURL: "https://api.groq.com/openai/v1",
    apiKey: resolveGroqKey() || "unconfigured-groq-api-key",
    includeUsage: true,
    fetch: async (url, init) => {
      const key = resolveGroqKey();
      if (!key) {
        throw new Error(
          "GROQ_API_KEY is missing in .env (set GROQ_API_KEY=gsk_... or EVE_MOCK_MODEL=1).",
        );
      }
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${key}`);

      let body = init?.body;
      let estimatedPromptTokens = 1500;
      if (typeof body === "string") {
        try {
          const parsed = JSON.parse(body) as {
            model?: string;
            max_tokens?: number;
            reasoning_effort?: string;
            messages?: Array<Record<string, unknown>>;
          };
          if (typeof parsed.max_tokens === "number" && parsed.max_tokens > 2048) {
            parsed.max_tokens = 2048;
          }
          if ((parsed.model ?? groqModelId).includes("gpt-oss") && !parsed.reasoning_effort) {
            parsed.reasoning_effort = "low";
          }
          if (Array.isArray(parsed.messages)) {
            for (const msg of parsed.messages) {
              if (msg && typeof msg === "object") {
                delete msg.reasoning_content;
                delete msg.reasoning;
              }
            }
          }
          estimatedPromptTokens = trimOldConversationTurns(parsed);
          body = JSON.stringify(parsed);
        } catch (error) {
          if (error instanceof GroqPromptBudgetError) throw error;
          // leave non-JSON body unchanged
        }
      }

      return withGroqSlot(async () => {
        // Pace requests proactively when Groq's remaining TPM bucket is below this step's prompt size
        const now = Date.now();
        if (
          groqRateState.remainingTokens !== null &&
          now < groqRateState.resetAtMs &&
          groqRateState.remainingTokens < Math.min(estimatedPromptTokens, 6500)
        ) {
          const paceMs = Math.min(groqRateState.resetAtMs - now + 400, 62_000);
          await sleepWithAbort(paceMs, init?.signal);
        }

        const maxAttempts = 4;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const response = await fetch(url, { ...init, headers, body });
          updateRateLimitFromHeaders(response.headers);

          if (response.status !== 429 || attempt === maxAttempts - 1) {
            return response;
          }

          let waitMs =
            parseDurationToMs(response.headers.get("retry-after")) ??
            parseDurationToMs(response.headers.get("x-ratelimit-reset-tokens"));

          if (waitMs === null) {
            try {
              const errText = await response.clone().text();
              const match = errText.match(/try again in\s+([0-9.]+(?:ms|s|m))/i);
              waitMs = parseDurationToMs(match?.[1]);
            } catch {
              // ignore clone errors
            }
          }

          const boundedWaitMs = Math.min(Math.max((waitMs ?? 12_000) + 600, 2000), 62_000);
          await sleepWithAbort(boundedWaitMs, init?.signal);
        }

        return fetch(url, { ...init, headers, body });
      }, init?.signal);
    },
  });

  return groq(groqModelId);
}

export function resolveModelContextWindowTokens(): number | undefined {
  if (process.env.EVE_MOCK_MODEL === "1") {
    return undefined;
  }
  const explicit = Number(process.env.EVE_MODEL_CONTEXT_WINDOW_TOKENS);
  if (Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  return 131_072;
}

export function resolveReasoningEffort(): undefined {
  return undefined;
}
