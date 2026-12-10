import { defineAgent } from "eve";
import { mockModel } from "eve/evals";

const isMockModel = process.env.EVE_MOCK_MODEL === "1";

const model = isMockModel
  ? mockModel({
      modelId: "interview-juggle-mock",
      provider: "mock",
      respond: ({ lastUserMessage }) => {
        const text = (lastUserMessage ?? "").trim();
        return `Interview Juggle coordinator online. Received: "${text}". Use the coordinator tools or ask for today's risk digest, panelist backups, feedback coaching, or debriefs.`;
      },
    })
  : (process.env.EVE_MODEL ?? "anthropic/claude-sonnet-4.6");

export default defineAgent({
  model,
  reasoning: isMockModel ? undefined : "medium",
});
