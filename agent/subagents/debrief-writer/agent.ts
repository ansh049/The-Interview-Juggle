import { defineAgent } from "eve";
import { resolveAgentModel, resolveReasoningEffort } from "../../lib/model-config.js";

export default defineAgent({
  description:
    "Specialist debrief writer that synthesizes completed feedback side by side with agreements, disagreements, missing feedback, and source feedback IDs, without ranking candidates or recommending hire/no-hire.",
  model: resolveAgentModel("debrief-writer"),
  reasoning: resolveReasoningEffort(),
});
