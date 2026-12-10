import { AnimatePresence, motion } from "framer-motion";
import { Activity, Bell, CheckCircle2, Code2, Play, Sparkles } from "lucide-react";
import { useState } from "react";
import { uiApi } from "../api";
import type { AuditLog, Person, Reminder, RiskItem } from "../types";
import { formatShortDateTime, personName } from "../utils/humanize";

interface AuditAndSchedulesProps {
  callerId: string;
  isCoordinator: boolean;
  auditLogs: AuditLog[];
  reminders: Reminder[];
  peopleMap: Map<string, Person>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: "ok" | "error" | "info") => void;
}

const SCHEDULES: Array<{
  id: "daily-digest" | "hourly-risks" | "hourly-feedback" | "weekly-summary";
  title: string;
  cron: string;
  timingLabel: string;
  description: string;
}> = [
  {
    id: "daily-digest",
    title: "Daily Morning Risk Digest",
    cron: "30 3 * * 1-5",
    timingLabel: "Weekdays · 09:00 IST",
    description: "Scans weekly risks, prepares a backup-swap approval card if needed, and sends a Slack digest without duplicating unchanged alerts.",
  },
  {
    id: "hourly-risks",
    title: "Hourly Conflict & Risk Sweep",
    cron: "0 * * * *",
    timingLabel: "Every hour",
    description: "Surfaces urgent panelist overlaps, missing Meet links, and unstaffed declines in IST.",
  },
  {
    id: "hourly-feedback",
    title: "Hourly Feedback SLA Reminders",
    cron: "15 * * * *",
    timingLabel: "Every hour (:15)",
    description: "Dispatches +0h / +4h / +24h nudges and +48h coordinator escalations while automatically skipping cancelled interviews.",
  },
  {
    id: "weekly-summary",
    title: "Weekly Executive Summary",
    cron: "0 12 * * 5",
    timingLabel: "Fridays · 17:30 IST",
    description: "Computes <24h feedback turnaround rate, overdue count, and completed vs. cancelled interview totals.",
  },
];

function summarizeAuditChange(log: AuditLog): string {
  const before = (log.before && typeof log.before === "object" ? log.before : null) as Record<string, unknown> | null;
  const after = (log.after && typeof log.after === "object" ? log.after : null) as Record<string, unknown> | null;

  if (log.action === "assignment.rsvp") {
    return `RSVP changed from "${String(before?.rsvp ?? "unknown")}" to "${String(after?.rsvp ?? "unknown")}"`;
  }
  if (log.action === "approval.proposed") {
    return `Created ${String(after?.action ?? "mutation")} proposal (status: ${String(after?.status ?? "pending")})`;
  }
  if (log.action.startsWith("approval.")) {
    return `Approval updated to "${String(after?.status ?? log.action)}"`;
  }
  if (log.action.includes("feedback")) {
    return `Feedback status is now "${String(after?.status ?? "updated")}"`;
  }
  if (after?.status && before?.status && after.status !== before.status) {
    return `Status transitioned from "${String(before.status)}" to "${String(after.status)}"`;
  }
  return `Recorded update on ${log.target}`;
}

