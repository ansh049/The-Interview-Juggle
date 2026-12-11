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

  return (
    <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.15rem" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          marginBottom: "0.9rem",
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
            <p style={{ margin: "0.14rem 0 0", fontSize: "0.81rem", color: "var(--text-secondary)" }}>
              Automatically flags problems before interviews fail so you can fix them in 1 click
            </p>
          </div>
        </div>
        <span className={`badge ${risks.length > 0 ? "badge-high" : "badge-ok"}`}>
          {risks.length} {risks.length === 1 ? "active risk" : "active risks"}
        </span>
      </div>

      {isCoordinator && risks.length > 0 && (
        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.85rem", flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ position: "relative", flex: 1, minWidth: "180px" }}>
            <Search
              size={14}
              color="#64748b"
              style={{ position: "absolute", left: "0.7rem", top: "50%", transform: "translateY(-50%)" }}
            />
            <input
              className="input"
              style={{ paddingLeft: "2.1rem", paddingTop: "0.42rem", paddingBottom: "0.42rem" }}
              placeholder="Filter by candidate, panelist, or ID..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {(["all", "high", "medium"] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              className={`btn ${severityFilter === lvl ? "btn-primary" : ""}`}
              style={{ padding: "0.4rem 0.7rem", fontSize: "0.75rem", textTransform: "capitalize" }}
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
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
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
                  className="glass-card"
                  style={{
                    borderRadius: "0.95rem",
                    padding: "1rem 1.1rem",
                    borderLeft: `4px solid ${risk.severity === "high" ? "#e11d48" : "#d97706"}`,
                  }}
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
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span className={`badge ${meta.tone}`}>
                        <Icon size={13} />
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
                      <span className="badge badge-muted">Affected: {involvedName}</span>
                    )}
                  </div>

                  <div className="font-display" style={{ fontWeight: 700, fontSize: "0.98rem", marginTop: "0.55rem" }}>
                    {primaryDesc.headline}
                  </div>
                  {primaryDesc.subline && (
                    <div style={{ fontSize: "0.79rem", color: "var(--text-muted)", marginTop: "0.12rem" }}>
                      {primaryDesc.subline}
                    </div>
                  )}

                  <p style={{ margin: "0.5rem 0 0.35rem", fontSize: "0.86rem", lineHeight: 1.5, color: "var(--text-primary)" }}>
                    {humanizeIdsInText(risk.summary, peopleMap, interviewsMap, candidatesMap)}
                  </p>
                  <p style={{ margin: 0, fontSize: "0.81rem", color: "var(--tone-cyan-text)", fontWeight: 600 }}>
                    Next step: {humanizeIdsInText(risk.nextAction, peopleMap, interviewsMap, candidatesMap)}
                  </p>

                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.78rem", flexWrap: "wrap" }}>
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
                        disabled={isSwapping}
                        onClick={() => onProposeSwap(risk)}
                      >
                        <ArrowRightLeft size={14} />
                        {isSwapping
                          ? "Creating Approval..."
                          : `Create Approval Card: Swap → ${backupName}`}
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
