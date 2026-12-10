import { defineAgent } from "eve";
import { resolveAgentModel, resolveReasoningEffort } from "../../lib/model-config.js";

export default defineAgent({
  description:
    "Specialist feedback coach that turns vague interview submissions (e.g. 'Seemed good, 7/10') into concrete, competency-aligned structured feedback using at most 2 targeted questions per turn for up to 2 rounds.",
  model: resolveAgentModel("feedback-coach"),
  reasoning: resolveReasoningEffort(),
});
