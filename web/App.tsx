import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flame,
  HelpCircle,
  Info,
  Plug,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { uiApi } from "./api";
import { AnimatedNumber, CompletionRing } from "./components/AnimatedNumber";
import { RiskRadar } from "./components/RiskRadar";
import type { Assignment, Candidate, Interview, Person, RiskItem, Role, StudioState } from "./types";

const AiCopilotDock = lazy(() =>
  import("./components/AiCopilotDock").then((m) => ({ default: m.AiCopilotDock })),
);
const ApprovalsQueue = lazy(() =>
  import("./components/ApprovalsQueue").then((m) => ({ default: m.ApprovalsQueue })),
);
const AuditAndSchedules = lazy(() =>
  import("./components/AuditAndSchedules").then((m) => ({ default: m.AuditAndSchedules })),
);
const ConnectionsModal = lazy(() =>
  import("./components/ConnectionsModal").then((m) => ({ default: m.ConnectionsModal })),
);
const FeedbackDebriefStudio = lazy(() =>
  import("./components/FeedbackDebriefStudio").then((m) => ({ default: m.FeedbackDebriefStudio })),
);
const InterviewDrawer = lazy(() =>
  import("./components/InterviewDrawer").then((m) => ({ default: m.InterviewDrawer })),
);
const ScheduleTimeline = lazy(() =>
  import("./components/ScheduleTimeline").then((m) => ({ default: m.ScheduleTimeline })),
);

type TabId = "command" | "timeline" | "approvals" | "feedback" | "schedules";

interface ToastItem {
  id: string;
  message: string;
  tone: "ok" | "error" | "info";
}

const TABS: Array<{ id: TabId; label: string; icon: typeof Flame }> = [
  { id: "command", label: "Command Center", icon: Flame },
  { id: "timeline", label: "IST Schedule", icon: CalendarDays },
  { id: "approvals", label: "Approvals", icon: ShieldCheck },
  { id: "feedback", label: "Feedback & Debrief", icon: ClipboardCheck },
  { id: "schedules", label: "Schedules & Audit", icon: Activity },
];

