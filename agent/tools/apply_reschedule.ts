import { defineTool } from "eve/tools";
import { z } from "zod";
import { formatIstDateTime } from "../../src/clock.js";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { coordinatorApprovalPolicy, toToolError } from "../lib/tool-helpers.js";

const InputSchema = z.object({
  interviewId: z.string().min(1),
  newStart: z.string().datetime({ offset: true }),
  newEnd: z.string().datetime({ offset: true }),
  reason: z.string().min(3),
});

export default defineTool({
  description:
    "Reschedule an interview to a conflict-free slot and sync calendar. Requires coordinator approval.",
  inputSchema: InputSchema,
  approval: coordinatorApprovalPolicy<z.infer<typeof InputSchema>>(
    (input) =>
      `Reschedule ${input.interviewId} -> ${formatIstDateTime(input.newStart)} to ${formatIstDateTime(input.newEnd)}. Reason: ${input.reason}.`,
  ),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      approvalId: z.string(),
      interviewId: z.string(),
      interviewVersion: z.number().int(),
      startIst: z.string(),
      endIst: z.string(),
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
      const res = await service.executeApprovedRescheduleDirect({
        caller,
        interviewId: input.interviewId,
        newStart: input.newStart,
        newEnd: input.newEnd,
        reason: input.reason,
        idempotencyKey: `eve-call:${ctx.callId}`,
      });
      return {
        ok: true as const,
        approvalId: res.approval.id,
        interviewId: res.interview.id,
        interviewVersion: res.interview.version,
        startIst: formatIstDateTime(res.interview.start),
        endIst: formatIstDateTime(res.interview.end),
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
