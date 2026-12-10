import { defineAgent } from "eve";
import { resolveAgentModel, resolveReasoningEffort } from "./lib/model-config.js";

export default defineAgent({
  model: resolveAgentModel("coordinator"),
  reasoning: resolveReasoningEffort(),
});
