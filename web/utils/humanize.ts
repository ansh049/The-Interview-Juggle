import type {
  Approval,
  ApprovalAction,
  ApprovalStatus,
  Candidate,
  Interview,
  Person,
  Role,
} from "../types";

export function personName(peopleMap: Map<string, Person>, id?: string | null): string {
  if (!id) return "Unassigned";
  return peopleMap.get(id)?.name ?? id;
}

export function personInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #4f46e5, #7c3aed)",
  "linear-gradient(135deg, #0d9488, #0284c7)",
  "linear-gradient(135deg, #d97706, #ea580c)",
  "linear-gradient(135deg, #e11d48, #db2777)",
  "linear-gradient(135deg, #2563eb, #06b6d4)",
  "linear-gradient(135deg, #059669, #10b981)",
];

export function avatarGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length]!;
}

export function humanizeIdsInText(
  text: string,
  peopleMap: Map<string, Person>,
  interviewsMap?: Map<string, Interview>,
  candidatesMap?: Map<string, Candidate>,
): string {
  let out = text.replace(/\b(coord-\d+|hm-\d+|pan-\d+)\b/g, (id) => {
    return peopleMap.get(id)?.name ?? id;
  });
  if (interviewsMap && candidatesMap) {
    out = out.replace(/\b(int-[a-z0-9-]+)\b/gi, (ivId) => {
      const iv = interviewsMap.get(ivId);
      if (!iv) return ivId;
      const cand = candidatesMap.get(iv.candidateId)?.name;
      return cand ? `${cand}'s ${iv.round} (${ivId})` : ivId;
    });
  }
  return out;
}

export const ACTION_META: Record<
  ApprovalAction,
  { title: string; subtitle: string; badgeClass: string }
> = {
  panelist_change: {
    title: "Panelist Swap",
    subtitle: "Reassigns an interviewer and notifies both panelists + updates calendar invites.",
    badgeClass: "badge-indigo",
  },
  reschedule: {
    title: "Reschedule Slot",
    subtitle: "Moves the interview to a conflict-free IST window for all active panelists.",
    badgeClass: "badge-info",
  },
  cancel_interview: {
    title: "Cancel Interview",
    subtitle: "Cancels the interview, removes calendar invites, and halts queued feedback reminders.",
    badgeClass: "badge-high",
  },
  calendar_write: {
    title: "Calendar Update",
    subtitle: "Writes verified link or event updates to Google Calendar.",
    badgeClass: "badge-ok",
  },
  candidate_message: {
    title: "Candidate Message",
    subtitle: "Sends an approved scheduling update directly to the candidate.",
    badgeClass: "badge-medium",
  },
};

export const APPROVAL_STATUS_META: Record<
  ApprovalStatus,
  { label: string; badgeClass: string; explanation: string }
> = {
  pending: {
    label: "Awaiting Your Decision",
    badgeClass: "badge-medium",
    explanation: "No changes have been applied yet. Approve to atomically update the database, calendar, and Slack.",
  },
  approved: {
    label: "Approved",
    badgeClass: "badge-info",
    explanation: "Decision recorded and queued for execution.",
  },
  executing: {
    label: "Executing...",
    badgeClass: "badge-info",
    explanation: "Applying version-checked updates across integrations.",
  },
  completed: {
    label: "Executed & Synced",
    badgeClass: "badge-ok",
    explanation: "Changes succeeded atomically, interview version incremented, and notifications dispatched.",
  },
  rejected: {
    label: "Rejected by Coordinator",
    badgeClass: "badge-muted",
    explanation: "Proposal was declined; the interview remains completely unchanged.",
  },
  stale: {
    label: "Stale (Safely Blocked)",
    badgeClass: "badge-high",
    explanation: "The interview changed to a newer version after this proposal was created, preventing an accidental overwrite.",
  },
  expired: {
    label: "Expired",
    badgeClass: "badge-high",
    explanation: "Approval TTL elapsed before a decision was made. Create a new proposal if still needed.",
  },
  failed_pending_retry: {
    label: "Integration Retry Needed",
    badgeClass: "badge-high",
    explanation: "A downstream calendar/Slack call failed transiently. Use Retry Failed to complete safely.",
  },
};

export function describeInterview(
  interview: Interview | undefined,
  candidatesMap: Map<string, Candidate>,
  rolesMap: Map<string, Role>,
): { headline: string; subline: string } {
  if (!interview) {
    return { headline: "Interview Record", subline: "" };
  }
  const cand = candidatesMap.get(interview.candidateId)?.name ?? interview.candidateId;
  const role = rolesMap.get(interview.roleId)?.title ?? interview.roleId;
  return {
    headline: `${cand} · ${interview.round}`,
    subline: `${role} · ${interview.startIst}`,
  };
}

export interface VisualDiffItem {
  label: string;
  beforeValue: string;
  afterValue: string;
}

export function extractApprovalDiffItems(
  approval: Approval,
  peopleMap: Map<string, Person>,
): VisualDiffItem[] {
  const changes = approval.proposedChanges ?? {};
  const before = (changes.before && typeof changes.before === "object"
    ? (changes.before as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const after = (changes.after && typeof changes.after === "object"
    ? (changes.after as Record<string, unknown>)
    : {}) as Record<string, unknown>;

  if (approval.action === "panelist_change") {
    const fromId = String(changes.fromPersonId ?? before.panelist ?? "");
    const toId = String(changes.toPersonId ?? after.panelist ?? "");
    const fromName = personName(peopleMap, fromId);
    const toName = personName(peopleMap, toId);
    return [
      {
        label: "Assigned Panelist",
        beforeValue: `${fromName} (${String(before.rsvp ?? "declined")})`,
        afterValue: `${toName} (${String(after.rsvp ?? "pending RSVP")})`,
      },
    ];
  }

  if (approval.action === "reschedule") {
    const prevWindow = before.startIst
      ? `${String(before.startIst)}${before.endIst ? ` → ${String(before.endIst)}` : ""}`
      : String(before.start ?? "Previous slot");
    const nextWindow = after.startIst
      ? `${String(after.startIst)}${after.endIst ? ` → ${String(after.endIst)}` : ""}`
      : String(changes.newStart ?? "New IST slot");
    return [
      {
        label: "Interview Time Window",
        beforeValue: prevWindow,
        afterValue: nextWindow,
      },
      {
        label: "Panelist RSVPs",
        beforeValue: String(before.status ?? "Current RSVPs"),
        afterValue: "Reset to pending (re-confirmation sent)",
      },
    ];
  }

  if (approval.action === "cancel_interview") {
    return [
      {
        label: "Interview Lifecycle",
        beforeValue: String(before.status ?? "active"),
        afterValue: "cancelled (calendar & reminders halted)",
      },
    ];
  }

  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
  if (keys.length > 0) {
    return keys.map((k) => ({
      label: k,
      beforeValue: before[k] !== undefined ? String(before[k]) : "—",
      afterValue: after[k] !== undefined ? String(after[k]) : "—",
    }));
  }

  return Object.entries(changes).map(([k, v]) => ({
    label: k,
    beforeValue: "Current state",
    afterValue: typeof v === "string" ? v : JSON.stringify(v),
  }));
}

export function formatShortDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms)) + " IST";
}
