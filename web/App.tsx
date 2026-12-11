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
  Moon,
  Play,
  Plug,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { uiApi } from "./api";
import { AnimatedNumber, CompletionRing } from "./components/AnimatedNumber";
import { RiskRadar } from "./components/RiskRadar";
import type { Assignment, Candidate, Interview, Person, RiskItem, Role, StudioState } from "./types";
import { avatarGradient, personInitials } from "./utils/humanize";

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
  const [demoStep, setDemoStep] = useState<number | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      return window.localStorage.getItem("interview_juggle_theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("interview_juggle_theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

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

  const statusCounts = useMemo(() => {
    const counts = { confirmed: 0, scheduled: 0, completed: 0, rescheduling: 0, cancelled: 0 };
    for (const iv of state?.interviews ?? []) {
      counts[iv.status] = (counts[iv.status] ?? 0) + 1;
    }
    return counts;
  }, [state?.interviews]);

  const demoSteps = [
    {
      title: "1. Spot Conflict Automatically",
      detail: "Sneha Rao's System Design lost a panelist (Vikram Joshi declined). The Risk Radar already verified Neha Iyer is qualified and free.",
      actionLabel: "Go to Risk Radar",
      run: () => {
        setActiveTab("command");
        setSelectedInterviewId(null);
      },
    },
    {
      title: "2. Inspect & Create Safe Approval",
      detail: "No calendar is touched without sign-off. Open Sneha Rao's interview (int-02) or click 'Create Approval Card' on the risk card.",
      actionLabel: "Inspect int-02",
      run: () => {
        setActiveTab("command");
        setSelectedInterviewId("int-02");
      },
    },
    {
      title: "3. Review Side-by-Side Diff & Approve",
      detail: "See the exact Before -> After panelist swap card, affected people, and audit version lock before executing in 1 click.",
      actionLabel: "Open Approvals",
      run: () => {
        setSelectedInterviewId(null);
        setActiveTab("approvals");
      },
    },
    {
      title: "4. Unbiased Feedback & Cited Debrief",
      detail: "Switch persona to test peer-score blinding, test coaching on vague feedback, or click Build Debrief on Karan Nair (int-08).",
      actionLabel: "Open Feedback & Debrief",
      run: () => {
        setSelectedInterviewId(null);
        setActiveTab("feedback");
      },
    },
    {
      title: "5. Live AI Operations Copilot",
      detail: "Ask natural questions like 'Show today's at-risk interviews in Asia/Kolkata' with multi-agent tools backed by Groq.",
      actionLabel: "Open Ask Eve AI",
      run: () => {
        setSelectedInterviewId(null);
        openCopilotWithPrompt("Show today's at-risk interviews in Asia/Kolkata.");
      },
    },
  ];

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
                width: 44,
                height: 44,
                borderRadius: "0.95rem",
                background: "linear-gradient(135deg, #4f46e5 0%, #7c3aed 55%, #0d9488 100%)",
                display: "grid",
                placeItems: "center",
                boxShadow: "0 10px 24px -4px rgba(79, 70, 229, 0.35)",
                color: "#ffffff",
                fontWeight: 800,
              }}
            >
              <Sparkles size={21} />
            </motion.div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                <h1 className="font-display" style={{ margin: 0, fontSize: "1.32rem", fontWeight: 800, letterSpacing: "-0.02em" }}>
                  The Interview Juggle
                </h1>
                <span className="badge badge-indigo font-mono" style={{ fontSize: "0.69rem" }}>
                  AI RECRUITMENT OPS
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginTop: "0.2rem", fontSize: "0.78rem", color: "var(--text-secondary)", flexWrap: "wrap" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 600 }}>
                  <Clock size={13} color="var(--brand-secondary)" />
                  <span className="font-mono">{state?.clockIst ?? "Loading IST clock..."}</span>
                </span>
                <span>·</span>
                <span>Human-Approved Automation</span>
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
              <Plug size={14} color="var(--brand-secondary)" />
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
                  Reset Demo
                </button>
              </>
            )}

            <button
              type="button"
              className={`btn ${showGuide ? "btn-indigo" : ""}`}
              style={showGuide ? { borderColor: "var(--brand-primary)", color: "var(--brand-primary)" } : undefined}
              onClick={() => setShowGuide((v) => !v)}
              title="Toggle workflow guide"
            >
              <HelpCircle size={14} />
              Overview
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              title={`Switch to ${theme === "light" ? "Dark" : "Light"} theme`}
              aria-label="Toggle theme"
            >
              {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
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

        {/* Executive Hero Overview + Pipeline Visual + 60s Judge Tour */}
        <AnimatePresence>
          {showGuide && (
            <motion.section
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              style={{ overflow: "hidden", marginBottom: "1.1rem" }}
            >
              <div className="hero-banner" style={{ borderRadius: "1.1rem", padding: "1.2rem 1.35rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
                  <div style={{ maxWidth: "740px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8rem", fontWeight: 700, color: "var(--brand-primary)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      <Info size={14} />
                      Welcome to Your Live Recruitment Operations Control Room
                    </div>
                    <h2 className="font-display" style={{ margin: "0.35rem 0 0.3rem", fontSize: "1.35rem", fontWeight: 700, letterSpacing: "-0.02em" }}>
                      Every weekly interview stays on track — with human sign-off at every step.
                    </h2>
                    <p style={{ margin: 0, fontSize: "0.87rem", color: "var(--text-secondary)", lineHeight: 1.55 }}>
                      Switch personas in the top bar (<strong>Coordinator</strong>, <strong>Hiring Manager</strong>, or <strong>Panelist</strong>) to experience role-based privacy, resolve scheduling conflicts in 1 click, approve side-by-side calendar changes, and generate unbiased, source-cited debriefs.
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setDemoStep((s) => (s === null ? 0 : null))}
                    >
                      <Play size={14} />
                      {demoStep === null ? "60s Judge Walkthrough" : "Close Walkthrough"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: "0.45rem 0.72rem", fontSize: "0.78rem" }}
                      onClick={() => setShowGuide(false)}
                    >
                      Hide Banner
                    </button>
                  </div>
                </div>

                {/* Interactive Walkthrough Bar */}
                <AnimatePresence>
                  {demoStep !== null && (
                    <motion.div
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      className="glass-card"
                      style={{
                        borderRadius: "0.85rem",
                        padding: "0.9rem 1rem",
                        marginTop: "0.95rem",
                        borderColor: "var(--brand-primary)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "1rem",
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ flex: 1, minWidth: "260px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                          <span className="badge badge-indigo">Judge Tour · Step {demoStep + 1} of {demoSteps.length}</span>
                          <strong className="font-display" style={{ fontSize: "0.96rem" }}>{demoSteps[demoStep]!.title}</strong>
                        </div>
                        <p style={{ margin: "0.3rem 0 0", fontSize: "0.83rem", color: "var(--text-secondary)" }}>
                          {demoSteps[demoStep]!.detail}
                        </p>
                      </div>
                      <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-cyan"
                          onClick={() => demoSteps[demoStep]!.run()}
                        >
                          {demoSteps[demoStep]!.actionLabel}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          disabled={demoStep === 0}
                          onClick={() => setDemoStep((s) => Math.max(0, (s ?? 0) - 1))}
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            if (demoStep < demoSteps.length - 1) {
                              const next = demoStep + 1;
                              setDemoStep(next);
                              demoSteps[next]!.run();
                            } else {
                              setDemoStep(null);
                            }
                          }}
                        >
                          {demoStep < demoSteps.length - 1 ? "Next Step →" : "Finish Tour"}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* 4-Stage Interactive Flow Strip */}
                <div className="workflow-rail" style={{ marginTop: "0.95rem" }}>
                  {[
                    {
                      step: "STEP 1 · DETECT",
                      title: "Spot Conflicts Early",
                      desc: "Flags declined panelists, overlaps, missing links & overdue notes.",
                      tab: "command" as TabId,
                      badge: `${state?.risks.length ?? 0} active`,
                      badgeClass: (state?.risks.length ?? 0) > 0 ? "badge-high" : "badge-ok",
                    },
                    {
                      step: "STEP 2 · PROPOSE",
                      title: "Find Safe Fixes",
                      desc: "Suggests qualified free backups & IST slots without auto-writing.",
                      tab: "timeline" as TabId,
                      badge: "Weekly Grid",
                      badgeClass: "badge-info",
                    },
                    {
                      step: "STEP 3 · APPROVE",
                      title: "Human Sign-Off",
                      desc: "Compare Before/After side-by-side; 1 click syncs DB & Calendar.",
                      tab: "approvals" as TabId,
                      badge: `${pendingApprovals} pending`,
                      badgeClass: pendingApprovals > 0 ? "badge-medium" : "badge-muted",
                    },
                    {
                      step: "STEP 4 · DEBRIEF",
                      title: "Unbiased Synthesis",
                      desc: "Blinds peer scores, coaches vague notes & cites panelist quotes.",
                      tab: "feedback" as TabId,
                      badge: `${feedbackSlaPercent}% SLA`,
                      badgeClass: "badge-ok",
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
                        borderRadius: "0.85rem",
                        padding: "0.8rem 0.92rem",
                        cursor: "pointer",
                        color: "var(--text-primary)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                        <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--brand-primary)", fontWeight: 700 }}>
                          {item.step}
                        </span>
                        <span className={`badge ${item.badgeClass}`} style={{ fontSize: "0.68rem" }}>{item.badge}</span>
                      </div>
                      <div className="font-display" style={{ fontWeight: 700, fontSize: "0.92rem", marginTop: "0.32rem" }}>
                        {item.title}
                      </div>
                      <div style={{ fontSize: "0.77rem", color: "var(--text-secondary)", marginTop: "0.2rem", lineHeight: 1.42 }}>
                        {item.desc}
                      </div>
                    </motion.button>
                  ))}
                </div>

                {/* Visual Segmented Interview Health Bar */}
                {state && state.interviews.length > 0 && (
                  <div style={{ marginTop: "0.95rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.76rem", color: "var(--text-secondary)", marginBottom: "0.35rem", flexWrap: "wrap", gap: "0.5rem" }}>
                      <strong>Weekly Pipeline Distribution ({state.interviews.length} interviews)</strong>
                      <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                        <span><strong style={{ color: "#059669" }}>●</strong> Confirmed ({statusCounts.confirmed})</span>
                        <span><strong style={{ color: "#4f46e5" }}>●</strong> Scheduled ({statusCounts.scheduled})</span>
                        <span><strong style={{ color: "#0d9488" }}>●</strong> Completed ({statusCounts.completed})</span>
                        <span><strong style={{ color: "#d97706" }}>●</strong> Rescheduling ({statusCounts.rescheduling})</span>
                        <span><strong style={{ color: "#64748b" }}>●</strong> Cancelled ({statusCounts.cancelled})</span>
                      </div>
                    </div>
                    <div style={{ height: 10, borderRadius: 999, overflow: "hidden", display: "flex", background: "var(--bg-subtle)", border: "1px solid var(--border-subtle)" }}>
                      {[
                        { count: statusCounts.confirmed, color: "#059669", label: "Confirmed" },
                        { count: statusCounts.scheduled, color: "#4f46e5", label: "Scheduled" },
                        { count: statusCounts.completed, color: "#0d9488", label: "Completed" },
                        { count: statusCounts.rescheduling, color: "#d97706", label: "Rescheduling" },
                        { count: statusCounts.cancelled, color: "#94a3b8", label: "Cancelled" },
                      ].map((seg) =>
                        seg.count > 0 ? (
                          <div
                            key={seg.label}
                            title={`${seg.label}: ${seg.count}`}
                            style={{
                              width: `${(seg.count / state.interviews.length) * 100}%`,
                              background: seg.color,
                              transition: "width 0.45s ease",
                            }}
                          />
                        ) : null,
                      )}
                    </div>
                  </div>
                )}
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
        <section className="kpi-grid" style={{ marginBottom: "1.1rem" }}>
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("timeline")}
            className="glass-card"
            style={{ borderRadius: "1rem", padding: "1.05rem 1.15rem", textAlign: "left", cursor: "pointer", color: "var(--text-primary)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.81rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Interviews This Week
              </span>
              <span style={{ width: 32, height: 32, borderRadius: "0.65rem", background: "var(--tone-cyan-bg)", color: "var(--tone-cyan-text)", display: "grid", placeItems: "center" }}>
                <CalendarDays size={16} />
              </span>
            </div>
            <div style={{ fontSize: "2.05rem", fontWeight: 800, marginTop: "0.35rem" }}>
              <AnimatedNumber value={state?.interviews.length ?? 0} />
            </div>
            <div style={{ fontSize: "0.77rem", color: "var(--text-muted)", marginTop: "0.18rem" }}>
              Across {state?.roles.length ?? 0} engineering roles
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("command")}
            className="glass-card"
            style={{ borderRadius: "1rem", padding: "1.05rem 1.15rem", textAlign: "left", cursor: "pointer", color: "var(--text-primary)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.81rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Conflicts & Risks
              </span>
              <span style={{ width: 32, height: 32, borderRadius: "0.65rem", background: (state?.risks.length ?? 0) > 0 ? "var(--tone-rose-bg)" : "var(--tone-emerald-bg)", color: (state?.risks.length ?? 0) > 0 ? "var(--tone-rose-text)" : "var(--tone-emerald-text)", display: "grid", placeItems: "center" }}>
                <AlertTriangle size={16} />
              </span>
            </div>
            <div style={{ fontSize: "2.05rem", fontWeight: 800, marginTop: "0.35rem", color: (state?.risks.length ?? 0) > 0 ? "var(--tone-rose-text)" : "var(--tone-emerald-text)" }}>
              <AnimatedNumber value={state?.risks.length ?? 0} />
            </div>
            <div style={{ fontSize: "0.77rem", color: "var(--text-muted)", marginTop: "0.18rem" }}>
              {state?.risks.filter((r) => r.severity === "high").length ?? 0} high priority needing triage
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("approvals")}
            className="glass-card"
            style={{ borderRadius: "1rem", padding: "1.05rem 1.15rem", textAlign: "left", cursor: "pointer", color: "var(--text-primary)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.81rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Awaiting Approval
              </span>
              <span style={{ width: 32, height: 32, borderRadius: "0.65rem", background: "var(--tone-amber-bg)", color: "var(--tone-amber-text)", display: "grid", placeItems: "center" }}>
                <ShieldCheck size={16} />
              </span>
            </div>
            <div style={{ fontSize: "2.05rem", fontWeight: 800, marginTop: "0.35rem", color: pendingApprovals > 0 ? "var(--tone-amber-text)" : "var(--text-primary)" }}>
              <AnimatedNumber value={pendingApprovals} />
            </div>
            <div style={{ fontSize: "0.77rem", color: "var(--text-muted)", marginTop: "0.18rem" }}>
              {state?.approvals.length ?? 0} total proposed changes
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            onClick={() => setActiveTab("feedback")}
            className="glass-card"
            style={{
              borderRadius: "1rem",
              padding: "1.05rem 1.15rem",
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
              <div style={{ fontSize: "0.81rem", color: "var(--text-secondary)", fontWeight: 600 }}>
                Feedback &lt;24h SLA
              </div>
              <div style={{ fontSize: "2.05rem", fontWeight: 800, marginTop: "0.35rem", color: "var(--tone-emerald-text)" }}>
                <AnimatedNumber value={feedbackSlaPercent} suffix="%" />
              </div>
              <div style={{ fontSize: "0.77rem", color: "var(--text-muted)", marginTop: "0.18rem" }}>
                {state?.weekSummary.feedbackMetrics.overdueCount ?? 0} overdue submissions
              </div>
            </div>
            <CompletionRing percent={feedbackSlaPercent} size={58} stroke={6} color="#059669" />
          </motion.button>
        </section>

        {/* Animated Shared-Element Navigation Tabs */}
        <nav
          className="glass-panel"
          style={{
            borderRadius: "1rem",
            padding: "0.42rem",
            display: "inline-flex",
            gap: "0.3rem",
            flexWrap: "wrap",
            marginBottom: "1.1rem",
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
                  color: active ? "#ffffff" : "var(--text-secondary)",
                  fontFamily: "var(--font-sans)",
                  fontWeight: 600,
                  fontSize: "0.85rem",
                  padding: "0.56rem 1rem",
                  borderRadius: "0.72rem",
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
                      borderRadius: "0.72rem",
                      background: "linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)",
                      boxShadow: "0 6px 16px -3px rgba(79, 70, 229, 0.4)",
                      zIndex: 0,
                    }}
                  />
                )}
                <span style={{ position: "relative", zIndex: 1, display: "inline-flex", alignItems: "center", gap: "0.42rem" }}>
                  <Icon size={15} />
                  {tab.label}
                  {tab.id === "approvals" && pendingApprovals > 0 && (
                    <span
                      style={{
                        background: active ? "rgba(255,255,255,0.22)" : "var(--tone-amber-bg)",
                        color: active ? "#ffffff" : "var(--tone-amber-text)",
                        borderRadius: "9999px",
                        padding: "0.1rem 0.45rem",
                        fontSize: "0.7rem",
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
                              <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                                <span
                                  className="avatar-chip"
                                  style={{ background: avatarGradient(cand?.name ?? iv.candidateId) }}
                                >
                                  {personInitials(cand?.name ?? iv.candidateId)}
                                </span>
                                <div>
                                  <span style={{ fontWeight: 700, fontSize: "0.94rem" }}>
                                    {cand?.name ?? iv.candidateId}
                                  </span>
                                  <span className="badge badge-info font-mono" style={{ marginLeft: "0.45rem", fontSize: "0.69rem", padding: "0.14rem 0.46rem" }}>
                                    {iv.id}
                                  </span>
                                </div>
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
