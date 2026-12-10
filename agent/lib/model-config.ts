import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import "dotenv/config";
import type { AgentStaticModelDefinition } from "eve";
import { mockModel } from "eve/evals";

function resolveGroqKey(): string {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) return groqKey;

  // Also accept a Groq gsk_... key if placed in AI_GATEWAY_API_KEY
  const gatewayKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (gatewayKey && gatewayKey.startsWith("gsk_")) {
    return gatewayKey;
  }
  return "";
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

  const groqModelId = (process.env.EVE_MODEL?.trim() || "llama-3.1-8b-instant").replace(
    /^groq\//,
    "",
  );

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
      return fetch(url, { ...init, headers });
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
