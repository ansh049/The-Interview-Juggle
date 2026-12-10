import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Get Monday-Sunday Asia/Kolkata weekly summary including interview counts, risk IDs, and Section 12.4 feedback deadline/on-time metrics.",
  inputSchema: z.object({}),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      summary: z.record(z.string(), z.unknown()),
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
      const summary = await service.getWeekSummary(caller);
      return {
        ok: true as const,
        summary: summary as unknown as Record<string, unknown>,
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
