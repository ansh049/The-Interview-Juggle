import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Get detailed info for a single interview visible to the caller. Panelists only see others' feedback after submitting complete feedback.",
  inputSchema: z.object({
    interviewId: z.string().min(1),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      interview: z.record(z.string(), z.unknown()),
      candidate: z.record(z.string(), z.unknown()),
      role: z.record(z.string(), z.unknown()),
      startIst: z.string(),
      endIst: z.string(),
      assignments: z.array(z.record(z.string(), z.unknown())),
      visibleFeedbacks: z.array(z.record(z.string(), z.unknown())),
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
      const detail = await service.getInterviewDetailForCaller(caller, input.interviewId);
      return {
        ok: true as const,
        interview: detail.interview as unknown as Record<string, unknown>,
        candidate: detail.candidate as unknown as Record<string, unknown>,
        role: detail.role as unknown as Record<string, unknown>,
        startIst: detail.startIst,
        endIst: detail.endIst,
        assignments: detail.assignments as unknown as Record<string, unknown>[],
        visibleFeedbacks: detail.visibleFeedbacks as unknown as Record<string, unknown>[],
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
