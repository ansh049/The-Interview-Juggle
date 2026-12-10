import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import "dotenv/config";
import type { AgentStaticModelDefinition } from "eve";
import { anthropic } from "eve/models/anthropic";
import { openai } from "eve/models/openai";
import { mockModel } from "eve/evals";

function resolveGeminiKey(): string | null {
  const explicit =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim();
  if (explicit) return explicit;

  // Support users who placed a Gemini key (AIza...) into AI_GATEWAY_API_KEY
  const gatewayKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (gatewayKey && gatewayKey.startsWith("AIza")) {
    return gatewayKey;
  }
  return null;
}

function resolveGroqKey(): string | null {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) return groqKey;

  const gatewayKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (gatewayKey && gatewayKey.startsWith("gsk_")) {
    return gatewayKey;
  }
  return null;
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

  const configuredModel = process.env.EVE_MODEL?.trim();
  const providerOverride = process.env.EVE_PROVIDER?.trim().toLowerCase();
  const geminiKey = resolveGeminiKey();

  if (providerOverride === "google" || providerOverride === "gemini" || (geminiKey && providerOverride !== "gateway")) {
    if (!geminiKey) {
      throw new Error(
        "EVE_PROVIDER=google requires GOOGLE_GENERATIVE_AI_API_KEY or GEMINI_API_KEY to be set.",
      );
    }
    const geminiModelId = (configuredModel || "gemini-3.5-flash-lite").replace(/^google\//, "");
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    return google(geminiModelId);
  }

  const groqKey = resolveGroqKey();
  if (providerOverride === "groq" || (groqKey && providerOverride !== "gateway")) {
    if (!groqKey) {
      throw new Error("EVE_PROVIDER=groq requires GROQ_API_KEY to be set.");
    }
    const groqModelId = (configuredModel || "llama-3.1-8b-instant").replace(/^groq\//, "");
    const groq = createOpenAICompatible({
      name: "groq",
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: groqKey,
      includeUsage: true,
    });
    return groq(groqModelId);
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (
    providerOverride === "openai" ||
    (!process.env.AI_GATEWAY_API_KEY?.trim() && openaiKey && providerOverride !== "gateway")
  ) {
    const modelId = configuredModel?.replace(/^openai\//, "") || undefined;
    return openai(modelId);
  }

  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (
    providerOverride === "anthropic" ||
    (!process.env.AI_GATEWAY_API_KEY?.trim() && anthropicKey && providerOverride !== "gateway")
  ) {
    const modelId = configuredModel?.replace(/^anthropic\//, "") || undefined;
    return anthropic(modelId);
  }

  return configuredModel || "google/gemini-3.5-flash-lite";
}

/**
 * Provides an explicit context window size for direct provider models (such as
 * Gemini `gemini-3.5-flash-lite`) or when `EVE_MODEL_CONTEXT_WINDOW_TOKENS`
 * is explicitly set so eve compiles compaction without failing a Gateway lookup.
 */
export function resolveModelContextWindowTokens(): number | undefined {
  if (process.env.EVE_MOCK_MODEL === "1") {
    return undefined;
  }
  const explicit = Number(process.env.EVE_MODEL_CONTEXT_WINDOW_TOKENS);
  if (Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  const providerOverride = process.env.EVE_PROVIDER?.trim().toLowerCase();
  if (resolveGeminiKey() || providerOverride === "google" || providerOverride === "gemini") {
    return 1_048_576;
  }
  if (resolveGroqKey() || providerOverride === "groq") {
    return 131_072;
  }
  const model = process.env.EVE_MODEL?.trim();
  if (model && !model.includes("/")) {
    return 1_048_576;
  }
  return undefined;
}

export function resolveReasoningEffort(): "medium" | undefined {
  if (process.env.EVE_MOCK_MODEL === "1") return undefined;
  const providerOverride = process.env.EVE_PROVIDER?.trim().toLowerCase();
  if (
    resolveGeminiKey() ||
    providerOverride === "google" ||
    providerOverride === "gemini" ||
    resolveGroqKey() ||
    providerOverride === "groq"
  ) {
    return undefined;
  }
  return "medium";
}
