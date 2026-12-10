import { defineAgent } from "eve";
import { resolveAgentModel, resolveReasoningEffort } from "../../lib/model-config.js";

export default defineAgent({
  description:
    "Specialist scheduler for checking interview conflicts, finding free IST slots, identifying qualified free backup panelists, and preparing reschedule proposals.",
  model: resolveAgentModel("scheduler"),
  reasoning: resolveReasoningEffort(),
});
