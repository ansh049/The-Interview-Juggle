import { createHash, randomUUID } from "node:crypto";
import { formatIstDateTime, getIstDateKey, getIstWeekBounds, type Clock } from "../clock.js";
import type { Repository } from "../db/repository.js";
import { computeAtRiskThisWeek } from "../domain/conflicts.js";
import { computeFeedbackMetrics } from "../domain/feedback-rules.js";
import type { Person, RiskItem } from "../domain/schemas.js";
import type { CalendarAdapter } from "../integrations/calendar.js";
import type { SlackSender } from "../integrations/slack-notify.js";
import { CoordinatorService, formatApprovalCardText } from "./coordinator-service.js";

export interface ScheduleDeps {
  readonly repo: Repository;
  readonly clock: Clock;
  readonly calendar: CalendarAdapter;
  readonly slack: SlackSender;
}

export interface DailyDigestResult {
  readonly sent: boolean;
  readonly deduplicated: boolean;
  readonly riskIds: string[];
  readonly risks: RiskItem[];
  readonly approvalCardText: string | null;
  readonly digestText: string;
}

async function cancelRemindersForCancelledInterviews(
  repo: Repository,
  clock: Clock,
): Promise<number> {
  const interviews = await repo.listInterviews();
  let totalCancelled = 0;
  for (const iv of interviews) {
    if (iv.status === "cancelled") {
      totalCancelled += await repo.cancelQueuedRemindersForInterview({
        interviewId: iv.id,
        actor: "schedule:system",
        clock,
      });
    }
  }
  return totalCancelled;
}

export async function runDailyDigest(deps: ScheduleDeps): Promise<DailyDigestResult> {
  const { repo, clock, calendar, slack } = deps;
  const service = new CoordinatorService({ repo, clock, calendar, slack });
  const coord = await repo.getPerson("coord-1");
  if (!coord) {
    throw new Error("Coordinator coord-1 not found. Run reset/seed first.");
  }

  await repo.syncTimeDrivenTransitions({ actor: "schedule:daily-digest", clock });
  await cancelRemindersForCancelledInterviews(repo, clock);

  const conflictReport = await service.findConflicts(coord);
  const risks = conflictReport.risks;
  const riskIds = risks.map((r) => r.id).sort();

  // Create/fetch approval proposal card for first declined assignment with a valid backup
  let approvalCardText: string | null = null;
  const declinedWithBackup = risks.find(
    (r) => r.category === "declined_with_backup" && (r.suggestedBackupIds?.length ?? 0) > 0,
  );
  if (declinedWithBackup && declinedWithBackup.personId && declinedWithBackup.suggestedBackupIds?.[0]) {
    const ivId = declinedWithBackup.interviewIds[0]!;
    const fromPerson = declinedWithBackup.personId;
    const toPerson = declinedWithBackup.suggestedBackupIds[0];
    const proposal = await service.proposePanelistChange({
      caller: coord,
      interviewId: ivId,
      fromPersonId: fromPerson,
      toPersonId: toPerson,
      reason: `${fromPerson} declined ${ivId}; ${toPerson} is active, free, and covers required competencies.`,
      idempotencyKey: `digest-swap:${getIstDateKey(clock.nowIso())}:${ivId}:${fromPerson}:${toPerson}`,
    });
    approvalCardText = formatApprovalCardText(proposal.card);
  }

  const lines = [
    `*The Interview Juggle — Daily 09:00 IST Risk Digest* (${formatIstDateTime(clock.nowIso())})`,
    `At risk this week: *${riskIds.length}*`,
    "",
    ...risks.map(
      (r, idx) => `${idx + 1}. \`${r.id}\` — ${r.summary}\n   _Next:_ ${r.nextAction}`,
    ),
  ];
  if (approvalCardText) {
    lines.push("", "---", approvalCardText, "_Next:_ Reply *approve* or *reject* on the card.");
  }
  const digestText = lines.join("\n");

  const istDate = getIstDateKey(clock.nowIso());
  const dedupKey = `daily-digest:${istDate}`;
  const payloadHash = createHash("sha256")
    .update(JSON.stringify({ riskIds, approvalCardText }))
    .digest("hex");

  const existing = await repo.getAlertState(dedupKey);
  if (existing && existing.payloadHash === payloadHash) {
    return {
      sent: false,
      deduplicated: true,
      riskIds,
      risks,
      approvalCardText,
      digestText,
    };
  }

  const channel = process.env.SLACK_COORDINATOR_CHANNEL_ID?.trim() || "C_COORD";
  await slack.postMessage({
    channel,
    text: digestText,
    idempotencyKey: `${dedupKey}:${payloadHash.slice(0, 12)}`,
  });
  await repo.upsertAlertState({
    dedupKey,
    payloadHash,
    lastSentAt: clock.nowIso(),
  });

  return {
    sent: true,
    deduplicated: false,
    riskIds,
    risks,
    approvalCardText,
    digestText,
  };
}

