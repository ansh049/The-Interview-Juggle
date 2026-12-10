import { defineAgent } from "eve";
import {
  resolveAgentModel,
  resolveModelContextWindowTokens,
  resolveReasoningEffort,
} from "./lib/model-config.js";

const contextWindow = resolveModelContextWindowTokens();

export default defineAgent({
  model: resolveAgentModel("coordinator"),
  defaultTools: false,
  reasoning: resolveReasoningEffort(),
  ...(contextWindow !== undefined ? { modelContextWindowTokens: contextWindow } : {}),
});