export function App() {
  const [callerId, setCallerId] = useState("coord-1");
  const [state, setState] = useState<StudioState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>("command");
  const [selectedInterviewId, setSelectedInterviewId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [queuedPrompt, setQueuedPrompt] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showGuide, setShowGuide] = useState(true);
  const [interviewQuery, setInterviewQuery] = useState("");

  const addToast = useCallback((message: string, tone: "ok" | "error" | "info" = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const refreshState = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const next = await uiApi.fetchState(callerId);
        setState(next);
        setLoadError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load state";
        setLoadError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [callerId],
  );

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const peopleMap = useMemo(() => {
    const map = new Map<string, Person>();
    for (const p of state?.people ?? []) map.set(p.id, p);
    return map;
  }, [state?.people]);

  const rolesMap = useMemo(() => {
    const map = new Map<string, Role>();
    for (const r of state?.roles ?? []) map.set(r.id, r);
    return map;
  }, [state?.roles]);

  const candidatesMap = useMemo(() => {
    const map = new Map<string, Candidate>();
    for (const c of state?.candidates ?? []) map.set(c.id, c);
    return map;
  }, [state?.candidates]);

  const interviewsMap = useMemo(() => {
    const map = new Map<string, Interview>();
    for (const iv of state?.interviews ?? []) map.set(iv.id, iv);
    return map;
  }, [state?.interviews]);

  const assignmentsByIv = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    for (const a of state?.assignments ?? []) {
      const list = map.get(a.interviewId) ?? [];
      list.push(a);
      map.set(a.interviewId, list);
    }
    return map;
  }, [state?.assignments]);

  const risksByIv = useMemo(() => {
    const map = new Map<string, RiskItem[]>();
    for (const r of state?.risks ?? []) {
      for (const ivId of r.interviewIds) {
        const list = map.get(ivId) ?? [];
        list.push(r);
        map.set(ivId, list);
      }
    }
    return map;
  }, [state?.risks]);

  const selectedInterview = useMemo(
    () => state?.interviews.find((i) => i.id === selectedInterviewId) ?? null,
    [state?.interviews, selectedInterviewId],
  );

  const isCoordinator = state?.caller.kind === "coordinator";
  const pendingApprovals = useMemo(
    () => (state?.approvals ?? []).filter((a) => a.status === "pending").length,
    [state?.approvals],
  );

  function openCopilotWithPrompt(prompt: string) {
    setQueuedPrompt(prompt);
    setCopilotOpen(true);
  }

  async function handleProposeSwapFromRisk(risk: RiskItem) {
    const ivId = risk.interviewIds[0];
    const fromPerson = risk.personId;
    const toPerson = risk.suggestedBackupIds?.[0];
    if (!ivId || !fromPerson || !toPerson) return;
    setBusyKey(`swap:${risk.id}`);
    try {
      const res = await uiApi.proposePanelistChange(callerId, {
        interviewId: ivId,
        fromPersonId: fromPerson,
        toPersonId: toPerson,
        reason: `${fromPerson} declined ${ivId}; ${toPerson} is active, free, and covers required competencies.`,
      });
      addToast(`Created swap approval card ${res.approval.id}`, "ok");
      await refreshState(true);
      setActiveTab("approvals");
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Failed to propose swap", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDecideApproval(approvalId: string, decision: "approve" | "reject") {
    setBusyKey(`decide:${approvalId}`);
    try {
      await uiApi.decideApproval(callerId, approvalId, decision);
      addToast(
        decision === "approve"
          ? `Approval ${approvalId} executed atomically`
          : `Approval ${approvalId} rejected`,
        decision === "approve" ? "ok" : "info",
      );
      await refreshState(true);
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Decision failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRetryApprovals() {
    setBusyKey("retry:approvals");
    try {
      const res = await uiApi.retryApprovals(callerId);
      addToast(`Retried ${res.retried.length} approvals`, "ok");
      await refreshState(true);
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Retry failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRunDigest() {
    setBusyKey("digest");
    try {
      await uiApi.runSchedule(callerId, "daily-digest");
      addToast("Executed Daily 09:00 IST Digest", "ok");
      await refreshState(true);
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Digest failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleResetDemo() {
    setBusyKey("reset");
    try {
      await uiApi.resetDemo(callerId);
      addToast("Seed dataset restored cleanly", "ok");
      await refreshState(true);
    } catch (err) {
      addToast(err instanceof Error ? err.message : "Reset failed", "error");
    } finally {
      setBusyKey(null);
    }
  }

  const feedbackSlaPercent =
    state?.weekSummary.feedbackMetrics.onTimeRate !== null &&
    state?.weekSummary.feedbackMetrics.onTimeRate !== undefined
      ? Math.round(state.weekSummary.feedbackMetrics.onTimeRate * 100)
      : 100;

  return (
    <MotionConfig reducedMotion="user">
      <div className="studio-backdrop" />
      <div className="studio-grid-overlay" />

      <div className="app-shell">
        {/* Top Command Header */}
        <motion.header
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel"
          style={{
            borderRadius: "1.1rem",
            padding: "0.95rem 1.2rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "1rem",
            flexWrap: "wrap",
            marginBottom: "1.05rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
            <motion.div
              whileHover={{ rotate: 8, scale: 1.05 }}
              style={{
                width: 42,
                height: 42,
                borderRadius: "0.9rem",
                background: "linear-gradient(135deg, #f59e0b 0%, #ea580c 55%, #22d3ee 100%)",
                display: "grid",
                placeItems: "center",
                boxShadow: "0 10px 26px rgba(245, 158, 11, 0.28)",
                color: "#090c14",
                fontWeight: 800,
              }}
            >
              <Sparkles size={20} />
            </motion.div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                <h1 className="font-display" style={{ margin: 0, fontSize: "1.22rem", fontWeight: 700, letterSpacing: "-0.02em" }}>
                  The Interview Juggle
                </h1>
                <span className="badge badge-info font-mono" style={{ fontSize: "0.68rem" }}>
                  LIVE OPS STUDIO
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", marginTop: "0.2rem", fontSize: "0.75rem", color: "var(--text-secondary)", flexWrap: "wrap" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                  <Clock size={13} color="#22d3ee" />
                  <span className="font-mono">{state?.clockIst ?? "Loading IST clock..."}</span>
                </span>
                <span>·</span>
                <span>Groq `openai/gpt-oss-20b`</span>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            {state?.integrations?.personaSwitchAllowed !== false ? (
              <div style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
                <Users size={14} color="#94a3b8" />
                <select
                  className="select"
                  style={{ width: "auto", minWidth: "215px", padding: "0.45rem 0.7rem" }}
                  value={callerId}
                  onChange={(e) => setCallerId(e.target.value)}
                  aria-label="Active Persona"
                >
                  {(state?.people ?? [{ id: "coord-1", name: "Ansh Verma", kind: "coordinator" } as Person]).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.kind})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <span className="badge badge-indigo">
                <Users size={12} /> {state?.caller.name} ({state?.caller.kind})
              </span>
            )}

            <button
              type="button"
              className="btn"
              onClick={() => setConnectionsOpen(true)}
              title="View integration status & auth mode"
            >
              <Plug size={14} color="#22d3ee" />
              {state?.integrations ? `${state.integrations.dbAdapter.toUpperCase()} · ${state.integrations.llmProvider.toUpperCase()}` : "Connections"}
            </button>

            {isCoordinator && (
              <>
                <button
                  type="button"
                  className="btn btn-cyan"
                  disabled={busyKey !== null}
                  onClick={handleRunDigest}
                >
                  <Sparkles size={14} />
                  {busyKey === "digest" ? "Running..." : "Run Digest"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busyKey !== null}
                  onClick={handleResetDemo}
                >
                  <RotateCcw size={14} />
                  Reset Seed
                </button>
              </>
            )}

            <button
              type="button"
              className={`btn ${showGuide ? "btn-cyan" : ""}`}
              onClick={() => setShowGuide((v) => !v)}
              title="Toggle workflow guide"
            >
              <HelpCircle size={14} />
              How It Works
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => void refreshState()}
              title="Refresh data"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setCopilotOpen((v) => !v)}
            >
              <Bot size={15} />
              {copilotOpen ? "Hide Eve AI" : "Ask Eve AI"}
            </button>
          </div>
        </motion.header>

        {/* Collapsible Interactive Workflow Explainer */}
        <AnimatePresence>
          {showGuide && (
            <motion.section
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              style={{ overflow: "hidden", marginBottom: "1.05rem" }}
            >
              <div className="glass-panel" style={{ borderRadius: "1rem", padding: "0.95rem 1.1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.7rem", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.84rem", fontWeight: 700 }}>
                    <Info size={15} color="#22d3ee" />
                    How The Interview Juggle Keeps Loops On Track
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: "0.28rem 0.6rem", fontSize: "0.72rem" }}
                    onClick={() => setShowGuide(false)}
                  >
                    Dismiss
                  </button>
                </div>

                <div className="workflow-rail">
                  {[
                    {
                      step: "1 · Detect Risks",
                      title: "Spot Conflicts Early",
                      desc: "Flags declined panelists, overlaps, missing links, and overdue feedback.",
                      tab: "command" as TabId,
                      badge: `${state?.risks.length ?? 0} active`,
                    },
                    {
                      step: "2 · Propose Fix",
                      title: "Draft Safe Changes",
                      desc: "Finds qualified free backups & IST slots without auto-editing calendars.",
                      tab: "timeline" as TabId,
                      badge: "No auto-writes",
                    },
                    {
                      step: "3 · Human Approval",
                      title: "Approve Before Sync",
                      desc: "Compare Before/After side-by-side; 1 click updates DB, Calendar & Slack.",
                      tab: "approvals" as TabId,
                      badge: `${pendingApprovals} pending`,
                    },
                    {
                      step: "4 · Coach & Debrief",
                      title: "Unbiased Synthesis",
                      desc: "Masks peer scores until submitted, coaches vague notes, cites exact quotes.",
                      tab: "feedback" as TabId,
                      badge: `${feedbackSlaPercent}% SLA`,
                    },
                  ].map((item) => (
                    <motion.button
                      key={item.step}
                      type="button"
                      whileHover={{ y: -2 }}
                      onClick={() => setActiveTab(item.tab)}
                      className="glass-card"
                      style={{
                        textAlign: "left",
                        borderRadius: "0.8rem",
                        padding: "0.75rem 0.85rem",
                        cursor: "pointer",
                        color: "var(--text-primary)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                        <span className="font-mono" style={{ fontSize: "0.69rem", color: "#67e8f9", fontWeight: 700 }}>
                          {item.step}
                        </span>
                        <span className="badge badge-muted" style={{ fontSize: "0.66rem" }}>{item.badge}</span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: "0.84rem", marginTop: "0.3rem" }}>{item.title}</div>
                      <div style={{ fontSize: "0.73rem", color: "var(--text-secondary)", marginTop: "0.2rem", lineHeight: 1.4 }}>
                        {item.desc}
                      </div>
                    </motion.button>
                  ))}
                </div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Persona Access Scope Banner */}
        {state && !isCoordinator && (
          <div
            className="glass-panel"
            style={{
              borderRadius: "0.85rem",
              padding: "0.68rem 0.95rem",
              marginBottom: "0.95rem",
              borderColor: "rgba(129,140,248,0.4)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
              flexWrap: "wrap",
              fontSize: "0.8rem",
            }}
          >
            <span>
              Viewing as <strong>{state.caller.name}</strong> ({state.caller.kind.replace("_", " ")}):{" "}
              {state.caller.kind === "hiring_manager"
                ? "Scoped to interviews for roles you manage. Peer feedback visibility follows role rules."
                : "Scoped to your assigned interviews. Other panelists' feedback stays hidden until you confirm your own."}
            </span>
            <button
              type="button"
              className="btn btn-cyan"
              style={{ padding: "0.32rem 0.65rem", fontSize: "0.74rem" }}
              onClick={() => setCallerId("coord-1")}
            >
              Switch Back to Coordinator
            </button>
          </div>
        )}

        {/* KPI Strip */}
        <section className="kpi-grid" style={{ marginBottom: "1.05rem" }}>
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("timeline")}
            className="glass-card"
            style={{ borderRadius: "0.95rem", padding: "1rem 1.1rem", textAlign: "left", cursor: "pointer", color: "var(--text-primary)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.77rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Visible Interviews (Week)
              </span>
              <CalendarDays size={16} color="#22d3ee" />
            </div>
            <div style={{ fontSize: "1.9rem", fontWeight: 700, marginTop: "0.35rem" }}>
              <AnimatedNumber value={state?.interviews.length ?? 0} />
            </div>
            <div style={{ fontSize: "0.73rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
              Across {state?.roles.length ?? 0} active engineering roles
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("command")}
            className="glass-card"
            style={{ borderRadius: "0.95rem", padding: "1rem 1.1rem", textAlign: "left", cursor: "pointer", color: "var(--text-primary)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.77rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Active Schedule Risks
              </span>
              <AlertTriangle size={16} color={(state?.risks.length ?? 0) > 0 ? "#f43f5e" : "#10b981"} />
            </div>
            <div style={{ fontSize: "1.9rem", fontWeight: 700, marginTop: "0.35rem", color: (state?.risks.length ?? 0) > 0 ? "#fda4af" : "#6ee7b7" }}>
              <AnimatedNumber value={state?.risks.length ?? 0} />
            </div>
            <div style={{ fontSize: "0.73rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
              {state?.risks.filter((r) => r.severity === "high").length ?? 0} high severity
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("approvals")}
            className="glass-card"
            style={{ borderRadius: "0.95rem", padding: "1rem 1.1rem", textAlign: "left", cursor: "pointer", color: "var(--text-primary)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.77rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Pending Approvals
              </span>
              <ShieldCheck size={16} color="#f59e0b" />
            </div>
            <div style={{ fontSize: "1.9rem", fontWeight: 700, marginTop: "0.35rem", color: pendingApprovals > 0 ? "#fcd34d" : "var(--text-primary)" }}>
              <AnimatedNumber value={pendingApprovals} />
            </div>
            <div style={{ fontSize: "0.73rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
              {state?.approvals.length ?? 0} total approval records
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("feedback")}
            className="glass-card"
            style={{
              borderRadius: "0.95rem",
              padding: "1rem 1.1rem",
              textAlign: "left",
              cursor: "pointer",
              color: "var(--text-primary)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
            }}
          >
            <div>
              <div style={{ fontSize: "0.77rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Feedback &lt;24h SLA
              </div>
              <div style={{ fontSize: "1.9rem", fontWeight: 700, marginTop: "0.35rem", color: "#6ee7b7" }}>
                <AnimatedNumber value={feedbackSlaPercent} suffix="%" />
              </div>
              <div style={{ fontSize: "0.73rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                {state?.weekSummary.feedbackMetrics.overdueCount ?? 0} overdue submissions
              </div>
            </div>
            <CompletionRing percent={feedbackSlaPercent} size={56} stroke={6} />
          </motion.button>
        </section>

        {/* Animated Shared-Element Navigation Tabs */}
        <nav
          className="glass-panel"
          style={{
            borderRadius: "0.95rem",
            padding: "0.4rem",
            display: "inline-flex",
            gap: "0.3rem",
            flexWrap: "wrap",
            marginBottom: "1.05rem",
          }}
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  position: "relative",
                  border: "none",
                  background: "transparent",
                  color: active ? "#07090e" : "var(--text-secondary)",
                  fontFamily: "var(--font-sans)",
                  fontWeight: 600,
                  fontSize: "0.82rem",
                  padding: "0.52rem 0.92rem",
                  borderRadius: "0.68rem",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.45rem",
                  transition: "color 0.18s ease",
                }}
              >
                {active && (
                  <motion.div
                    layoutId="active-tab-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: "0.68rem",
                      background: "linear-gradient(135deg, #fbbf24 0%, #f59e0b 65%, #22d3ee 140%)",
                      zIndex: 0,
                    }}
                  />
                )}
                <span style={{ position: "relative", zIndex: 1, display: "inline-flex", alignItems: "center", gap: "0.42rem" }}>
                  <Icon size={14} />
                  {tab.label}
                  {tab.id === "approvals" && pendingApprovals > 0 && (
                    <span
                      style={{
                        background: active ? "#090c14" : "rgba(245,158,11,0.22)",
                        color: active ? "#fbbf24" : "#fcd34d",
                        borderRadius: "9999px",
                        padding: "0.08rem 0.42rem",
                        fontSize: "0.68rem",
                        fontWeight: 700,
                      }}
                    >
                      {pendingApprovals}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Main Content */}
        {loading ? (
          <div className="glass-panel" style={{ borderRadius: "1rem", padding: "3rem", textAlign: "center", color: "var(--text-secondary)" }}>
            Loading Interview Juggle Operations Studio...
          </div>
        ) : loadError ? (
          <div className="glass-panel" style={{ borderRadius: "1rem", padding: "2rem", borderColor: "rgba(244,63,94,0.45)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
            <div>
              <h2 className="font-display" style={{ margin: "0 0 0.5rem", color: "#fda4af" }}>
                Could not reach Eve UI API
              </h2>
              <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-secondary)" }}>{loadError}</p>
            </div>
            <button type="button" className="btn btn-cyan" onClick={() => setConnectionsOpen(true)}>
              <Plug size={14} /> Configure Bearer Token
            </button>
          </div>
        ) : state ? (
          <AnimatePresence mode="wait">
            <motion.main
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              {activeTab === "command" && (
                <div className="two-col-grid">
                  <RiskRadar
                    risks={state.risks}
                    interviewsMap={interviewsMap}
                    candidatesMap={candidatesMap}
                    rolesMap={rolesMap}
                    peopleMap={peopleMap}
                    isCoordinator={isCoordinator}
                    busyKey={busyKey}
                    onInspectInterview={setSelectedInterviewId}
                    onProposeSwap={handleProposeSwapFromRisk}
                    onAskEve={openCopilotWithPrompt}
                  />

                  <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.15rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem", gap: "0.5rem", flexWrap: "wrap" }}>
                      <div>
                        <h2 className="font-display" style={{ margin: 0, fontSize: "1.06rem", fontWeight: 700 }}>
                          Upcoming & Active Interviews
                        </h2>
                        <p style={{ margin: "0.14rem 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                          Scoped to <strong>{state.caller.name}</strong> · Click any interview to manage RSVPs, backups & slots
                        </p>
                      </div>
                      <button type="button" className="btn btn-cyan" onClick={() => setActiveTab("timeline")}>
                        Weekly Grid
                      </button>
                    </div>

                    <div style={{ position: "relative", marginBottom: "0.75rem" }}>
                      <Search
                        size={14}
                        color="#64748b"
                        style={{ position: "absolute", left: "0.7rem", top: "50%", transform: "translateY(-50%)" }}
                      />
                      <input
                        className="input"
                        style={{ paddingLeft: "2.1rem", paddingTop: "0.42rem", paddingBottom: "0.42rem" }}
                        placeholder="Search candidate, role, round, or ID..."
                        value={interviewQuery}
                        onChange={(e) => setInterviewQuery(e.target.value)}
                      />
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", maxHeight: "560px", overflowY: "auto" }}>
                      {state.interviews
                        .filter((iv) => {
                          const q = interviewQuery.trim().toLowerCase();
                          if (!q) return true;
                          const candName = candidatesMap.get(iv.candidateId)?.name ?? "";
                          const roleTitle = rolesMap.get(iv.roleId)?.title ?? "";
                          return `${iv.id} ${candName} ${roleTitle} ${iv.round} ${iv.status}`
                            .toLowerCase()
                            .includes(q);
                        })
                        .map((iv) => {
                        const cand = candidatesMap.get(iv.candidateId);
                        const role = rolesMap.get(iv.roleId);
                        const ivRisks = risksByIv.get(iv.id) ?? [];
                        const ivAsgs = assignmentsByIv.get(iv.id) ?? [];

                        return (
                          <motion.button
                            key={iv.id}
                            type="button"
                            whileHover={{ x: 3 }}
                            onClick={() => setSelectedInterviewId(iv.id)}
                            className="glass-card"
                            style={{
                              textAlign: "left",
                              width: "100%",
                              borderRadius: "0.85rem",
                              padding: "0.85rem",
                              cursor: "pointer",
                              color: "var(--text-primary)",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "center" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                                <span className="badge badge-info font-mono">{iv.id}</span>
                                <span style={{ fontWeight: 700, fontSize: "0.88rem" }}>
                                  {cand?.name ?? iv.candidateId}
                                </span>
                              </div>
                              <div style={{ display: "flex", gap: "0.35rem" }}>
                                {ivRisks.length > 0 && (
                                  <span className="badge badge-high">{ivRisks.length} risk</span>
                                )}
                                <span className={`badge ${iv.status === "cancelled" ? "badge-muted" : iv.status === "confirmed" || iv.status === "completed" ? "badge-ok" : "badge-indigo"}`}>
                                  {iv.status}
                                </span>
                              </div>
                            </div>

                            <div style={{ fontSize: "0.77rem", color: "var(--text-secondary)", marginTop: "0.3rem" }}>
                              {role?.title ?? iv.roleId} · {iv.round} · <span className="font-mono">{iv.startIst}</span>
                            </div>

                            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginTop: "0.45rem" }}>
                              {ivAsgs.map((a) => (
                                <span
                                  key={a.id}
                                  className={`badge ${a.rsvp === "accepted" ? "badge-ok" : a.rsvp === "declined" ? "badge-high" : "badge-medium"}`}
                                  style={{ fontSize: "0.68rem" }}
                                >
                                  {peopleMap.get(a.personId)?.name ?? a.personId}: {a.rsvp}
                                </span>
                              ))}
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <Suspense
                fallback={
                  <div className="glass-panel" style={{ borderRadius: "1rem", padding: "2rem", textAlign: "center", color: "var(--text-secondary)" }}>
                    Loading view...
                  </div>
                }
              >
                {activeTab === "timeline" && (
                  <ScheduleTimeline
                    interviews={state.interviews}
                    candidatesMap={candidatesMap}
                    rolesMap={rolesMap}
                    peopleMap={peopleMap}
                    assignmentsByIv={assignmentsByIv}
                    risksByIv={risksByIv}
                    onSelectInterview={setSelectedInterviewId}
                  />
                )}

                {activeTab === "approvals" && (
                  <ApprovalsQueue
                    approvals={state.approvals}
                    interviewsMap={interviewsMap}
                    candidatesMap={candidatesMap}
                    rolesMap={rolesMap}
                    peopleMap={peopleMap}
                    isCoordinator={isCoordinator}
                    busyKey={busyKey}
                    onDecide={handleDecideApproval}
                    onRetryAll={handleRetryApprovals}
                    onInspectInterview={setSelectedInterviewId}
                  />
                )}

                {activeTab === "feedback" && (
                  <FeedbackDebriefStudio
                    callerId={callerId}
                    interviews={state.interviews}
                    candidatesMap={candidatesMap}
                    rolesMap={rolesMap}
                    peopleMap={peopleMap}
                    assignmentsByIv={assignmentsByIv}
                    feedbacks={state.feedbacks}
                    onRefresh={() => refreshState(true)}
                    onToast={addToast}
                    onAskEve={openCopilotWithPrompt}
                    onSwitchCaller={setCallerId}
                  />
                )}

                {activeTab === "schedules" && (
                  <AuditAndSchedules
                    callerId={callerId}
                    isCoordinator={isCoordinator}
                    auditLogs={state.auditLogs}
                    reminders={state.reminders}
                    peopleMap={peopleMap}
                    onRefresh={() => refreshState(true)}
                    onToast={addToast}
                  />
                )}
              </Suspense>
            </motion.main>
          </AnimatePresence>
        ) : null}
      </div>

      <Suspense fallback={null}>
        {/* Interview Inspector Slide-Over Drawer */}
        <InterviewDrawer
          interview={selectedInterview}
          callerId={callerId}
          isCoordinator={isCoordinator}
          candidate={selectedInterview ? candidatesMap.get(selectedInterview.candidateId) : undefined}
          role={selectedInterview ? rolesMap.get(selectedInterview.roleId) : undefined}
          assignments={selectedInterview ? assignmentsByIv.get(selectedInterview.id) ?? [] : []}
          peopleMap={peopleMap}
          onClose={() => setSelectedInterviewId(null)}
          onRefresh={() => refreshState(true)}
          onToast={addToast}
          onAskEve={openCopilotWithPrompt}
        />

        {/* Live Streaming AI Copilot Dock */}
        <AiCopilotDock
          open={copilotOpen}
          callerId={callerId}
          queuedPrompt={queuedPrompt}
          onConsumeQueuedPrompt={() => setQueuedPrompt(null)}
          onClose={() => setCopilotOpen(false)}
          onAgentTurnComplete={() => void refreshState(true)}
        />

        {/* System Connections & Auth Status Modal */}
        <ConnectionsModal
          open={connectionsOpen}
          integrations={state?.integrations}
          onClose={() => setConnectionsOpen(false)}
          onTokenSaved={() => void refreshState()}
        />
      </Suspense>

      {/* Animated Toast Notifications */}
      <div
        style={{
          position: "fixed",
          left: "1.25rem",
          bottom: "1.25rem",
          zIndex: 80,
          display: "flex",
          flexDirection: "column",
          gap: "0.5rem",
          maxWidth: "360px",
        }}
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 14, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: -20, scale: 0.94 }}
              className="glass-panel"
              style={{
                borderRadius: "0.8rem",
                padding: "0.7rem 0.95rem",
                fontSize: "0.81rem",
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                borderColor:
                  t.tone === "ok"
                    ? "rgba(16,185,129,0.45)"
                    : t.tone === "error"
                      ? "rgba(244,63,94,0.5)"
                      : "rgba(34,211,238,0.4)",
              }}
            >
              <CheckCircle2
                size={15}
                color={t.tone === "ok" ? "#10b981" : t.tone === "error" ? "#f43f5e" : "#22d3ee"}
              />
              <span>{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
