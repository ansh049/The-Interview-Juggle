import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Build a source-cited side-by-side debrief for an interview (coordinator or own-role hiring manager only). Excludes flagged remarks and never ranks or recommends hire/no-hire.",
  inputSchema: z.object({
    interviewId: z.string().min(1),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      debrief: z.record(z.string(), z.unknown()),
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
      const debrief = await service.buildDebrief({ caller, interviewId: input.interviewId });
      return {
        ok: true as const,
        debrief: debrief as unknown as Record<string, unknown>,
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
