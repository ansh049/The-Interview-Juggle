import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Clock,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { Approval } from "../types";

interface ApprovalsQueueProps {
  approvals: Approval[];
  isCoordinator: boolean;
  busyKey: string | null;
  onDecide: (approvalId: string, decision: "approve" | "reject") => void;
  onRetryAll: () => void;
  onInspectInterview: (interviewId: string) => void;
}

const STATUS_STYLE: Record<Approval["status"], string> = {
  pending: "badge-medium",
  approved: "badge-info",
  executing: "badge-info",
  completed: "badge-ok",
  rejected: "badge-muted",
  expired: "badge-high",
  stale: "badge-high",
  failed_pending_retry: "badge-high",
};

export function ApprovalsQueue({
  approvals,
  isCoordinator,
  busyKey,
  onDecide,
  onRetryAll,
  onInspectInterview,
}: ApprovalsQueueProps) {
  const pendingCount = approvals.filter((a) => a.status === "pending").length;
  const failedCount = approvals.filter((a) => a.status === "failed_pending_retry").length;

  return (
    <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.15rem" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          flexWrap: "wrap",
          marginBottom: "1rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <ShieldCheck size={20} color="#f59e0b" />
          <div>
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.06rem", fontWeight: 700 }}>
              Human-in-the-Loop Approvals Queue
            </h2>
            <p style={{ margin: "0.14rem 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              Version-checked, idempotent mutations with atomic calendar & Slack execution
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span className="badge badge-medium">{pendingCount} pending</span>
          {failedCount > 0 && isCoordinator && (
            <button
              type="button"
              className="btn btn-cyan"
              disabled={busyKey === "retry:approvals"}
              onClick={onRetryAll}
            >
              <RefreshCw size={14} />
              Retry {failedCount} Failed
            </button>
          )}
        </div>
      </div>

      {!isCoordinator ? (
        <div className="glass-card" style={{ borderRadius: "0.85rem", padding: "1rem", color: "var(--text-secondary)", fontSize: "0.84rem" }}>
          Only coordinators can view and execute approval proposals. Switch persona to <strong>Ansh Verma (Coordinator)</strong>.
        </div>
      ) : approvals.length === 0 ? (
        <div className="glass-card" style={{ borderRadius: "0.85rem", padding: "1.3rem", color: "var(--text-secondary)", fontSize: "0.85rem" }}>
          No approval proposals yet. Propose a panelist swap, reschedule, or cancellation from the Risk Radar or an Interview Drawer, or run the Daily Digest.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <AnimatePresence mode="popLayout">
            {approvals.map((app) => {
              const isBusy = busyKey === `decide:${app.id}`;
              return (
                <motion.div
                  key={app.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="glass-card"
                  style={{ borderRadius: "0.9rem", padding: "1rem" }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.5rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span className={`badge ${STATUS_STYLE[app.status]}`}>{app.status}</span>
                      <span className="badge badge-indigo">{app.action}</span>
                      <button
                        type="button"
                        className="badge badge-info font-mono"
                        style={{ cursor: "pointer" }}
                        onClick={() => onInspectInterview(app.interviewId)}
                      >
                        {app.interviewId} (v{app.interviewVersion})
                      </button>
                    </div>
                    <span className="font-mono" style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>
                      {app.id}
                    </span>
                  </div>

                  <p style={{ margin: "0.6rem 0 0.55rem", fontSize: "0.84rem", lineHeight: 1.45 }}>
                    {app.reason}
                  </p>

                  <pre
                    className="font-mono"
                    style={{
                      margin: 0,
                      padding: "0.65rem 0.8rem",
                      borderRadius: "0.65rem",
                      background: "rgba(5, 8, 15, 0.78)",
                      border: "1px solid var(--border-subtle)",
                      fontSize: "0.73rem",
                      color: "#cbd5e1",
                      overflowX: "auto",
                    }}
                  >
                    {JSON.stringify(app.proposedChanges, null, 2)}
                  </pre>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.75rem",
                      marginTop: "0.75rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", fontSize: "0.74rem", color: "var(--text-secondary)" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                        <Clock size={12} />
                        Notify: {app.notifyTargets.length > 0 ? app.notifyTargets.join(", ") : "none"}
                      </span>
                      {app.executionError && (
                        <span style={{ color: "#fda4af" }}>Error: {app.executionError}</span>
                      )}
                    </div>

                    {app.status === "pending" && (
                      <div style={{ display: "flex", gap: "0.5rem" }}>
                        <button
                          type="button"
                          className="btn btn-rose"
                          disabled={isBusy}
                          onClick={() => onDecide(app.id, "reject")}
                        >
                          <X size={14} />
                          Reject
                        </button>
                        <button
                          type="button"
                          className="btn btn-emerald"
                          disabled={isBusy}
                          onClick={() => onDecide(app.id, "approve")}
                        >
                          <Check size={14} />
                          {isBusy ? "Executing..." : "Approve & Execute"}
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
