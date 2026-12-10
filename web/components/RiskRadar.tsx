import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Link2Off,
  MessageSquareWarning,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import type { Person, RiskItem } from "../types";

interface RiskRadarProps {
  risks: RiskItem[];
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
    label: "Declined · Backup Ready",
    icon: UserCheck,
    tone: "badge-high",
  },
  declined_no_backup: {
    label: "Declined · No Backup",
    icon: ShieldAlert,
    tone: "badge-high",
  },
  panelist_overlap: {
    label: "Panelist Double-Booked",
    icon: CalendarClock,
    tone: "badge-high",
  },
  missing_meeting_link: {
    label: "Missing Meeting Link",
    icon: Link2Off,
    tone: "badge-medium",
  },
  pending_rsvp_24h: {
    label: "Pending RSVP <24h",
    icon: AlertTriangle,
    tone: "badge-medium",
  },
  feedback_missing_overdue: {
    label: "Overdue Feedback",
    icon: MessageSquareWarning,
    tone: "badge-high",
  },
  feedback_needs_detail: {
    label: "Vague Feedback",
    icon: Sparkles,
    tone: "badge-medium",
  },
};

export function RiskRadar({
  risks,
  peopleMap,
  isCoordinator,
  busyKey,
  onInspectInterview,
  onProposeSwap,
  onAskEve,
}: RiskRadarProps) {
  return (
    <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.15rem" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          marginBottom: "0.95rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <span
            className="pulse-dot"
            style={{ background: risks.length > 0 ? "#f43f5e" : "#10b981" }}
          />
          <div>
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Live Conflict & Risk Radar
            </h2>
            <p style={{ margin: "0.15rem 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              Deterministic weekly invariant scan across RSVPs, overlaps, links & rubric SLA
            </p>
          </div>
        </div>
        <span className={`badge ${risks.length > 0 ? "badge-high" : "badge-ok"}`}>
          {risks.length} {risks.length === 1 ? "active risk" : "active risks"}
        </span>
      </div>

      {!isCoordinator ? (
        <div
          className="glass-card"
          style={{ borderRadius: "0.8rem", padding: "1rem", color: "var(--text-secondary)", fontSize: "0.84rem" }}
        >
          Switch persona to <strong>Ansh Verma (Coordinator)</strong> in the top bar to view organization-wide risk triage and propose mutations.
        </div>
      ) : risks.length === 0 ? (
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
            <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>All interviews green this week</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
              Zero panelist overlaps, missing links, or declined unstaffed interviews detected.
            </div>
          </div>
        </motion.div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
          <AnimatePresence mode="popLayout">
            {risks.map((risk, index) => {
              const meta = CATEGORY_META[risk.category];
              const Icon = meta.icon;
              const primaryInterviewId = risk.interviewIds[0]!;
              const backupId = risk.suggestedBackupIds?.[0];
              const backupName = backupId ? (peopleMap.get(backupId)?.name ?? backupId) : null;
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
                    borderRadius: "0.85rem",
                    padding: "0.9rem 1rem",
                    borderLeft: `3px solid ${risk.severity === "high" ? "#f43f5e" : "#f59e0b"}`,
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
                    <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                      {risk.id}
                    </span>
                  </div>

                  <p style={{ margin: "0.55rem 0 0.35rem", fontSize: "0.85rem", lineHeight: 1.45 }}>
                    {risk.summary}
                  </p>
                  <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-secondary)" }}>
                    <strong>Next:</strong> {risk.nextAction}
                  </p>

                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onInspectInterview(primaryInterviewId)}
                    >
                      Inspect {primaryInterviewId}
                    </button>

                    {risk.category === "declined_with_backup" && backupId && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={isSwapping}
                        onClick={() => onProposeSwap(risk)}
                      >
                        <ArrowRightLeft size={14} />
                        {isSwapping ? "Creating Approval..." : `Propose Swap → ${backupName}`}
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
