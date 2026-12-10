import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { coordinatorApprovalPolicy, toToolError } from "../lib/tool-helpers.js";

const InputSchema = z.object({
  interviewId: z.string().min(1),
  fromPersonId: z.string().min(1),
  toPersonId: z.string().min(1),
  reason: z.string().min(3),
  notifyTargets: z.array(z.string()).default([]),
});

export default defineTool({
  description:
    "Swap a declined or conflicted panelist with a verified free backup panelist and sync calendar. Requires coordinator approval.",
  inputSchema: InputSchema,
  approval: coordinatorApprovalPolicy<z.infer<typeof InputSchema>>(
    (input) =>
      `Swap panelist on ${input.interviewId}: Before=${input.fromPersonId} -> After=${input.toPersonId}. Reason: ${input.reason}. Will notify: ${input.notifyTargets.length ? input.notifyTargets.join(", ") : `${input.fromPersonId}, ${input.toPersonId}`}.`,
  ),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      approvalId: z.string(),
      approvalStatus: z.string(),
      interviewId: z.string(),
      interviewVersion: z.number().int(),
      interviewStatus: z.string(),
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
      const result = await service.executeApprovedPanelistSwapDirect({
        caller,
        interviewId: input.interviewId,
        fromPersonId: input.fromPersonId,
        toPersonId: input.toPersonId,
        reason: input.reason,
        idempotencyKey: `eve-call:${ctx.callId}`,
      });
      return {
        ok: true as const,
        approvalId: result.approval.id,
        approvalStatus: result.approval.status,
        interviewId: result.interview.id,
        interviewVersion: result.interview.version,
        interviewStatus: result.interview.status,
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