export async function runHourlyRiskScan(deps: ScheduleDeps): Promise<{
  sent: boolean;
  deduplicated: boolean;
  alertedRiskIds: string[];
}> {
  const { repo, clock, slack } = deps;
  await repo.syncTimeDrivenTransitions({ actor: "schedule:hourly-risks", clock });
  await cancelRemindersForCancelledInterviews(repo, clock);

  const [interviews, assignments, people, feedbacks] = await Promise.all([
    repo.listInterviews(),
    repo.listAssignments(),
    repo.listPeople(),
    repo.listFeedbacks(),
  ]);

  const urgent = computeAtRiskThisWeek({
    interviews,
    assignments,
    people,
    feedbacks,
    clock,
  }).filter((r) =>
    ["pending_rsvp_24h", "declined_with_backup", "declined_no_backup", "panelist_overlap", "missing_meeting_link"].includes(
      r.category,
    ),
  );

  const alertedRiskIds = urgent.map((r) => r.id).sort();
  if (alertedRiskIds.length === 0) {
    return { sent: false, deduplicated: false, alertedRiskIds: [] };
  }

  const dedupKey = "hourly-risks:active";
  const payloadHash = createHash("sha256").update(JSON.stringify(alertedRiskIds)).digest("hex");
  const existing = await repo.getAlertState(dedupKey);
  if (existing && existing.payloadHash === payloadHash) {
    return { sent: false, deduplicated: true, alertedRiskIds };
  }

  const channel = process.env.SLACK_COORDINATOR_CHANNEL_ID?.trim() || "C_COORD";
  const text = [
    `*Hourly Interview Risk Alert* (${formatIstDateTime(clock.nowIso())})`,
    ...urgent.map((r) => `• \`${r.id}\`: ${r.summary} _Next:_ ${r.nextAction}`),
  ].join("\n");

  await slack.postMessage({
    channel,
    text,
    idempotencyKey: `hourly-risks:${payloadHash.slice(0, 12)}`,
  });
  await repo.upsertAlertState({ dedupKey, payloadHash, lastSentAt: clock.nowIso() });

  return { sent: true, deduplicated: false, alertedRiskIds };
}

