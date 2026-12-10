import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Check feedback completeness and targeted follow-up questions for an interview. Panelists cannot view others' feedback before submitting complete feedback.",
  inputSchema: z.object({
    interviewId: z.string().min(1),
    panelistId: z.string().min(1).optional(),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      interviewId: z.string(),
      items: z.array(z.record(z.string(), z.unknown())),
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
      const res = await service.getFeedbackStatus({
        caller,
        interviewId: input.interviewId,
        panelistId: input.panelistId,
      });
      return {
        ok: true as const,
        interviewId: res.interviewId,
        items: res.items as unknown as Record<string, unknown>[],
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
