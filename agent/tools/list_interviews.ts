import { defineTool } from "eve/tools";
import { z } from "zod";
import { InterviewStatusSchema } from "../../src/domain/schemas.js";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "List interviews visible to the authenticated caller (coordinator: all; hiring manager: own roles; panelist: assigned interviews).",
  inputSchema: z.object({
    status: InterviewStatusSchema.optional(),
    roleId: z.string().min(1).optional(),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      count: z.number().int(),
      interviews: z.array(z.record(z.string(), z.unknown())),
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
      const items = await service.listInterviewsForCaller(caller, input);
      return {
        ok: true as const,
        count: items.length,
        interviews: items.map((item) => ({
          id: item.interview.id,
          candidateName: item.candidateName,
          roleTitle: item.roleTitle,
          round: item.interview.round,
          status: item.interview.status,
          version: item.interview.version,
          startIst: item.startIst,
          endIst: item.endIst,
          meetingLink: item.interview.meetingLink ?? null,
          assignments: item.assignments.map((a) => ({
            personId: a.personId,
            rsvp: a.rsvp,
            focusCompetencyIds: a.focusCompetencyIds,
          })),
        })),
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
