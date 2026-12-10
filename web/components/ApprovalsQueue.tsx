import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Bell,
  Check,
  Code2,
  ExternalLink,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { Approval, Candidate, Interview, Person, Role } from "../types";
import {
  ACTION_META,
  APPROVAL_STATUS_META,
  describeInterview,
  extractApprovalDiffItems,
  formatShortDateTime,
  personInitials,
  personName,
} from "../utils/humanize";

interface ApprovalsQueueProps {
  approvals: Approval[];
  interviewsMap: Map<string, Interview>;
  candidatesMap: Map<string, Candidate>;
  rolesMap: Map<string, Role>;
  peopleMap: Map<string, Person>;
  isCoordinator: boolean;
  busyKey: string | null;
  onDecide: (approvalId: string, decision: "approve" | "reject") => void;
  onRetryAll: () => void;
  onInspectInterview: (interviewId: string) => void;
}

type ApprovalFilter = "all" | "pending" | "completed" | "inactive";

export function ApprovalsQueue({
  approvals,
  interviewsMap,
  candidatesMap,
  rolesMap,
  peopleMap,
  isCoordinator,
  busyKey,
  onDecide,
  onRetryAll,
  onInspectInterview,
}: ApprovalsQueueProps) {
  const [filter, setFilter] = useState<ApprovalFilter>("all");
  const [expandedJsonIds, setExpandedJsonIds] = useState<Record<string, boolean>>({});

  const counts = useMemo(() => {
    const pending = approvals.filter((a) => a.status === "pending" || a.status === "failed_pending_retry").length;
    const completed = approvals.filter((a) => a.status === "completed").length;
    const inactive = approvals.filter((a) => ["rejected", "stale", "expired"].includes(a.status)).length;
    return { all: approvals.length, pending, completed, inactive };
  }, [approvals]);

  const filtered = useMemo(() => {
    const sorted = [...approvals].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    if (filter === "pending") return sorted.filter((a) => a.status === "pending" || a.status === "failed_pending_retry");
    if (filter === "completed") return sorted.filter((a) => a.status === "completed");
    if (filter === "inactive") return sorted.filter((a) => ["rejected", "stale", "expired"].includes(a.status));
    return sorted;
  }, [approvals, filter]);

  const failedCount = approvals.filter((a) => a.status === "failed_pending_retry").length;

  function toggleJson(id: string) {
    setExpandedJsonIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Header + Filter Bar */}
      <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.1rem 1.2rem" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <ShieldCheck size={20} color="#f59e0b" />
            <div>
              <h2 className="font-display" style={{ margin: 0, fontSize: "1.08rem", fontWeight: 700 }}>
                Human-in-the-Loop Approvals Queue
              </h2>
              <p style={{ margin: "0.14rem 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                Review proposed schedule changes side-by-side before anything touches Google Calendar or Slack
              </p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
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

        {/* Filter Chips */}
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", marginTop: "0.9rem" }}>
          {(
            [
              { id: "all", label: `All Proposals (${counts.all})` },
              { id: "pending", label: `Needs Decision (${counts.pending})` },
              { id: "completed", label: `Executed (${counts.completed})` },
              { id: "inactive", label: `Closed / Stale (${counts.inactive})` },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`btn ${filter === chip.id ? "btn-primary" : ""}`}
              style={{ padding: "0.4rem 0.78rem", fontSize: "0.77rem" }}
              onClick={() => setFilter(chip.id)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {!isCoordinator ? (
        <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.25rem", color: "var(--text-secondary)", fontSize: "0.86rem" }}>
          Only coordinators can approve or reject interview mutations. Switch persona to <strong>Ansh Verma (Coordinator)</strong> in the top bar.
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.5rem", color: "var(--text-secondary)", fontSize: "0.86rem", lineHeight: 1.55 }}>
          No approvals match this filter. To create a new live approval card, click <strong>Propose Swap</strong> on a declined panelist risk in <strong>Command Center</strong> or open any interview in <strong>IST Schedule</strong>.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
          <AnimatePresence mode="popLayout">
            {filtered.map((app) => {
              const isBusy = busyKey === `decide:${app.id}`;
              const iv = interviewsMap.get(app.interviewId);
              const ivSummary = describeInterview(iv, candidatesMap, rolesMap);
              const actionMeta = ACTION_META[app.action];
              const statusMeta = APPROVAL_STATUS_META[app.status];
              const diffItems = extractApprovalDiffItems(app, peopleMap);
              const showJson = Boolean(expandedJsonIds[app.id]);

              return (
                <motion.div
                  key={app.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="glass-panel"
                  style={{
                    borderRadius: "1rem",
                    padding: "1.1rem 1.2rem",
                    borderLeft: `4px solid ${
                      app.status === "pending"
                        ? "#f59e0b"
                        : app.status === "completed"
                          ? "#10b981"
                          : app.status === "stale" || app.status === "expired" || app.status === "failed_pending_retry"
                            ? "#f43f5e"
                            : "#64748b"
                    }`,
                  }}
                >
                  {/* Top Row: Plain-English Action Title + Interview + Status */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "0.85rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        <span className={`badge ${statusMeta.badgeClass}`}>{statusMeta.label}</span>
                        <span className={`badge ${actionMeta.badgeClass}`}>{actionMeta.title}</span>
                        <span className="font-mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                          Proposal #{app.id} · Locked to v{app.interviewVersion}
                        </span>
                      </div>
                      <h3 className="font-display" style={{ margin: "0.5rem 0 0.15rem", fontSize: "1.02rem" }}>
                        {ivSummary.headline}
                      </h3>
                      {ivSummary.subline && (
                        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                          {ivSummary.subline}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      className="btn btn-cyan"
                      style={{ padding: "0.42rem 0.72rem", fontSize: "0.76rem" }}
                      onClick={() => onInspectInterview(app.interviewId)}
                    >
                      <ExternalLink size={13} />
                      Open {app.interviewId}
                    </button>
                  </div>

                  {/* Reason */}
                  <div
                    className="glass-card"
                    style={{
                      borderRadius: "0.75rem",
                      padding: "0.7rem 0.85rem",
                      marginTop: "0.75rem",
                      fontSize: "0.84rem",
                      lineHeight: 1.48,
                    }}
                  >
                    <strong style={{ color: "#fcd34d" }}>Why this change was proposed:</strong> {app.reason}
                  </div>

                  {/* Visual Side-by-Side Before -> After Diff */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", marginTop: "0.75rem" }}>
                    {diffItems.map((diff, i) => (
                      <div key={i} className="diff-box">
                        <div className="diff-side diff-side-before">
                          <div style={{ fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "#fda4af", fontWeight: 700 }}>
                            Before · {diff.label}
                          </div>
                          <div style={{ fontSize: "0.86rem", fontWeight: 600, marginTop: "0.2rem" }}>
                            {diff.beforeValue}
                          </div>
                        </div>

                        <div style={{ display: "grid", placeItems: "center", color: "var(--text-muted)" }}>
                          <ArrowRight size={18} color="#22d3ee" />
                        </div>

                        <div className="diff-side diff-side-after">
                          <div style={{ fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "#6ee7b7", fontWeight: 700 }}>
                            After Approval · {diff.label}
                          </div>
                          <div style={{ fontSize: "0.86rem", fontWeight: 600, marginTop: "0.2rem" }}>
                            {diff.afterValue}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Plain-English Status Explanation */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "0.5rem",
                      marginTop: "0.75rem",
                      padding: "0.58rem 0.75rem",
                      borderRadius: "0.65rem",
                      background: "rgba(15, 23, 42, 0.52)",
                      fontSize: "0.78rem",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {app.status === "stale" || app.status === "expired" ? (
                      <ShieldAlert size={15} color="#fda4af" style={{ flexShrink: 0, marginTop: "1px" }} />
                    ) : (
                      <Info size={15} color="#22d3ee" style={{ flexShrink: 0, marginTop: "1px" }} />
                    )}
                    <div>
                      <span>{statusMeta.explanation}</span>
                      {app.executionError && (
                        <div style={{ color: "#fda4af", marginTop: "0.2rem" }}>
                          Error detail: {app.executionError}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Footer: People Notified + Technical Toggle + Action Buttons */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.75rem",
                      marginTop: "0.85rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                        <Bell size={13} color="#94a3b8" />
                        Will notify:
                      </span>
                      {app.notifyTargets.length === 0 ? (
                        <span className="badge badge-muted">None</span>
                      ) : (
                        app.notifyTargets.map((targetId) => {
                          const name = personName(peopleMap, targetId);
                          return (
                            <span
                              key={targetId}
                              className="badge badge-muted"
                              style={{ paddingLeft: "0.25rem", gap: "0.38rem" }}
                            >
                              <span className="avatar-chip" style={{ width: 18, height: 18, fontSize: "0.58rem" }}>
                                {personInitials(name)}
                              </span>
                              {name}
                            </span>
                          );
                        })
                      )}
                      <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                        Expires {formatShortDateTime(app.expiresAt)}
                      </span>
                    </div>

                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: "0.38rem 0.65rem", fontSize: "0.73rem" }}
                        onClick={() => toggleJson(app.id)}
                      >
                        <Code2 size={13} />
                        {showJson ? "Hide Payload" : "Technical Payload"}
                      </button>

                      {(app.status === "stale" || app.status === "expired") && (
                        <button
                          type="button"
                          className="btn btn-cyan"
                          onClick={() => onInspectInterview(app.interviewId)}
                        >
                          Propose Fresh Fix
                        </button>
                      )}

                      {app.status === "pending" && (
                        <>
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
                        </>
                      )}
                    </div>
                  </div>

                  {/* Optional Technical JSON Drawer */}
                  <AnimatePresence>
                    {showJson && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        style={{ overflow: "hidden", marginTop: "0.65rem" }}
                      >
                        <pre
                          className="font-mono"
                          style={{
                            margin: 0,
                            padding: "0.7rem",
                            borderRadius: "0.65rem",
                            background: "rgba(5, 8, 15, 0.85)",
                            border: "1px solid var(--border-subtle)",
                            fontSize: "0.72rem",
                            color: "#94a3b8",
                            overflowX: "auto",
                          }}
                        >
                          {JSON.stringify(app.proposedChanges, null, 2)}
                        </pre>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
