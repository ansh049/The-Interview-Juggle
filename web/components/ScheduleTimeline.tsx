import { motion } from "framer-motion";
import { AlertCircle, Calendar, CheckCircle2, Clock, Link2, Video } from "lucide-react";
import { useMemo, useState } from "react";
import type { Assignment, Candidate, Interview, Person, RiskItem, Role } from "../types";
import { avatarGradient, personInitials } from "../utils/humanize";

interface ScheduleTimelineProps {
  interviews: Interview[];
  candidatesMap: Map<string, Candidate>;
  rolesMap: Map<string, Role>;
  peopleMap: Map<string, Person>;
  assignmentsByIv: Map<string, Assignment[]>;
  risksByIv: Map<string, RiskItem[]>;
  onSelectInterview: (interviewId: string) => void;
}

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function toIstParts(iso: string) {
  const ms = Date.parse(iso) + 5.5 * 60 * 60 * 1000;
  const d = new Date(ms);
  const dow = d.getUTCDay(); // 0 Sun..6 Sat -> convert Mon=0..Sun=6
  const monIndex = dow === 0 ? 6 : dow - 1;
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60;
  const dateLabel = `${d.getUTCDate().toString().padStart(2, "0")}/${(d.getUTCMonth() + 1)
    .toString()
    .padStart(2, "0")}`;
  return { monIndex, hour, dateLabel };
}

