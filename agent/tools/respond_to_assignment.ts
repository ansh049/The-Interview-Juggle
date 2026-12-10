import { defineTool } from "eve/tools";
import { z } from "zod";
import { RsvpStatusSchema } from "../../src/domain/schemas.js";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Record a panelist's RSVP (accepted or declined) on their own assignment (or by coordinator). Declining creates a risk without auto-swapping.",
  inputSchema: z.object({
    interviewId: z.string().min(1),
    personId: z.string().min(1),
    rsvp: RsvpStatusSchema,
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      interviewId: z.string(),
      interviewStatus: z.string(),
      interviewVersion: z.number().int(),
      rsvp: RsvpStatusSchema,
      suggestedBackups: z.array(z.object({ id: z.string(), name: z.string() })),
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
      const res = await service.respondToAssignment({
        caller,
        interviewId: input.interviewId,
        personId: input.personId,
        rsvp: input.rsvp,
      });
      return {
        ok: true as const,
        interviewId: res.interview.id,
        interviewStatus: res.interview.status,
        interviewVersion: res.interview.version,
        rsvp: res.assignment.rsvp,
        suggestedBackups: res.suggestedBackups,
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
