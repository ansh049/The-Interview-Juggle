import { defineTool } from "eve/tools";
import { z } from "zod";
import { formatApprovalCardText } from "../../src/services/coordinator-service.js";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Create a pending reschedule proposal for coordinator review without mutating the interview.",
  inputSchema: z.object({
    interviewId: z.string().min(1),
    newStart: z.string().datetime({ offset: true }),
    newEnd: z.string().datetime({ offset: true }),
    reason: z.string().min(3),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      approvalId: z.string(),
      cardText: z.string(),
      card: z.record(z.string(), z.unknown()),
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
      const res = await service.proposeReschedule({
        caller,
        interviewId: input.interviewId,
        newStart: input.newStart,
        newEnd: input.newEnd,
        reason: input.reason,
      });
      return {
        ok: true as const,
        approvalId: res.approval.id,
        cardText: formatApprovalCardText(res.card),
        card: res.card as unknown as Record<string, unknown>,
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