export function ScheduleTimeline({
  interviews,
  candidatesMap,
  rolesMap,
  peopleMap,
  assignmentsByIv,
  risksByIv,
  onSelectInterview,
}: ScheduleTimelineProps) {
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const roles = useMemo(() => Array.from(rolesMap.values()), [rolesMap]);

  const filtered = useMemo(
    () =>
      interviews.filter((iv) => {
        if (roleFilter !== "all" && iv.roleId !== roleFilter) return false;
        if (statusFilter !== "all" && iv.status !== statusFilter) return false;
        return true;
      }),
    [interviews, roleFilter, statusFilter],
  );

  const byDay = useMemo(() => {
    const groups: Array<{ dayIndex: number; dayName: string; dateLabel: string; items: Interview[] }> = [];
    for (let i = 0; i < 5; i++) {
      const items = filtered
        .filter((iv) => toIstParts(iv.start).monIndex === i)
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
      const firstDate = items[0] ? toIstParts(items[0].start).dateLabel : "";
      groups.push({ dayIndex: i, dayName: DAY_LABELS[i]!, dateLabel: firstDate, items });
    }
    return groups;
  }, [filtered]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div
        className="glass-panel"
        style={{
          borderRadius: "1rem",
          padding: "0.95rem 1.15rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <Calendar size={18} color="#22d3ee" />
          <div>
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
              Weekly IST Interview Grid (Asia/Kolkata)
            </h2>
            <p style={{ margin: "0.12rem 0 0", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
              Click any interview block to simulate RSVPs, find free slots, or swap panelists
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
          <select
            className="select"
            style={{ width: "auto", minWidth: "160px" }}
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="all">All Roles</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: "auto", minWidth: "145px" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="confirmed">Confirmed</option>
            <option value="completed">Completed</option>
            <option value="rescheduling">Rescheduling</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(245px, 1fr))",
          gap: "0.85rem",
        }}
      >
        {byDay.map((col, colIdx) => (
          <motion.div
            key={col.dayName}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: colIdx * 0.05 }}
            className="glass-panel"
            style={{ borderRadius: "0.95rem", padding: "0.85rem", minHeight: "340px" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                paddingBottom: "0.65rem",
                marginBottom: "0.7rem",
                borderBottom: "1px solid var(--border-subtle)",
              }}
            >
              <div style={{ display: "flex", alignItems: "baseline", gap: "0.45rem" }}>
                <span className="font-display" style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                  {col.dayName}
                </span>
                {col.dateLabel && (
                  <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                    {col.dateLabel}
                  </span>
                )}
              </div>
              <span className="badge badge-muted">{col.items.length}</span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              {col.items.length === 0 ? (
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", padding: "1.2rem 0.4rem" }}>
                  No interviews match filters.
                </div>
              ) : (
                col.items.map((iv) => {
                  const cand = candidatesMap.get(iv.candidateId);
                  const role = rolesMap.get(iv.roleId);
                  const ivRisks = risksByIv.get(iv.id) ?? [];
                  const ivAsgs = assignmentsByIv.get(iv.id) ?? [];
                  const hasHighRisk = ivRisks.some((r) => r.severity === "high");
                  const hasAnyRisk = ivRisks.length > 0;
                  const timePart = iv.startIst.split(" ")[1] ?? iv.startIst;

                  return (
                    <motion.button
                      key={iv.id}
                      type="button"
                      layout
                      whileHover={{ y: -2, scale: 1.01 }}
                      whileTap={{ scale: 0.99 }}
                      onClick={() => onSelectInterview(iv.id)}
                      className="glass-card"
                      style={{
                        textAlign: "left",
                        width: "100%",
                        cursor: "pointer",
                        borderRadius: "0.8rem",
                        padding: "0.75rem",
                        color: "var(--text-primary)",
                        borderColor: hasHighRisk
                          ? "rgba(244, 63, 94, 0.5)"
                          : hasAnyRisk
                            ? "rgba(245, 158, 11, 0.45)"
                            : iv.status === "cancelled"
                              ? "rgba(100, 116, 139, 0.25)"
                              : undefined,
                        opacity: iv.status === "cancelled" ? 0.62 : 1,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem" }}>
                        <span className="font-mono" style={{ fontSize: "0.74rem", color: "var(--brand-primary)", fontWeight: 700 }}>
                          {iv.id} · v{iv.version}
                        </span>
                        <span
                          className={`badge ${
                            iv.status === "confirmed" || iv.status === "completed"
                              ? "badge-ok"
                              : iv.status === "cancelled"
                                ? "badge-muted"
                                : "badge-indigo"
                          }`}
                        >
                          {iv.status}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.48rem" }}>
                        <span className="avatar-chip" style={{ background: avatarGradient(cand?.name ?? iv.candidateId) }}>
                          {personInitials(cand?.name ?? iv.candidateId)}
                        </span>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
                            {cand?.name ?? iv.candidateId}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                            {role?.title ?? iv.roleId} · {iv.round}
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.45rem",
                          marginTop: "0.52rem",
                          fontSize: "0.76rem",
                          color: "var(--text-secondary)",
                        }}
                      >
                        <Clock size={13} color="var(--brand-secondary)" />
                        <span className="font-mono" style={{ fontWeight: 600 }}>{timePart} IST</span>
                        {iv.meetingLink ? (
                          <Video size={13} color="#059669" />
                        ) : (
                          <Link2 size={13} color="#d97706" />
                        )}
                      </div>

                      <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
                        {ivAsgs.map((a) => {
                          const p = peopleMap.get(a.personId);
                          const pillClass =
                            a.rsvp === "accepted"
                              ? "badge-ok"
                              : a.rsvp === "declined"
                                ? "badge-high"
                                : "badge-medium";
                          return (
                            <span key={a.id} className={`badge ${pillClass}`} style={{ fontSize: "0.67rem", padding: "0.15rem 0.42rem" }}>
                              {p?.name.split(" ")[0] ?? a.personId}: {a.rsvp}
                            </span>
                          );
                        })}
                      </div>

                      {hasAnyRisk && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.35rem",
                            marginTop: "0.48rem",
                            fontSize: "0.74rem",
                            color: hasHighRisk ? "var(--tone-rose-text)" : "var(--tone-amber-text)",
                            fontWeight: 700,
                          }}
                        >
                          <AlertCircle size={13} />
                          {ivRisks.length} {ivRisks.length === 1 ? "risk" : "risks"}
                        </div>
                      )}
                      {!hasAnyRisk && iv.status === "completed" && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.35rem",
                            marginTop: "0.48rem",
                            fontSize: "0.74rem",
                            color: "var(--tone-emerald-text)",
                            fontWeight: 600,
                          }}
                        >
                          <CheckCircle2 size={13} />
                          Ready for debrief
                        </div>
                      )}
                    </motion.button>
                  );
                })
              )}
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
