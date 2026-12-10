import type { ApprovalConfiguration } from "eve/tools/approval";
import { DomainError } from "../../src/domain/schemas.js";
import { getRepository, resolveAuthenticatedCaller } from "./runtime.js";

export function toToolError(err: unknown): {
  ok: false;
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  if (err instanceof DomainError) {
    return err.toStructured();
  }
  return {
    ok: false,
    code: "INTERNAL_ERROR",
    message: err instanceof Error ? err.message : String(err),
  };
}

export function coordinatorApprovalPolicy<TInput>(
  formatPrompt: (input: TInput) => string,
): ApprovalConfiguration<TInput> {
  return {
    request: async ({ session }) => {
      try {
        const repo = await getRepository();
        const caller = await resolveAuthenticatedCaller(repo, session.auth.current);
        if (!caller.active || caller.kind !== "coordinator") {
          return {
            type: "denied",
            reason: `Only an active coordinator may initiate this action (caller is ${caller.kind}).`,
          };
        }
        return "user-approval";
      } catch (err) {
        return {
          type: "denied",
          reason: err instanceof Error ? err.message : "Unauthorized caller.",
        };
      }
    },
    response: async ({ response }) => {
      try {
        const repo = await getRepository();
        const responder = await resolveAuthenticatedCaller(repo, response.principal);
        if (!responder.active || responder.kind !== "coordinator") {
          return {
            status: "rejected",
            reason: `Only a coordinator may approve or deny (${responder.id} is ${responder.kind}).`,
          };
        }
        return { status: "allowed" };
      } catch {
        return {
          status: "rejected",
          reason: "Responder is not a verified coordinator.",
        };
      }
    },
    prompt: ({ input }) => formatPrompt(input),
  };
}
