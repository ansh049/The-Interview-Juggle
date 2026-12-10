import { defineChannel, GET, POST } from "eve/channels";
import { formatIstDateTime, getIstWeekBounds } from "../../src/clock.js";
import { DomainError, type Recommendation } from "../../src/domain/schemas.js";
import { canAccessInterview, canViewPanelistFeedback } from "../../src/domain/auth.js";
import { computeFeedbackMetrics } from "../../src/domain/feedback-rules.js";
import { createCalendarAdapter } from "../../src/integrations/calendar.js";
import { createSlackSender } from "../../src/integrations/slack-notify.js";
import { buildSeedFixture } from "../../src/seed/fixture.js";
import {
  runDailyDigest,
  runHourlyFeedbackSweep,
  runHourlyRiskScan,
  runWeeklySummary,
} from "../../src/services/schedule-service.js";
import { resolveGroqModelId } from "../lib/model-config.js";
import { getCoordinatorService } from "../lib/runtime.js";

function isStrictUiAuthEnabled(): boolean {
  return process.env.NODE_ENV === "production" || process.env.UI_STRICT_AUTH === "1";
}

function isPersonaSwitchAllowed(): boolean {
  if (process.env.UI_ALLOW_PERSONA_SWITCH === "0") return false;
  if (!isStrictUiAuthEnabled()) return true;
  return process.env.UI_ALLOW_PERSONA_SWITCH === "1";
}

function getUiIntegrationSummary() {
  const dbAdapter = (process.env.DB_ADAPTER ?? "sqlite").trim().toLowerCase();
  const calendarMode = (process.env.CALENDAR_MODE ?? "mock").trim().toLowerCase();
  const slackMode = (process.env.SLACK_MODE ?? "mock").trim().toLowerCase();
  const groqKeyConfigured = Boolean(
    process.env.GROQ_API_KEY?.trim() || process.env.AI_GATEWAY_API_KEY?.trim()?.startsWith("gsk_"),
  );
  return {
    dbAdapter,
    dbConfigured: dbAdapter === "mongodb" ? Boolean(process.env.MONGODB_URI?.trim()) : true,
    calendarMode,
    calendarConfigured: calendarMode === "real" ? Boolean(process.env.GOOGLE_CALENDAR_OAUTH_TOKEN?.trim()) : true,
    slackMode,
    slackConfigured: slackMode === "real" ? Boolean(process.env.SLACK_BOT_TOKEN?.trim() && process.env.SLACK_SIGNING_SECRET?.trim()) : true,
    llmProvider: process.env.EVE_MOCK_MODEL === "1" ? "mock" : "groq",
    llmModel: resolveGroqModelId(),
    llmKeyConfigured: process.env.EVE_MOCK_MODEL === "1" ? true : groqKeyConfigured,
    strictAuth: isStrictUiAuthEnabled(),
    personaSwitchAllowed: isPersonaSwitchAllowed(),
  };
}

function resolveCallerId(request: Request): string {
  const strictAuth = isStrictUiAuthEnabled();
  const configuredToken = process.env.EVE_HTTP_BEARER_TOKEN?.trim();
  const authHeader = request.headers.get("authorization")?.trim() ?? "";
  const presented = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (strictAuth) {
    if (!configuredToken || presented !== configuredToken) {
      throw new DomainError("UNAUTHORIZED", "Valid bearer token required.");
    }
  } else if (presented && configuredToken && presented !== configuredToken) {
    throw new DomainError("UNAUTHORIZED", "Invalid bearer token.");
  }

  const fixedCaller = process.env.EVE_AUTH_DEFAULT_CALLER_ID?.trim() || process.env.EVE_DEV_CALLER_ID?.trim() || "coord-1";
  if (!isPersonaSwitchAllowed()) {
    return fixedCaller;
  }

  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("callerId")?.trim();
  const fromHeader = request.headers.get("x-caller-id")?.trim();
  return fromQuery || fromHeader || fixedCaller;
}

function errorResponse(err: unknown): Response {
  if (err instanceof DomainError) {
    const statusMap: Record<DomainError["code"], number> = {
      UNAUTHORIZED: 401,
      FORBIDDEN: 403,
      NOT_FOUND: 404,
      CONFLICT: 409,
      STALE_VERSION: 409,
      EXPIRED: 410,
      VALIDATION_ERROR: 400,
      INVARIANT_VIOLATION: 422,
      INTEGRATION_ERROR: 502,
    };
    return Response.json(err.toStructured(), { status: statusMap[err.code] ?? 400 });
  }
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ ok: false, code: "INTERNAL_ERROR", message }, { status: 500 });
}

