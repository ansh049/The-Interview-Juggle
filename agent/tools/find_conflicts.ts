import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Deterministically scan for at-risk interviews this week (pending RSVPs <=24h, declined assignments, overlaps, missing links, overdue/needs_detail feedback).",
  inputSchema: z.object({}),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      clockIst: z.string(),
      riskCount: z.number().int(),
      riskIds: z.array(z.string()),
      risks: z.array(z.record(z.string(), z.unknown())),
      overlaps: z.array(z.record(z.string(), z.unknown())),
    }),
    z.object({
      ok: z.literal(false),
      code: z.string(),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  ]),
  async execute(_input, ctx) {
    try {
      const { service, repo } = await getCoordinatorService();
      const caller = await resolveAuthenticatedCaller(repo, ctx.session.auth.current);
      const result = await service.findConflicts(caller);
      return {
        ok: true as const,
        clockIst: result.clockIst,
        riskCount: result.risks.length,
        riskIds: result.risks.map((r) => r.id),
        risks: result.risks as unknown as Record<string, unknown>[],
        overlaps: result.overlaps as unknown as Record<string, unknown>[],
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
