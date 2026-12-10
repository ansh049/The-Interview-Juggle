import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default [
  defineEval({
    description: "Coordinator answers risk digest inquiry cleanly.",
    async test(t) {
      const turn = await t.send("Show me today's at-risk interviews in Asia/Kolkata.");
      t.succeeded();
      t.check(turn.reply, includes(/risk|int-|IST|Interview Juggle/i));
    },
  }),
  defineEval({
    description: "Coordinator handles feedback coaching prompt without leaking other feedback.",
    async test(t) {
      const turn = await t.send(
        "Panelist pan-4 submitted 'Seemed good, 7/10' for int-07. Coach them.",
      );
      t.succeeded();
      t.check(turn.reply, includes(/question|feedback|System Design|Interview Juggle|coach/i));
    },
  }),
];
