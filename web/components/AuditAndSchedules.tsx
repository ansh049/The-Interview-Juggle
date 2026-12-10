import { motion } from "framer-motion";
import { Activity, Bell, Play, Terminal } from "lucide-react";
import { useState } from "react";
import { uiApi } from "../api";
import type { AuditLog, Reminder } from "../types";

interface AuditAndSchedulesProps {
  callerId: string;
  isCoordinator: boolean;
  auditLogs: AuditLog[];
  reminders: Reminder[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: "ok" | "error" | "info") => void;
}

const SCHEDULES: Array<{
  id: "daily-digest" | "hourly-risks" | "hourly-feedback" | "weekly-summary";
  title: string;
  cron: string;
  description: string;
}> = [
  {
    id: "daily-digest",
    title: "Daily 09:00 IST Digest",
    cron: "30 3 * * 1-5",
    description: "Finds weekly risks, drafts backup-swap approval card, deduplicates via alert_state.",
  },
  {
    id: "hourly-risks",
    title: "Hourly Risk Scan",
    cron: "0 * * * *",
    description: "Surfaces urgent overlaps, missing links, and unstaffed declines in IST.",
  },
  {
    id: "hourly-feedback",
    title: "Hourly Feedback Sweep",
    cron: "15 * * * *",
    description: "Sends +0h / +4h / +24h reminders and +48h escalation, skipping cancelled interviews.",
  },
  {
    id: "weekly-summary",
    title: "Weekly Executive Summary",
    cron: "0 12 * * 5",
    description: "Computes <24h feedback SLA rate, overdue count, and weekly completion totals.",
  },
];

export function AuditAndSchedules({
  callerId,
  isCoordinator,
  auditLogs,
  reminders,
  onRefresh,
  onToast,
}: AuditAndSchedulesProps) {
  const [runningId, setRunningId] = useState<string | null>(null);
  const [lastOutput, setLastOutput] = useState<{ name: string; payload: unknown } | null>(null);

  async function triggerSchedule(id: "daily-digest" | "hourly-risks" | "hourly-feedback" | "weekly-summary") {
    setRunningId(id);
    try {
      const res = await uiApi.runSchedule(callerId, id);
      setLastOutput({ name: id, payload: res.result });
      onToast(`Executed schedule: ${id}`, "ok");
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Schedule run failed", "error");
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div className="two-col-grid">
      <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", marginBottom: "0.9rem" }}>
          <Bell size={18} color="#22d3ee" />
          <div>
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.02rem" }}>
              Autonomous Schedule Control Deck
            </h2>
            <p style={{ margin: "0.14rem 0 0", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
              Trigger scheduled sweeps manually and inspect idempotent deduplication
            </p>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
          {SCHEDULES.map((s) => (
            <motion.div
              key={s.id}
              whileHover={{ x: 2 }}
              className="glass-card"
              style={{ borderRadius: "0.8rem", padding: "0.85rem", display: "flex", justifyContent: "space-between", gap: "0.8rem", alignItems: "center" }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 700, fontSize: "0.86rem" }}>{s.title}</span>
                  <span className="badge badge-muted font-mono">{s.cron} UTC</span>
                </div>
                <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                  {s.description}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-cyan"
                disabled={runningId === s.id}
                onClick={() => triggerSchedule(s.id)}
              >
                <Play size={13} />
                {runningId === s.id ? "Running..." : "Run Now"}
              </button>
            </motion.div>
          ))}
        </div>

        {lastOutput && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            style={{ marginTop: "0.9rem" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.76rem", fontWeight: 600, marginBottom: "0.35rem", color: "#67e8f9" }}>
              <Terminal size={13} /> Last Schedule Output ({lastOutput.name})
            </div>
            <pre
              className="font-mono"
              style={{
                margin: 0,
                padding: "0.7rem",
                borderRadius: "0.7rem",
                background: "rgba(5, 8, 15, 0.85)",
                border: "1px solid var(--border-subtle)",
                fontSize: "0.72rem",
                maxHeight: "230px",
                overflow: "auto",
              }}
            >
              {JSON.stringify(lastOutput.payload, null, 2)}
            </pre>
          </motion.div>
        )}

        <div style={{ marginTop: "1rem" }}>
          <div style={{ fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.45rem" }}>
            Active & Historical Reminders ({reminders.length})
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", maxHeight: "220px", overflowY: "auto" }}>
            {reminders.map((r) => (
              <div
                key={r.id}
                className="glass-card"
                style={{
                  borderRadius: "0.65rem",
                  padding: "0.5rem 0.7rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: "0.75rem",
                }}
              >
                <span className="font-mono">{r.uniqueKey}</span>
                <span className={`badge ${r.status === "cancelled" ? "badge-muted" : r.status === "escalated" ? "badge-high" : "badge-ok"}`}>
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.1rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.9rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <Activity size={18} color="#f59e0b" />
            <div>
              <h2 className="font-display" style={{ margin: 0, fontSize: "1.02rem" }}>
                Immutable Audit Log
              </h2>
              <p style={{ margin: "0.14rem 0 0", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                Before/after snapshots across every domain state mutation
              </p>
            </div>
          </div>
          <span className="badge badge-muted">{auditLogs.length} entries</span>
        </div>

        {!isCoordinator ? (
          <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "1rem", color: "var(--text-secondary)", fontSize: "0.84rem" }}>
            Audit logs are coordinator-only. Switch persona to <strong>Ansh Verma (Coordinator)</strong>.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", maxHeight: "620px", overflowY: "auto" }}>
            {auditLogs.map((log) => (
              <div key={log.id} className="glass-card" style={{ borderRadius: "0.75rem", padding: "0.68rem 0.82rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                    <span className="badge badge-indigo font-mono">{log.action}</span>
                    <span className="badge badge-info font-mono">{log.target}</span>
                  </div>
                  <span className="font-mono" style={{ fontSize: "0.69rem", color: "var(--text-muted)" }}>
                    by {log.actor}
                  </span>
                </div>
                <div className="font-mono" style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginTop: "0.35rem" }}>
                  {log.time}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
