import "dotenv/config";
import type { AgentStaticModelDefinition } from "eve";
import { mockModel } from "eve/evals";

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
  return process.env.EVE_MODEL?.trim() || "anthropic/claude-sonnet-4.6";
}

/**
 * Provides an explicit context window size when `EVE_MODEL_CONTEXT_WINDOW_TOKENS`
 * is set or when `EVE_MODEL` is an unlisted/non-prefixed model ID (such as
 * `llama-3.1-8b-instant`) so eve can compile compaction without failing an AI
 * Gateway catalog lookup.
 */
export function resolveModelContextWindowTokens(): number | undefined {
  if (process.env.EVE_MOCK_MODEL === "1") {
    return undefined;
  }
  const explicit = Number(process.env.EVE_MODEL_CONTEXT_WINDOW_TOKENS);
  if (Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  const model = process.env.EVE_MODEL?.trim();
  if (model && !model.includes("/")) {
    return 131_072;
  }
  return undefined;
}

export function resolveReasoningEffort(): "medium" | undefined {
  return process.env.EVE_MOCK_MODEL === "1" ? undefined : "medium";
}
