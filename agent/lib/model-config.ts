import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import "dotenv/config";
import type { AgentStaticModelDefinition } from "eve";
import { mockModel } from "eve/evals";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
const RETIRED_GROQ_MODELS = new Set(["llama-3.1-8b-instant", "groq/llama-3.1-8b-instant"]);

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
      if (typeof body === "string") {
        try {
          const parsed = JSON.parse(body) as {
            max_tokens?: number;
            messages?: Array<Record<string, unknown>>;
          };
          if (typeof parsed.max_tokens === "number" && parsed.max_tokens > 8192) {
            parsed.max_tokens = 8192;
          }
          if (Array.isArray(parsed.messages)) {
            for (const msg of parsed.messages) {
              if (msg && typeof msg === "object") {
                delete msg.reasoning_content;
                delete msg.reasoning;
              }
            }
          }
          body = JSON.stringify(parsed);
        } catch {
          // leave non-JSON body unchanged
        }
      }

      return fetch(url, { ...init, headers, body });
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
