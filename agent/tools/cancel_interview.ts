import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { coordinatorApprovalPolicy, toToolError } from "../lib/tool-helpers.js";

const InputSchema = z.object({
  interviewId: z.string().min(1),
  reason: z.string().min(3),
});

export default defineTool({
  description:
    "Cancel an interview, cancel all queued reminders, and delete calendar event. Requires coordinator approval.",
  inputSchema: InputSchema,
  approval: coordinatorApprovalPolicy<z.infer<typeof InputSchema>>(
    (input) =>
      `Cancel interview ${input.interviewId} (status -> cancelled, queued reminders cancelled). Reason: ${input.reason}.`,
  ),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      approvalId: z.string(),
      interviewId: z.string(),
      interviewStatus: z.string(),
      interviewVersion: z.number().int(),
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
      const res = await service.executeApprovedCancelDirect({
        caller,
        interviewId: input.interviewId,
        reason: input.reason,
        idempotencyKey: `eve-call:${ctx.callId}`,
      });
      return {
        ok: true as const,
        approvalId: res.approval.id,
        interviewId: res.interview.id,
        interviewStatus: res.interview.status,
        interviewVersion: res.interview.version,
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
