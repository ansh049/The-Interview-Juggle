import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description: "Find conflict-free 9:00-18:00 IST slots for a set of panelists.",
  inputSchema: z.object({
    panelistIds: z.array(z.string().min(1)).min(1),
    windowStartIso: z.string().datetime({ offset: true }),
    windowEndIso: z.string().datetime({ offset: true }),
    durationMinutes: z.number().int().min(15).max(180).default(60),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      slots: z.array(
        z.object({
          start: z.string(),
          end: z.string(),
          startIst: z.string(),
          endIst: z.string(),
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
      const slots = await service.findFreeSlots({
        caller,
        panelistIds: input.panelistIds,
        windowStartIso: input.windowStartIso,
        windowEndIso: input.windowEndIso,
        durationMinutes: input.durationMinutes,
      });
      return { ok: true as const, slots };
    } catch (err) {
      return toToolError(err);
    }
  },
});
