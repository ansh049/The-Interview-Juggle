import { defineTool } from "eve/tools";
import { z } from "zod";
import { FeedbackRatingSchema, RecommendationSchema } from "../../src/domain/schemas.js";
import { getCoordinatorService, resolveAuthenticatedCaller } from "../lib/runtime.js";
import { toToolError } from "../lib/tool-helpers.js";

export default defineTool({
  description:
    "Submit or update a panelist's own feedback. Preserves rawText, validates ratings/evidence/strengths/concerns/recommendation, flags protected remarks, and returns at most 2 targeted follow-up questions.",
  inputSchema: z.object({
    interviewId: z.string().min(1),
    panelistId: z.string().min(1),
    rawText: z.string().optional(),
    ratings: z.array(FeedbackRatingSchema).optional(),
    strengths: z.array(z.string()).optional(),
    concerns: z.array(z.string()).optional(),
    recommendation: RecommendationSchema.nullable().optional(),
    explanation: z.string().nullable().optional(),
    confirm: z.boolean().optional(),
  }),
  outputSchema: z.union([
    z.object({
      ok: z.literal(true),
      feedbackId: z.string(),
      status: z.enum(["missing", "needs_detail", "complete"]),
      followUpRounds: z.number().int(),
      targetedQuestions: z.array(z.string()).max(2),
      escalateToCoordinator: z.boolean(),
      flaggedProtectedContent: z.boolean(),
      flags: z.array(z.string()),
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
      const res = await service.submitFeedback({
        caller,
        ...input,
      });
      return {
        ok: true as const,
        feedbackId: res.feedback.id,
        status: res.feedback.status,
        followUpRounds: res.feedback.followUpRounds,
        targetedQuestions: res.validation.targetedQuestions,
        escalateToCoordinator: res.validation.escalateToCoordinator,
        flaggedProtectedContent: res.flaggedProtectedContent,
        flags: res.feedback.flags,
      };
    } catch (err) {
      return toToolError(err);
    }
  },
});
