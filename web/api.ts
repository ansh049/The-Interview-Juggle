import type {
  BackupCandidate,
  DebriefReport,
  FreeSlot,
  Recommendation,
  RsvpStatus,
  StudioState,
} from "./types";

const TOKEN_STORAGE_KEY = "interview_juggle_bearer_token";

export function getStoredBearerToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setStoredBearerToken(token: string): void {
  try {
    if (token.trim()) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

async function requestJson<T>(url: string, callerId: string, init?: RequestInit): Promise<T> {
  const sep = url.includes("?") ? "&" : "?";
  const token = getStoredBearerToken();
  const res = await fetch(`${url}${sep}callerId=${encodeURIComponent(callerId)}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-caller-id": callerId,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as T & { ok?: boolean; message?: string; code?: string };
  if (!res.ok || data.ok === false) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}

export const uiApi = {
  fetchState: (callerId: string) => requestJson<StudioState>("/eve/v1/ui/state", callerId),

  findSlots: (callerId: string, interviewId: string, durationMinutes = 60) =>
    requestJson<{ ok: true; interviewId: string; slots: FreeSlot[] }>(
      `/eve/v1/ui/interviews/${encodeURIComponent(interviewId)}/slots?durationMinutes=${durationMinutes}`,
      callerId,
    ),

  findBackups: (callerId: string, interviewId: string, replacingPersonId?: string) => {
    const q = replacingPersonId ? `?replacingPersonId=${encodeURIComponent(replacingPersonId)}` : "";
    return requestJson<{
      ok: true;
      interviewId: string;
      candidates: BackupCandidate[];
      recommendedBackupId: string | null;
    }>(`/eve/v1/ui/interviews/${encodeURIComponent(interviewId)}/backups${q}`, callerId);
  },

  respondRsvp: (callerId: string, body: { interviewId: string; personId?: string; rsvp: RsvpStatus }) =>
    requestJson<{ ok: true }>("/eve/v1/ui/rsvp", callerId, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  proposePanelistChange: (
    callerId: string,
    body: { interviewId: string; fromPersonId: string; toPersonId: string; reason: string },
  ) =>
    requestJson<{ ok: true; approval: { id: string } }>("/eve/v1/ui/propose/panelist-change", callerId, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  proposeReschedule: (
    callerId: string,
    body: { interviewId: string; newStart: string; newEnd: string; reason: string },
  ) =>
    requestJson<{ ok: true; approval: { id: string } }>("/eve/v1/ui/propose/reschedule", callerId, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  proposeCancel: (callerId: string, body: { interviewId: string; reason: string }) =>
    requestJson<{ ok: true; approval: { id: string } }>("/eve/v1/ui/propose/cancel", callerId, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  decideApproval: (callerId: string, approvalId: string, decision: "approve" | "reject") =>
    requestJson<{ ok: true }>(`/eve/v1/ui/approvals/${encodeURIComponent(approvalId)}/decide`, callerId, {
      method: "POST",
      body: JSON.stringify({ decision }),
    }),

  retryApprovals: (callerId: string) =>
    requestJson<{ ok: true; retried: string[] }>("/eve/v1/ui/approvals/retry", callerId, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  submitFeedback: (
    callerId: string,
    body: {
      interviewId: string;
      panelistId?: string;
      rawText: string;
      ratings?: Array<{ competencyId: string; score: 1 | 2 | 3 | 4; evidence: string }>;
      strengths?: string[];
      concerns?: string[];
      recommendation?: Recommendation | null;
      explanation?: string | null;
      confirm?: boolean;
    },
  ) =>
    requestJson<{
      ok: true;
      feedback: { status: string; id: string };
      validation: {
        status: "missing" | "needs_detail" | "complete";
        missingFocusCompetencyIds: string[];
        vagueEvidenceCompetencyIds: string[];
        missingStrength: boolean;
        missingConcern: boolean;
        missingRecommendation: boolean;
        missingExplanation: boolean;
        needsConfirmation: boolean;
        flags: string[];
        targetedQuestions: string[];
        escalateToCoordinator: boolean;
      };
      flaggedProtectedContent: boolean;
    }>("/eve/v1/ui/feedback", callerId, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  buildDebrief: (callerId: string, interviewId: string) =>
    requestJson<{ ok: true; report: DebriefReport }>(
      `/eve/v1/ui/interviews/${encodeURIComponent(interviewId)}/debrief`,
      callerId,
    ),

  runSchedule: (
    callerId: string,
    name: "daily-digest" | "hourly-risks" | "hourly-feedback" | "weekly-summary",
  ) =>
    requestJson<{ ok: true; schedule: string; result: unknown }>(
      `/eve/v1/ui/schedules/${name}/run`,
      callerId,
      { method: "POST", body: JSON.stringify({}) },
    ),

  resetDemo: (callerId: string) =>
    requestJson<{ ok: true; resetAtIst: string }>("/eve/v1/ui/demo/reset", callerId, {
      method: "POST",
      body: JSON.stringify({}),
    }),
};
