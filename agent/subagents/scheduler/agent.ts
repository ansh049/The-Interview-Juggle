import { defineAgent } from "eve";
import {
  resolveAgentModel,
  resolveModelContextWindowTokens,
  resolveReasoningEffort,
} from "../../lib/model-config.js";

const contextWindow = resolveModelContextWindowTokens();

export default defineAgent({
  description:
    "Specialist scheduler for checking interview conflicts, finding free IST slots, identifying qualified free backup panelists, and preparing reschedule proposals.",
  model: resolveAgentModel("scheduler"),
  defaultTools: false,
  reasoning: resolveReasoningEffort(),
  ...(contextWindow !== undefined ? { modelContextWindowTokens: contextWindow } : {}),
});
