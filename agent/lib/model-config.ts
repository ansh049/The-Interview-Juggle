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
  return process.env.EVE_MODEL ?? "anthropic/claude-sonnet-4.6";
}

export function resolveReasoningEffort(): "medium" | undefined {
  return process.env.EVE_MOCK_MODEL === "1" ? undefined : "medium";
}