async function ensureSeededIfEmpty() {
  const { service, repo, clock } = await getCoordinatorService();
  const roles = await repo.listRoles();
  if (roles.length === 0) {
    await repo.resetWithSeed(buildSeedFixture(clock));
  }
  return { service, repo, clock };
}

export default defineChannel({
  routes: [
    GET("/eve/v1/ui/state", async (request) => {
      try {
        const callerId = resolveCallerId(request);
        const { service, repo, clock } = await ensureSeededIfEmpty();
        await repo.syncTimeDrivenTransitions({ actor: "ui:sync", clock });

        const caller = await repo.getPerson(callerId);
        if (!caller) {
          throw new DomainError("NOT_FOUND", `Persona ${callerId} not found.`);
        }

        const [roles, people, candidates, interviews, assignments, feedbacks, reminders, approvals, auditLogs] =
          await Promise.all([
            repo.listRoles(),
            repo.listPeople(),
            repo.listCandidates(),
            repo.listInterviews(),
            repo.listAssignments(),
            repo.listFeedbacks(),
            repo.listReminders(),
            repo.listApprovals(),
            repo.listAuditLogs(),
          ]);

        const roleMap = new Map(roles.map((r) => [r.id, r]));
        const asgByIv = new Map<string, typeof assignments>();
        for (const a of assignments) {
          const arr = asgByIv.get(a.interviewId) ?? [];
          arr.push(a);
          asgByIv.set(a.interviewId, arr);
        }

        const visibleInterviews = interviews.filter((iv) => {
          const role = roleMap.get(iv.roleId);
          if (!role) return false;
          return canAccessInterview(caller, iv, role, asgByIv.get(iv.id) ?? []);
        });
        const visibleIds = new Set(visibleInterviews.map((iv) => iv.id));

        const visibleFeedbacks = feedbacks.map((fb) => {
          const iv = interviews.find((i) => i.id === fb.interviewId);
          const role = iv ? roleMap.get(iv.roleId) : undefined;
          const ivAsgs = asgByIv.get(fb.interviewId) ?? [];
          const ivFbs = feedbacks.filter((f) => f.interviewId === fb.interviewId);
          const callerFeedbackComplete = ivFbs.some(
            (f) => f.panelistId === caller.id && f.status === "complete",
          );
          const allowed = Boolean(
            iv &&
              role &&
              canViewPanelistFeedback({
                caller,
                targetPanelistId: fb.panelistId,
                interview: iv,
                role,
                assignments: ivAsgs,
                callerFeedbackComplete,
              }),
          );
          if (allowed) {
            return { ...fb, redacted: false };
          }
          return {
            id: fb.id,
            interviewId: fb.interviewId,
            panelistId: fb.panelistId,
            rawText: "[Hidden until you confirm your own feedback]",
            ratings: [],
            strengths: [],
            concerns: [],
            recommendation: null,
            explanation: null,
            flags: [],
            status: fb.status,
            followUpRounds: fb.followUpRounds,
            confirmedAt: fb.confirmedAt ?? null,
            updatedAt: fb.updatedAt,
            redacted: true,
          };
        });

        const coordCaller = caller.kind === "coordinator" ? caller : await repo.getPerson("coord-1");
        const conflicts =
          caller.kind === "coordinator" && coordCaller
            ? await service.findConflicts(coordCaller)
            : { clockIso: clock.nowIso(), clockIst: formatIstDateTime(clock.nowIso()), count: 0, risks: [] };

        const callerOwnAssignments = assignments.filter(
          (a) => visibleIds.has(a.interviewId) && a.personId === caller.id,
        );
        const callerOwnFeedbacks = feedbacks.filter(
          (f) => visibleIds.has(f.interviewId) && f.panelistId === caller.id,
        );
        const weekSummary =
          caller.kind === "panelist"
            ? {
                weekBoundsIst: {
                  start: formatIstDateTime(getIstWeekBounds(clock).startUtc),
                  end: formatIstDateTime(getIstWeekBounds(clock).endUtc),
                },
                totalInterviews: visibleInterviews.length,
                byStatus: {},
                atRiskCount: 0,
                riskIds: [],
                feedbackMetrics: computeFeedbackMetrics(
                  visibleInterviews,
                  callerOwnAssignments,
                  callerOwnFeedbacks,
                  clock,
                ),
                pendingApprovals: 0,
              }
            : await service.getWeekSummary(caller);

        return Response.json({
          ok: true,
          clockIso: clock.nowIso(),
          clockIst: formatIstDateTime(clock.nowIso()),
          caller,
          roles,
          people,
          candidates,
          interviews: visibleInterviews.map((iv) => ({
            ...iv,
            startIst: formatIstDateTime(iv.start),
            endIst: formatIstDateTime(iv.end),
          })),
          assignments: assignments.filter((a) => visibleIds.has(a.interviewId)),
          feedbacks: visibleFeedbacks.filter((f) => visibleIds.has(f.interviewId)),
          reminders: caller.kind === "coordinator" ? reminders : reminders.filter((r) => visibleIds.has(r.interviewId)),
          approvals: caller.kind === "coordinator" ? approvals : [],
          auditLogs: caller.kind === "coordinator" ? auditLogs.slice().reverse().slice(0, 60) : [],
          risks: conflicts.risks,
          weekSummary,
          integrations: getUiIntegrationSummary(),
        });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    GET("/eve/v1/ui/interviews/:id/slots", async (request, { params }) => {
      try {
        const callerId = resolveCallerId(request);
        const interviewId = params.id ?? "";
        const { service, repo, clock } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const ivAsgs = await repo.listAssignments(interviewId);
        const panelistIds = ivAsgs.filter((a) => a.rsvp !== "declined").map((a) => a.personId);
        const bounds = getIstWeekBounds(clock);
        const url = new URL(request.url);
        const duration = Number(url.searchParams.get("durationMinutes") ?? "60") || 60;
        const slots = await service.findFreeSlots({
          caller,
          panelistIds,
          windowStartIso: clock.nowIso(),
          windowEndIso: bounds.endUtc,
          durationMinutes: duration,
        });
        return Response.json({
          ok: true,
          interviewId,
          slots: slots.map((s) => ({ ...s, panelistIds })),
        });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    GET("/eve/v1/ui/interviews/:id/backups", async (request, { params }) => {
      try {
        const callerId = resolveCallerId(request);
        const interviewId = params.id ?? "";
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const url = new URL(request.url);
        const ivAsgs = await repo.listAssignments(interviewId);
        const declined = ivAsgs.find((a) => a.rsvp === "declined") ?? ivAsgs[0];
        const replacingPersonId = url.searchParams.get("replacingPersonId")?.trim() || declined?.personId || "";
        const result = await service.findBackupPanelist({
          caller,
          interviewId,
          declinedPersonId: replacingPersonId,
        });
        const [allPeople, allAsgs, allInterviews] = await Promise.all([
          repo.listPeople(),
          repo.listAssignments(),
          repo.listInterviews(),
        ]);
        const activeIvIds = new Set(allInterviews.filter((i) => i.status !== "cancelled").map((i) => i.id));
        const backupSet = new Set(result.backups.map((b) => b.id));
        const candidates = allPeople
          .filter((p) => p.kind === "panelist" && p.id !== replacingPersonId && backupSet.has(p.id))
          .map((p) => ({
            person: p,
            free: true,
            overlapCount: 0,
            missingCompetencies: [],
            weeklyLoadCount: allAsgs.filter((a) => a.personId === p.id && activeIvIds.has(a.interviewId)).length,
          }));
        return Response.json({
          ok: true,
          interviewId,
          candidates,
          recommendedBackupId: result.backups[0]?.id ?? null,
        });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/rsvp", async (request) => {
      try {
        const callerId = resolveCallerId(request);
        const body = (await request.json()) as {
          interviewId: string;
          personId?: string;
          rsvp: "pending" | "accepted" | "declined";
        };
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const result = await service.respondToAssignment({
          caller,
          interviewId: body.interviewId,
          personId: body.personId ?? caller.id,
          rsvp: body.rsvp,
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/propose/panelist-change", async (request) => {
      try {
        const callerId = resolveCallerId(request);
        const body = (await request.json()) as {
          interviewId: string;
          fromPersonId: string;
          toPersonId: string;
          reason: string;
        };
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const result = await service.proposePanelistChange({
          caller,
          interviewId: body.interviewId,
          fromPersonId: body.fromPersonId,
          toPersonId: body.toPersonId,
          reason: body.reason,
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/propose/reschedule", async (request) => {
      try {
        const callerId = resolveCallerId(request);
        const body = (await request.json()) as {
          interviewId: string;
          newStart: string;
          newEnd: string;
          reason: string;
        };
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const result = await service.proposeReschedule({
          caller,
          interviewId: body.interviewId,
          newStart: body.newStart,
          newEnd: body.newEnd,
          reason: body.reason,
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/propose/cancel", async (request) => {
      try {
        const callerId = resolveCallerId(request);
        const body = (await request.json()) as { interviewId: string; reason: string };
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const result = await service.proposeCancelInterview({
          caller,
          interviewId: body.interviewId,
          reason: body.reason,
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/approvals/:id/decide", async (request, { params }) => {
      try {
        const callerId = resolveCallerId(request);
        const body = (await request.json()) as { decision: "approve" | "reject" };
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const result = await service.executeApprovalDecision({
          caller,
          approvalId: params.id ?? "",
          decision: body.decision,
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/approvals/retry", async (request) => {
      try {
        const callerId = resolveCallerId(request);
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const result = await service.retryPendingApprovals(caller);
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/feedback", async (request) => {
      try {
        const callerId = resolveCallerId(request);
        const body = (await request.json()) as {
          interviewId: string;
          panelistId?: string;
          rawText: string;
          ratings?: Array<{ competencyId: string; score: 1 | 2 | 3 | 4; evidence: string }>;
          strengths?: string[];
          concerns?: string[];
          recommendation?: Recommendation | null;
          explanation?: string | null;
          confirm?: boolean;
        };
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const result = await service.submitFeedback({
          caller,
          interviewId: body.interviewId,
          panelistId: body.panelistId ?? caller.id,
          rawText: body.rawText,
          ratings: body.ratings,
          strengths: body.strengths,
          concerns: body.concerns,
          recommendation: body.recommendation,
          explanation: body.explanation,
          confirm: body.confirm,
        });
        return Response.json({ ok: true, ...result });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    GET("/eve/v1/ui/interviews/:id/debrief", async (request, { params }) => {
      try {
        const callerId = resolveCallerId(request);
        const { service, repo } = await ensureSeededIfEmpty();
        const caller = await repo.getPerson(callerId);
        if (!caller) throw new DomainError("NOT_FOUND", `Caller ${callerId} not found.`);
        const report = await service.buildDebrief({
          caller,
          interviewId: params.id ?? "",
        });
        return Response.json({ ok: true, report });
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/schedules/:name/run", async (request, { params }) => {
      try {
        resolveCallerId(request);
        const { repo, clock } = await ensureSeededIfEmpty();
        const calendar = createCalendarAdapter();
        const slack = createSlackSender();
        const deps = { repo, clock, calendar, slack };
        if (params.name === "daily-digest") {
          return Response.json({ ok: true, schedule: params.name, result: await runDailyDigest(deps) });
        }
        if (params.name === "hourly-risks") {
          return Response.json({ ok: true, schedule: params.name, result: await runHourlyRiskScan(deps) });
        }
        if (params.name === "hourly-feedback") {
          return Response.json({ ok: true, schedule: params.name, result: await runHourlyFeedbackSweep(deps) });
        }
        if (params.name === "weekly-summary") {
          return Response.json({ ok: true, schedule: params.name, result: await runWeeklySummary(deps) });
        }
        throw new DomainError("NOT_FOUND", `Unknown schedule: ${params.name}`);
      } catch (err) {
        return errorResponse(err);
      }
    }),

    POST("/eve/v1/ui/demo/reset", async (request) => {
      try {
        resolveCallerId(request);
        const { repo, clock } = await ensureSeededIfEmpty();
        await repo.resetWithSeed(buildSeedFixture(clock));
        return Response.json({ ok: true, resetAtIst: formatIstDateTime(clock.nowIso()) });
      } catch (err) {
        return errorResponse(err);
      }
    }),
  ],
});
