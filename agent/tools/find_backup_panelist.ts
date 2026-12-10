import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Find active, free, and competency-qualified backup panelists for a declined assignment.",
  inputSchema: z.object({
    interviewId: z.string().min(1),
    declinedPersonId: z.string().min(1),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      interviewId: z.string(),
      declinedPersonId: z.string(),
      requiredCompetencies: z.array(z.string()),
      backups: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          email: z.string(),
          competencyIds: z.array(z.string()),
        }),
      ),
    }),
    z.object({
      ok: z.literal(false),
      code: z.string(),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  ]),
  async execute(input, ctx) {
    try {
      const { service, repo } = await getCoordinatorService();
      const caller = await resolveAuthenticatedCaller(repo, ctx.session.auth.current);
      const res = await service.findBackupPanelist({
        caller,
        interviewId: input.interviewId,
        declinedPersonId: input.declinedPersonId,
      });
      return { ok: true as const, ...res };
    } catch (err) {
      return toToolError(err);
    }
  },
});
