import { defineTool } from "eve/tools";
import { z } from "zod";
import { getCoordinatorService, getRepository, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

const InputSchema = z.object({
  audience: z.enum(["internal", "candidate"]),
  channel: z.string().min(1),
  text: z.string().min(1),
  idempotencyKey: z.string().min(1),
  interviewId: z.string().min(1).optional(),
  personId: z.string().min(1).optional(),
  reminderType: z.string().min(1).optional(),
});

export default defineTool({
  description:
    "Send an internal reminder/digest (no approval needed) or a candidate message (requires coordinator approval). Never sends to cancelled interviews.",
  inputSchema: InputSchema,
  approval: {
    request: async ({ session, toolInput }) => {
      if (toolInput?.audience !== "candidate") {
        return "not-applicable";
      }
      const repo = await getRepository();
      const caller = await resolveAuthenticatedCaller(repo, session.auth.current);
      if (!caller.active || caller.kind !== "coordinator") {
        return {
          type: "denied",
          reason: "Only an active coordinator may send candidate messages.",
        };
      }
      return "user-approval";
    },
    response: async ({ response }) => {
      const repo = await getRepository();
      const responder = await resolveAuthenticatedCaller(repo, response.principal).catch(() => null);
      if (!responder || !responder.active || responder.kind !== "coordinator") {
        return { status: "rejected", reason: "Only a coordinator may approve candidate messages." };
      }
      return { status: "allowed" };
    },
    prompt: ({ input }) =>
      `Send candidate message to ${input.channel} (${input.interviewId ?? "general"}): "${input.text.slice(0, 140)}"`,
  },
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      sent: z.boolean(),
      deduplicated: z.boolean(),
      skippedReason: z.string().optional(),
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
      const res = await service.sendInternalMessage({
        caller,
        channel: input.channel,
        text: input.text,
        idempotencyKey: input.idempotencyKey,
        interviewId: input.interviewId,
        personId: input.personId,
        reminderType: input.reminderType,
      });
      return { ok: true as const, ...res };
    } catch (err) {
      return toToolError(err);
    }
  },
});
