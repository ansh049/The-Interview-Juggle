import { defineAgent } from "eve";
import {
  resolveAgentModel,
  resolveModelContextWindowTokens,
  resolveReasoningEffort,
} from "../../lib/model-config.js";

const contextWindow = resolveModelContextWindowTokens();

export default defineAgent({
  description:
    "Specialist debrief writer that synthesizes completed feedback side by side with agreements, disagreements, missing feedback, and source feedback IDs, without ranking candidates or recommending hire/no-hire.",
  model: resolveAgentModel("debrief-writer"),
  defaultTools: false,
  reasoning: resolveReasoningEffort(),
  ...(contextWindow !== undefined ? { modelContextWindowTokens: contextWindow } : {}),
});
