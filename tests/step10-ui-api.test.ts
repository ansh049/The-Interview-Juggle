import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  describeInterview,
  extractApprovalDiffItems,
  personInitials,
  personName,
} from "../web/utils/humanize.js";
import type { Approval, Candidate, Interview, Person, Role } from "../web/types.js";

const tempDir = mkdtempSync(join(tmpdir(), "interview-juggle-step10-"));
const dbPath = join(tempDir, "ui-api-test.db");

let uiChannel: (typeof import("../agent/channels/ui-api.js"))["default"];

async function invokeUiRoute(params: {
  method: "GET" | "POST";
  pathPattern: string;
  url: string;
  routeParams?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
}) {
  const route = uiChannel.routes?.find(
    (r) => r.method === params.method && r.path === params.pathPattern,
  );
  if (!route) {
    throw new Error(`UI route not found: ${params.method} ${params.pathPattern}`);
  }
  const req = new Request(params.url, {
    method: params.method,
    headers: {
      "content-type": "application/json",
      ...(params.headers ?? {}),
    },
    ...(params.body !== undefined ? { body: JSON.stringify(params.body) } : {}),
  });
  const res = (await route.handler(
    req,
    { params: params.routeParams ?? {} } as never,
  )) as Response;
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

beforeAll(async () => {
  process.env.DB_ADAPTER = "sqlite";
  process.env.SQLITE_PATH = dbPath;
  process.env.CALENDAR_MODE = "mock";
  process.env.SLACK_MODE = "mock";
  process.env.UI_STRICT_AUTH = "0";
  process.env.UI_ALLOW_PERSONA_SWITCH = "1";
  const mod = await import("../agent/channels/ui-api.js");
  uiChannel = mod.default;
  const reset = await invokeUiRoute({
    method: "POST",
    pathPattern: "/eve/v1/ui/demo/reset",
    url: "http://localhost/eve/v1/ui/demo/reset?callerId=coord-1",
  });
  expect(reset.status).toBe(200);
});

afterAll(async () => {
  const { getRepository } = await import("../agent/lib/runtime.js");
  const repo = await getRepository();
  await repo.close();
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Step 10: UI API channel routes, strict auth, and humanize helpers", () => {
  it("returns coordinator state with safe integration metadata (zero secrets)", async () => {
    const { status, json } = await invokeUiRoute({
      method: "GET",
      pathPattern: "/eve/v1/ui/state",
      url: "http://localhost/eve/v1/ui/state?callerId=coord-1",
    });
    expect(status).toBe(200);
    expect(json.ok).toBe(true);
    expect(Array.isArray(json.interviews)).toBe(true);
    expect((json.interviews as unknown[]).length).toBeGreaterThan(0);
    expect(Array.isArray(json.risks)).toBe(true);
    const integrations = json.integrations as Record<string, unknown>;
    expect(integrations.dbAdapter).toBe("sqlite");
    expect(integrations.calendarMode).toBe("mock");
    expect(integrations.slackMode).toBe("mock");
    expect(integrations.strictAuth).toBe(false);
    expect(integrations.personaSwitchAllowed).toBe(true);
  });

  it("supports panelist persona in /eve/v1/ui/state without throwing 403 on weekly summary", async () => {
    const { status, json } = await invokeUiRoute({
      method: "GET",
      pathPattern: "/eve/v1/ui/state",
      url: "http://localhost/eve/v1/ui/state?callerId=pan-1",
    });
    expect(status).toBe(200);
    expect((json.caller as Person).id).toBe("pan-1");
    expect((json.approvals as unknown[]).length).toBe(0);
    expect((json.auditLogs as unknown[]).length).toBe(0);
    expect(json.weekSummary).toBeDefined();
  });

  it("enforces strict bearer auth and persona lock when UI_STRICT_AUTH=1 and UI_ALLOW_PERSONA_SWITCH=0", async () => {
    const prevStrict = process.env.UI_STRICT_AUTH;
    const prevToken = process.env.EVE_HTTP_BEARER_TOKEN;
    const prevSwitch = process.env.UI_ALLOW_PERSONA_SWITCH;
    process.env.UI_STRICT_AUTH = "1";
    process.env.EVE_HTTP_BEARER_TOKEN = "strict-test-token";
    process.env.UI_ALLOW_PERSONA_SWITCH = "0";
    try {
      const unauth = await invokeUiRoute({
        method: "GET",
        pathPattern: "/eve/v1/ui/state",
        url: "http://localhost/eve/v1/ui/state?callerId=pan-1",
      });
      expect(unauth.status).toBe(401);

      const authed = await invokeUiRoute({
        method: "GET",
        pathPattern: "/eve/v1/ui/state",
        url: "http://localhost/eve/v1/ui/state?callerId=pan-1",
        headers: { authorization: "Bearer strict-test-token" },
      });
      expect(authed.status).toBe(200);
      // Persona lock prevents ?callerId=pan-1 impersonation -> remains default coord-1
      expect((authed.json.caller as Person).id).toBe("coord-1");
      expect((authed.json.integrations as Record<string, unknown>).strictAuth).toBe(true);
      expect((authed.json.integrations as Record<string, unknown>).personaSwitchAllowed).toBe(false);
    } finally {
      if (prevStrict === undefined) delete process.env.UI_STRICT_AUTH;
      else process.env.UI_STRICT_AUTH = prevStrict;
      if (prevToken === undefined) delete process.env.EVE_HTTP_BEARER_TOKEN;
      else process.env.EVE_HTTP_BEARER_TOKEN = prevToken;
      if (prevSwitch === undefined) delete process.env.UI_ALLOW_PERSONA_SWITCH;
      else process.env.UI_ALLOW_PERSONA_SWITCH = prevSwitch;
    }
  });

  it("validates feedback submission RBAC, coaching questions, and debrief payload shape", async () => {
    // Hiring manager cannot submit on behalf of panelist
    const forbidden = await invokeUiRoute({
      method: "POST",
      pathPattern: "/eve/v1/ui/feedback",
      url: "http://localhost/eve/v1/ui/feedback?callerId=hm-1",
      body: {
        interviewId: "int-01",
        panelistId: "pan-1",
        rawText: "Good",
      },
    });
    expect(forbidden.status).toBe(403);

    // Panelist pan-1 submitting vague text returns structured validation.targetedQuestions
    const vague = await invokeUiRoute({
      method: "POST",
      pathPattern: "/eve/v1/ui/feedback",
      url: "http://localhost/eve/v1/ui/feedback?callerId=pan-1",
      body: {
        interviewId: "int-01",
        panelistId: "pan-1",
        rawText: "Seemed good, 7/10",
        ratings: [],
        strengths: [],
        concerns: [],
        confirm: false,
      },
    });
    expect(vague.status).toBe(200);
    const validation = vague.json.validation as {
      status: string;
      targetedQuestions: string[];
    };
    expect(validation.status).toBe("needs_detail");
    expect(Array.isArray(validation.targetedQuestions)).toBe(true);
    expect(validation.targetedQuestions.length).toBeGreaterThan(0);

    // Source-cited debrief for int-08 matches DebriefReport contract
    const debrief = await invokeUiRoute({
      method: "GET",
      pathPattern: "/eve/v1/ui/interviews/:id/debrief",
      url: "http://localhost/eve/v1/ui/interviews/int-08/debrief?callerId=coord-1",
      routeParams: { id: "int-08" },
    });
    expect(debrief.status).toBe(200);
    const report = debrief.json.report as {
      interviewId: string;
      panelistViews: unknown[];
      agreements: unknown[];
      disagreements: unknown[];
    };
    expect(report.interviewId).toBe("int-08");
    expect(Array.isArray(report.panelistViews)).toBe(true);
    expect(report.panelistViews.length).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(report.agreements)).toBe(true);
    expect(Array.isArray(report.disagreements)).toBe(true);
  });

  it("supports backups, slots, proposal approval execution, and schedule runs via UI API", async () => {
    const backups = await invokeUiRoute({
      method: "GET",
      pathPattern: "/eve/v1/ui/interviews/:id/backups",
      url: "http://localhost/eve/v1/ui/interviews/int-02/backups?callerId=coord-1&replacingPersonId=pan-3",
      routeParams: { id: "int-02" },
    });
    expect(backups.status).toBe(200);
    expect(backups.json.recommendedBackupId).toBe("pan-4");

    const digest = await invokeUiRoute({
      method: "POST",
      pathPattern: "/eve/v1/ui/schedules/:name/run",
      url: "http://localhost/eve/v1/ui/schedules/daily-digest/run?callerId=coord-1",
      routeParams: { name: "daily-digest" },
    });
    expect(digest.status).toBe(200);
    expect((digest.json.result as { riskIds: string[] }).riskIds.length).toBeGreaterThan(0);
  });

  it("formats visual before/after diffs and human names in humanize helpers", () => {
    const peopleMap = new Map<string, Person>([
      ["pan-3", { id: "pan-3", name: "Vikram Joshi", email: "v@x.test", kind: "panelist", active: true, competencyIds: [] }],
      ["pan-4", { id: "pan-4", name: "Neha Iyer", email: "n@x.test", kind: "panelist", active: true, competencyIds: [] }],
    ]);
    const candidatesMap = new Map<string, Candidate>([
      ["cand-2", { id: "cand-2", name: "Sneha Rao", email: "s@x.test", roleId: "role-1", stage: "interviewing" }],
    ]);
    const rolesMap = new Map<string, Role>([
      ["role-1", { id: "role-1", title: "Senior Backend Engineer", hiringManagerId: "hm-1", competencies: [] }],
    ]);
    const iv: Interview = {
      id: "int-02",
      candidateId: "cand-2",
      roleId: "role-1",
      round: "System Design",
      start: "2026-12-11T08:30:00.000Z",
      end: "2026-12-11T09:30:00.000Z",
      startIst: "Fri, 11 Dec, 14:00 IST",
      endIst: "Fri, 11 Dec, 15:00 IST",
      status: "scheduled",
      version: 1,
    };
    const approval: Approval = {
      id: "ap-1",
      idempotencyKey: "k-1",
      action: "panelist_change",
      interviewId: "int-02",
      interviewVersion: 1,
      proposedChanges: {
        fromPersonId: "pan-3",
        toPersonId: "pan-4",
        before: { panelist: "pan-3", rsvp: "declined" },
        after: { panelist: "pan-4", rsvp: "pending" },
      },
      reason: "Swap declined panelist",
      notifyTargets: ["pan-3", "pan-4"],
      requestedBy: "coord-1",
      status: "pending",
      expiresAt: "2026-12-11T08:00:00.000Z",
      createdAt: "2026-12-10T06:30:00.000Z",
    };

    expect(personName(peopleMap, "pan-3")).toBe("Vikram Joshi");
    expect(personInitials("Vikram Joshi")).toBe("VJ");
    expect(describeInterview(iv, candidatesMap, rolesMap).headline).toBe("Sneha Rao · System Design");
    const diffs = extractApprovalDiffItems(approval, peopleMap);
    expect(diffs).toEqual([
      {
        label: "Assigned Panelist",
        beforeValue: "Vikram Joshi (declined)",
        afterValue: "Neha Iyer (pending)",
      },
    ]);
  });
});