export async function runHourlyFeedbackSweep(deps: ScheduleDeps): Promise<{
  sentCount: number;
  escalatedCount: number;
  cancelledSkippedCount: number;
}> {
  const { repo, clock, slack } = deps;
  await repo.syncTimeDrivenTransitions({ actor: "schedule:hourly-feedback", clock });
  const cancelledSkippedCount = await cancelRemindersForCancelledInterviews(repo, clock);

  const [interviews, assignments, people, feedbacks, reminders] = await Promise.all([
    repo.listInterviews(),
    repo.listAssignments(),
    repo.listPeople(),
    repo.listFeedbacks(),
    repo.listReminders(),
  ]);
  const peopleMap = new Map<string, Person>(people.map((p) => [p.id, p]));
  const fbMap = new Map(feedbacks.map((f) => [`${f.interviewId}:${f.panelistId}`, f]));
  const sentKeys = new Set(
    reminders.filter((r) => r.status === "sent" || r.status === "escalated").map((r) => r.uniqueKey),
  );
  const nowMs = clock.nowMs();
  const coordChannel = process.env.SLACK_COORDINATOR_CHANNEL_ID?.trim() || "C_COORD";

  let sentCount = 0;
  let escalatedCount = 0;

  for (const iv of interviews) {
    if (iv.status === "cancelled") continue;
    const endMs = Date.parse(iv.end);
    if (nowMs < endMs) continue;

    const hoursSinceEnd = (nowMs - endMs) / (60 * 60 * 1000);
    const ivAsgs = assignments.filter((a) => a.interviewId === iv.id && a.rsvp !== "declined");

    for (const asg of ivAsgs) {
      const fb = fbMap.get(`${iv.id}:${asg.personId}`);
      if (fb?.status === "complete") continue;

      let stage: "request_0h" | "remind_4h" | "remind_24h" | "escalate_48h" = "request_0h";
      if (hoursSinceEnd >= 48) stage = "escalate_48h";
      else if (hoursSinceEnd >= 24) stage = "remind_24h";
      else if (hoursSinceEnd >= 4) stage = "remind_4h";

      const uniqueKey = `feedback:${stage}:${iv.id}:${asg.personId}`;
      if (sentKeys.has(uniqueKey)) continue;

      const panelist = peopleMap.get(asg.personId);
      const targetChannel =
        stage === "escalate_48h"
          ? coordChannel
          : panelist?.slackId || coordChannel;

      const msg =
        stage === "escalate_48h"
          ? `Escalation (+48h): ${panelist?.name ?? asg.personId} still has incomplete feedback for \`${iv.id}\`. _Next:_ Follow up directly.`
          : `Reminder (${stage}): Please submit your structured feedback for \`${iv.id}\` (ended ${formatIstDateTime(iv.end)}).`;

      await slack.postMessage({
        channel: targetChannel,
        text: msg,
        idempotencyKey: uniqueKey,
      });

      await repo.upsertReminder({
        reminder: {
          id: `rem-${randomUUID().slice(0, 8)}`,
          uniqueKey,
          interviewId: iv.id,
          personId: asg.personId,
          type: stage,
          status: stage === "escalate_48h" ? "escalated" : "sent",
          attempts: 1,
          nextRetryAt: null,
          lastError: null,
          updatedAt: clock.nowIso(),
        },
        actor: "schedule:hourly-feedback",
        clock,
      });

      sentKeys.add(uniqueKey);
      if (stage === "escalate_48h") escalatedCount += 1;
      else sentCount += 1;
    }
  }

  return { sentCount, escalatedCount, cancelledSkippedCount };
}

export async function runWeeklySummary(deps: ScheduleDeps): Promise<{
  sent: boolean;
  summaryText: string;
}> {
  const { repo, clock, slack } = deps;
  await repo.syncTimeDrivenTransitions({ actor: "schedule:weekly-summary", clock });
  const bounds = getIstWeekBounds(clock);
  const [interviews, assignments, feedbacks] = await Promise.all([
    repo.listInterviews(),
    repo.listAssignments(),
    repo.listFeedbacks(),
  ]);

  const weekIvs = interviews.filter(
    (iv) => iv.start >= bounds.startUtc && iv.start <= bounds.endUtc,
  );
  const weekIds = new Set(weekIvs.map((i) => i.id));
  const weekAsgs = assignments.filter((a) => weekIds.has(a.interviewId));
  const weekFbs = feedbacks.filter((f) => weekIds.has(f.interviewId));
  const metrics = computeFeedbackMetrics(weekIvs, weekAsgs, weekFbs, clock);

  const summaryText = [
    `*Weekly Hiring Ops Summary* (${formatIstDateTime(bounds.startUtc)} -> ${formatIstDateTime(bounds.endUtc)})`,
    `• Total interviews: ${weekIvs.length} (completed: ${weekIvs.filter((i) => i.status === "completed").length}, cancelled: ${weekIvs.filter((i) => i.status === "cancelled").length})`,
    `• Feedback on-time (<24h): ${metrics.onTimeCount}/${metrics.denominator} (${metrics.onTimeRate === null ? "N/A" : `${Math.round(metrics.onTimeRate * 100)}%`}), overdue: ${metrics.overdueCount}`,
  ].join("\n");

  const dedupKey = `weekly-summary:${getIstDateKey(bounds.startUtc)}`;
  const payloadHash = createHash("sha256").update(summaryText).digest("hex");
  const existing = await repo.getAlertState(dedupKey);
  if (existing && existing.payloadHash === payloadHash) {
    return { sent: false, summaryText };
  }

  const channel = process.env.SLACK_COORDINATOR_CHANNEL_ID?.trim() || "C_COORD";
  await slack.postMessage({
    channel,
    text: summaryText,
    idempotencyKey: `${dedupKey}:${payloadHash.slice(0, 12)}`,
  });
  await repo.upsertAlertState({ dedupKey, payloadHash, lastSentAt: clock.nowIso() });

  return { sent: true, summaryText };
}
