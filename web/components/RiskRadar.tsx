import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Link2Off,
  MessageSquareWarning,
  Search,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { Candidate, Interview, Person, RiskItem, Role } from "../types";
import { describeInterview, humanizeIdsInText, personName } from "../utils/humanize";

interface RiskRadarProps {
  risks: RiskItem[];
  interviewsMap: Map<string, Interview>;
  candidatesMap: Map<string, Candidate>;
  rolesMap: Map<string, Role>;
  peopleMap: Map<string, Person>;
  isCoordinator: boolean;
  busyKey: string | null;
  onInspectInterview: (interviewId: string) => void;
  onProposeSwap: (risk: RiskItem) => void;
  onAskEve: (prompt: string) => void;
}

const CATEGORY_META: Record<
  RiskItem["category"],
  { label: string; icon: typeof AlertTriangle; tone: string }
> = {
  declined_with_backup: {
    label: "Panelist Declined · Backup Ready",
    icon: UserCheck,
    tone: "badge-high",
  },
  declined_no_backup: {
    label: "Panelist Declined · Needs Reschedule",
    icon: ShieldAlert,
    tone: "badge-high",
  },
  panelist_overlap: {
    label: "Panelist Double-Booked",
    icon: CalendarClock,
    tone: "badge-high",
  },
  missing_meeting_link: {
    label: "Missing Video Link",
    icon: Link2Off,
    tone: "badge-medium",
  },
  pending_rsvp_24h: {
    label: "Pending RSVP <24h",
    icon: AlertTriangle,
    tone: "badge-medium",
  },
  feedback_missing_overdue: {
    label: "Overdue Feedback (>24h)",
    icon: MessageSquareWarning,
    tone: "badge-high",
  },
  feedback_needs_detail: {
    label: "Vague Feedback Needs Coaching",
    icon: Sparkles,
    tone: "badge-medium",
  },
};