export function AuditAndSchedules({
  callerId,
  isCoordinator,
  auditLogs,
  reminders,
  peopleMap,
  onRefresh,
  onToast,
}: AuditAndSchedulesProps) {
  const [runningId, setRunningId] = useState<string | null>(null);
  const [lastOutput, setLastOutput] = useState<{ name: string; payload: Record<string, unknown> } | null>(null);
  const [showRawOutput, setShowRawOutput] = useState(false);
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  async function triggerSchedule(id: "daily-digest" | "hourly-risks" | "hourly-feedback" | "weekly-summary") {
    setRunningId(id);
    setShowRawOutput(false);
    try {
      const res = await uiApi.runSchedule(callerId, id);
      setLastOutput({ name: id, payload: (res.result ?? {}) as Record<string, unknown> });
      onToast(`Executed ${id} cleanly`, "ok");
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Schedule run failed", "error");
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div className="two-col-grid">
      {/* Left: Autonomous Schedules + Visual Output */}
      <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", marginBottom: "0.9rem" }}>
          <Bell size={18} color="#22d3ee" />
          <div>
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.04rem" }}>
              Autonomous Schedule Control Deck
            </h2>
            <p style={{ margin: "0.14rem 0 0", fontSize: "0.77rem", color: "var(--text-secondary)" }}>
              Run background sweeps on demand to test deduplication, digests & SLA reminders
            </p>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
          {SCHEDULES.map((s) => (
            <motion.div
              key={s.id}
              whileHover={{ x: 2 }}
              className="glass-card"
              style={{
                borderRadius: "0.85rem",
                padding: "0.88rem",
                display: "flex",
                justifyContent: "space-between",
                gap: "0.8rem",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 700, fontSize: "0.87rem" }}>{s.title}</span>
                  <span className="badge badge-info">{s.timingLabel}</span>
                </div>
                <div style={{ fontSize: "0.77rem", color: "var(--text-secondary)", marginTop: "0.28rem", lineHeight: 1.45 }}>
                  {s.description}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-cyan"
                style={{ flexShrink: 0 }}
                disabled={runningId === s.id}
                onClick={() => triggerSchedule(s.id)}
              >
                <Play size={13} />
                {runningId === s.id ? "Running..." : "Run Now"}
              </button>
            </motion.div>
          ))}
        </div>

        {/* Visual Human-Readable Schedule Output */}
        {lastOutput && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass-card"
            style={{
              marginTop: "0.95rem",
              borderRadius: "0.85rem",
              padding: "0.9rem",
              borderColor: "rgba(34,211,238,0.4)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <Sparkles size={15} color="#67e8f9" />
                <strong className="font-display" style={{ fontSize: "0.9rem" }}>
                  Run Result · {SCHEDULES.find((s) => s.id === lastOutput.name)?.title ?? lastOutput.name}
                </strong>
              </div>
              <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                {"deduplicated" in lastOutput.payload && (
                  <span className={`badge ${lastOutput.payload.deduplicated ? "badge-medium" : "badge-ok"}`}>
                    {lastOutput.payload.deduplicated ? "Deduplicated (Already Sent)" : "New Alert Sent"}
                  </span>
                )}
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "0.3rem 0.55rem", fontSize: "0.72rem" }}
                  onClick={() => setShowRawOutput((v) => !v)}
                >
                  <Code2 size={12} /> {showRawOutput ? "Visual View" : "Raw Payload"}
                </button>
              </div>
            </div>

            {showRawOutput ? (
              <pre
                className="font-mono"
                style={{
                  margin: "0.65rem 0 0",
                  padding: "0.7rem",
                  borderRadius: "0.65rem",
                  background: "rgba(5, 8, 15, 0.85)",
                  fontSize: "0.72rem",
                  maxHeight: "230px",
                  overflow: "auto",
                }}
              >
                {JSON.stringify(lastOutput.payload, null, 2)}
              </pre>
            ) : (
              <div style={{ marginTop: "0.65rem", display: "flex", flexDirection: "column", gap: "0.5rem", fontSize: "0.8rem" }}>
                {Array.isArray(lastOutput.payload.risks) && (
                  <div>
                    <div style={{ color: "var(--text-secondary)", marginBottom: "0.35rem" }}>
                      Detected <strong>{(lastOutput.payload.risks as RiskItem[]).length}</strong> weekly risks:
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                      {(lastOutput.payload.risks as RiskItem[]).map((r) => (
                        <div key={r.id} style={{ padding: "0.42rem 0.6rem", borderRadius: "0.5rem", background: "rgba(7,10,18,0.65)" }}>
                          <span className={`badge ${r.severity === "high" ? "badge-high" : "badge-medium"}`} style={{ marginRight: "0.4rem" }}>
                            {r.severity}
                          </span>
                          {r.summary}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(lastOutput.payload.alertedRiskIds) && (
                  <div style={{ color: "var(--text-secondary)" }}>
                    Urgent risk IDs checked:{" "}
                    <strong>{(lastOutput.payload.alertedRiskIds as string[]).join(", ") || "None"}</strong>
                  </div>
                )}

                {"sentCount" in lastOutput.payload && (
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    <span className="badge badge-ok">Reminders sent: {String(lastOutput.payload.sentCount)}</span>
                    <span className="badge badge-high">Escalations (+48h): {String(lastOutput.payload.escalatedCount)}</span>
                    <span className="badge badge-muted">Cancelled skipped: {String(lastOutput.payload.cancelledSkippedCount)}</span>
                  </div>
                )}

                {typeof lastOutput.payload.summaryText === "string" && (
                  <div style={{ whiteSpace: "pre-wrap", padding: "0.55rem 0.7rem", borderRadius: "0.55rem", background: "rgba(7,10,18,0.65)", lineHeight: 1.5 }}>
                    {lastOutput.payload.summaryText}
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}

        {/* Active & Historical Reminders */}
        <div style={{ marginTop: "1rem" }}>
          <div style={{ fontSize: "0.82rem", fontWeight: 700, marginBottom: "0.45rem" }}>
            Feedback & Escalation Reminders ({reminders.length})
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", maxHeight: "230px", overflowY: "auto" }}>
            {reminders.map((r) => (
              <div
                key={r.id}
                className="glass-card"
                style={{
                  borderRadius: "0.68rem",
                  padding: "0.55rem 0.75rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontSize: "0.77rem",
                }}
              >
                <div>
                  <span style={{ fontWeight: 600 }}>{personName(peopleMap, r.personId)}</span>
                  <span style={{ color: "var(--text-secondary)" }}> · {r.type.replace(/_/g, " ")} on </span>
                  <span className="font-mono" style={{ color: "#67e8f9" }}>{r.interviewId}</span>
                </div>
                <span className={`badge ${r.status === "cancelled" ? "badge-muted" : r.status === "escalated" ? "badge-high" : "badge-ok"}`}>
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Human-Readable Audit Log */}
      <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.1rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.9rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <Activity size={18} color="#f59e0b" />
            <div>
              <h2 className="font-display" style={{ margin: 0, fontSize: "1.04rem" }}>
                Activity & Immutable Audit Trail
              </h2>
              <p style={{ margin: "0.14rem 0 0", fontSize: "0.77rem", color: "var(--text-secondary)" }}>
                Human-readable timeline of every RSVP, approval decision & feedback event
              </p>
            </div>
          </div>
          <span className="badge badge-muted">{auditLogs.length} events</span>
        </div>

        {!isCoordinator ? (
          <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "1rem", color: "var(--text-secondary)", fontSize: "0.84rem" }}>
            Audit logs are coordinator-only. Switch persona to <strong>Ansh Verma (Coordinator)</strong>.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", maxHeight: "640px", overflowY: "auto" }}>
            {auditLogs.map((log) => {
              const isOpen = expandedAuditId === log.id;
              return (
                <div key={log.id} className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.72rem 0.85rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                    <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
                      <CheckCircle2 size={14} color="#6ee7b7" />
                      <span style={{ fontWeight: 600, fontSize: "0.82rem" }}>{summarizeAuditChange(log)}</span>
                    </div>
                    <span className="badge badge-info font-mono" style={{ fontSize: "0.69rem" }}>{log.target}</span>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.38rem", flexWrap: "wrap", gap: "0.4rem" }}>
                    <div style={{ fontSize: "0.73rem", color: "var(--text-secondary)" }}>
                      Actor: <strong>{personName(peopleMap, log.actor)}</strong> · {formatShortDateTime(log.time)}
                    </div>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "0.24rem 0.5rem", fontSize: "0.7rem" }}
                      onClick={() => setExpandedAuditId(isOpen ? null : log.id)}
                    >
                      <Code2 size={11} /> {isOpen ? "Hide Diff" : "View Diff"}
                    </button>
                  </div>

                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        style={{ overflow: "hidden", marginTop: "0.5rem" }}
                      >
                        <pre
                          className="font-mono"
                          style={{
                            margin: 0,
                            padding: "0.6rem",
                            borderRadius: "0.55rem",
                            background: "rgba(5, 8, 15, 0.85)",
                            fontSize: "0.7rem",
                            color: "#94a3b8",
                            overflowX: "auto",
                          }}
                        >
                          {JSON.stringify({ before: log.before, after: log.after }, null, 2)}
                        </pre>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
