import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Smoke test verifying the root coordinator agent replies.",
  async test(t) {
    const turn = await t.send("Hello, are you ready?");
    t.succeeded();
    t.check(turn.reply, includes(/interview|feedback|ready|help|track/i));
  },
});