export function RiskRadar({
  risks,
  interviewsMap,
  candidatesMap,
  rolesMap,
  peopleMap,
  isCoordinator,
  busyKey,
  onInspectInterview,
  onProposeSwap,
  onAskEve,
}: RiskRadarProps) {
  const [severityFilter, setSeverityFilter] = useState<"all" | "high" | "medium">("all");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return risks.filter((r) => {
      if (severityFilter !== "all" && r.severity !== severityFilter) return false;
      if (!q) return true;
      const ivText = r.interviewIds
        .map((id) => {
          const d = describeInterview(interviewsMap.get(id), candidatesMap, rolesMap);
          return `${id} ${d.headline} ${d.subline}`;
        })
        .join(" ");
      const pName = r.personId ? personName(peopleMap, r.personId) : "";
      return `${r.summary} ${r.nextAction} ${pName} ${ivText}`.toLowerCase().includes(q);
    });
  }, [risks, severityFilter, query, interviewsMap, candidatesMap, rolesMap, peopleMap]);

  function problemSummary(risk: RiskItem, panelist: string, backup?: string | null): string {
    switch (risk.category) {
      case "declined_with_backup":
        return `${panelist} declined; ${backup ?? "a qualified backup"} is available.`;
      case "declined_no_backup":
        return `${panelist} declined; no qualified backup is available.`;
      case "panelist_overlap":
        return `${panelist} is double-booked across ${risk.interviewIds.join(" and ")}.`;
      case "missing_meeting_link":
        return "No meeting link is attached to this interview.";
      case "pending_rsvp_24h":
        return `RSVP is still pending from ${panelist}.`;
      case "feedback_missing_overdue":
        return `Feedback from ${panelist} is overdue.`;
      case "feedback_needs_detail":
        return `Feedback from ${panelist} needs more detail.`;
    }
  }

  function actionSummary(risk: RiskItem, backup?: string | null): string {
    switch (risk.category) {
      case "declined_with_backup":
        return `Request approval to swap in ${backup ?? "the available backup"}.`;
      case "declined_no_backup":
        return "Propose a new time or escalate to the coordinator.";
      case "panelist_overlap":
        return "Reassign the panelist or reschedule one interview.";
      case "missing_meeting_link":
        return "Add a meeting link and request calendar approval.";
      case "pending_rsvp_24h":
        return "Ask the panelist to accept or decline.";
      case "feedback_missing_overdue":
        return "Send a reminder or escalate to the coordinator.";
      case "feedback_needs_detail":
        return "Ask Eve to coach the panelist's feedback.";
    }
  }

  return (
    <div className="glass-panel dashboard-panel risk-radar-panel">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          marginBottom: "0.7rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
          <span
            className="pulse-dot"
            style={{ background: risks.length > 0 ? "#e11d48" : "#059669" }}
          />
          <div>
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.12rem", fontWeight: 700 }}>
              Live Conflict & Risk Radar
            </h2>
            <p style={{ margin: "0.12rem 0 0", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
              Prioritized issues across this week's interviews
            </p>
          </div>
        </div>
        <span className={`badge ${risks.length > 0 ? "badge-high" : "badge-ok"}`}>
          {risks.length} {risks.length === 1 ? "active risk" : "active risks"}
        </span>
      </div>

      {isCoordinator && risks.length > 0 && (
        <div className="risk-filter-row">
          <div style={{ position: "relative", flex: 1, minWidth: "180px" }}>
            <Search
              size={14}
              color="#64748b"
              style={{ position: "absolute", left: "0.7rem", top: "50%", transform: "translateY(-50%)" }}
            />
            <input
              className="input"
              style={{ paddingLeft: "2.1rem", paddingTop: "0.38rem", paddingBottom: "0.38rem" }}
              placeholder="Filter by candidate, panelist, or ID..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {(["all", "high", "medium"] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              className={`btn risk-filter-button ${severityFilter === lvl ? "btn-primary" : ""}`}
              onClick={() => setSeverityFilter(lvl)}
            >
              {lvl}
            </button>
          ))}
        </div>
      )}

      {!isCoordinator ? (
        <div
          className="glass-card"
          style={{ borderRadius: "0.8rem", padding: "1rem", color: "var(--text-secondary)", fontSize: "0.84rem", lineHeight: 1.5 }}
        >
          Global scheduling risk triage is reserved for Recruitment Coordinators. Switch persona to{" "}
          <strong>Ansh Verma (Coordinator)</strong> above to review and fix weekly risks.
        </div>
      ) : filtered.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="glass-card"
          style={{
            borderRadius: "0.85rem",
            padding: "1.4rem",
            display: "flex",
            alignItems: "center",
            gap: "0.9rem",
            borderColor: "rgba(16,185,129,0.3)",
          }}
        >
          <CheckCircle2 size={26} color="#10b981" />
          <div>
            <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>
              {risks.length === 0 ? "All interviews green this week" : "No risks match your filter"}
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
              {risks.length === 0
                ? "Zero panelist overlaps, missing links, or declined unstaffed interviews detected."
                : "Clear your search or severity filter to view all active risks."}
            </div>
          </div>
        </motion.div>
      ) : (
        <div className="risk-list">
          <AnimatePresence mode="popLayout">
            {filtered.map((risk, index) => {
              const meta = CATEGORY_META[risk.category];
              const Icon = meta.icon;
              const primaryInterviewId = risk.interviewIds[0]!;
              const primaryDesc = describeInterview(
                interviewsMap.get(primaryInterviewId),
                candidatesMap,
                rolesMap,
              );
              const backupId = risk.suggestedBackupIds?.[0];
              const backupName = backupId ? personName(peopleMap, backupId) : null;
              const involvedName = risk.personId ? personName(peopleMap, risk.personId) : null;
              const isSwapping = busyKey === `swap:${risk.id}`;

              return (
                <motion.div
                  key={risk.id}
                  layout
                  initial={{ opacity: 0, y: 12, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 24, scale: 0.95 }}
                  transition={{ duration: 0.25, delay: Math.min(index * 0.04, 0.25) }}
                  className={`glass-card risk-card ${risk.severity === "high" ? "risk-card-high" : "risk-card-medium"}`}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "0.75rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div className="risk-card-identifiers">
                      <span className={`badge risk-category-badge ${meta.tone}`}>
                        <Icon size={12} />
                        {meta.label}
                      </span>
                      {risk.interviewIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onInspectInterview(id)}
                          className="badge badge-info font-mono"
                          style={{ cursor: "pointer" }}
                        >
                          {id}
                        </button>
                      ))}
                    </div>
                    {involvedName && (
                      <span className="badge badge-muted risk-person-badge" title="Affected panelist">
                        {involvedName}
                      </span>
                    )}
                  </div>

                  <div className="font-display risk-card-headline">
                    {primaryDesc.headline}
                  </div>
                  {primaryDesc.subline && (
                    <div className="risk-card-meta">
                      {primaryDesc.subline}
                    </div>
                  )}

                  <p
                    className="risk-card-problem"
                    title={humanizeIdsInText(risk.summary, peopleMap, interviewsMap, candidatesMap)}
                  >
                    {problemSummary(risk, involvedName ?? "The assigned panelist", backupName)}
                  </p>
                  <p className="risk-card-next" title={humanizeIdsInText(risk.nextAction, peopleMap, interviewsMap, candidatesMap)}>
                    <span>Next</span> {actionSummary(risk, backupName)}
                  </p>

                  <div className="risk-card-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onInspectInterview(primaryInterviewId)}
                    >
                      Inspect & Fix
                    </button>

                    {risk.category === "declined_with_backup" && backupId && (
                      <button
                        type="button"
                        className="btn btn-primary"
                      title={`Create approval card to swap with ${backupName ?? "the available backup"}`}
                        disabled={isSwapping}
                        onClick={() => onProposeSwap(risk)}
                      >
                        <ArrowRightLeft size={14} />
                        {isSwapping
                          ? "Creating..."
                          : `Approve swap: ${backupName}`}
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn btn-cyan"
                      onClick={() =>
                        onAskEve(
                          `Investigate risk ${risk.id} (${risk.category}) for ${risk.interviewIds.join(", ")} and recommend the safest resolution in IST.`,
                        )
                      }
                    >
                      <Sparkles size={14} />
                      Ask Eve
                    </button>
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
