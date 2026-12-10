import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRightLeft,
  CalendarClock,
  Check,
  Sparkles,
  Trash2,
  UserX,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { uiApi } from "../api";
import type {
  Assignment,
  BackupCandidate,
  Candidate,
  FreeSlot,
  Interview,
  Person,
  Role,
} from "../types";

interface InterviewDrawerProps {
  interview: Interview | null;
  callerId: string;
  isCoordinator: boolean;
  candidate?: Candidate;
  role?: Role;
  assignments: Assignment[];
  peopleMap: Map<string, Person>;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: "ok" | "error" | "info") => void;
  onAskEve: (prompt: string) => void;
}

export function InterviewDrawer({
  interview,
  callerId,
  isCoordinator,
  candidate,
  role,
  assignments,
  peopleMap,
  onClose,
  onRefresh,
  onToast,
  onAskEve,
}: InterviewDrawerProps) {
  const [backups, setBackups] = useState<BackupCandidate[]>([]);
  const [recommendedBackupId, setRecommendedBackupId] = useState<string | null>(null);
  const [slots, setSlots] = useState<FreeSlot[]>([]);
  const [loadingTools, setLoadingTools] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<string>("");

  useEffect(() => {
    if (!interview) return;
    setBackups([]);
    setSlots([]);
    const declined = assignments.find((a) => a.rsvp === "declined");
    setReplaceTarget(declined?.personId ?? assignments[0]?.personId ?? "");
  }, [interview?.id]);

  async function loadBackups() {
    if (!interview) return;
    setLoadingTools(true);
    try {
      const res = await uiApi.findBackups(callerId, interview.id, replaceTarget || undefined);
      setBackups(res.candidates);
      setRecommendedBackupId(res.recommendedBackupId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load backup panelists", "error");
    } finally {
      setLoadingTools(false);
    }
  }

  async function loadSlots() {
    if (!interview) return;
    setLoadingTools(true);
    try {
      const res = await uiApi.findSlots(callerId, interview.id, 60);
      setSlots(res.slots);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load free slots", "error");
    } finally {
      setLoadingTools(false);
    }
  }

  async function handleRsvp(personId: string, rsvp: "accepted" | "declined") {
    if (!interview) return;
    setBusyAction(`rsvp:${personId}:${rsvp}`);
    try {
      await uiApi.respondRsvp(callerId, { interviewId: interview.id, personId, rsvp });
      onToast(`${peopleMap.get(personId)?.name ?? personId} set to ${rsvp}`, "ok");
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "RSVP update failed", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleProposeSwap(toPersonId: string) {
    if (!interview || !replaceTarget) return;
    setBusyAction(`swap:${toPersonId}`);
    try {
      const res = await uiApi.proposePanelistChange(callerId, {
        interviewId: interview.id,
        fromPersonId: replaceTarget,
        toPersonId,
        reason: `Replace ${replaceTarget} with free qualified backup ${toPersonId} for ${interview.id}.`,
      });
      onToast(`Approval proposal ${res.approval.id} created`, "ok");
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to propose swap", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleProposeReschedule(slot: FreeSlot) {
    if (!interview) return;
    setBusyAction(`resched:${slot.start}`);
    try {
      const res = await uiApi.proposeReschedule(callerId, {
        interviewId: interview.id,
        newStart: slot.start,
        newEnd: slot.end,
        reason: `Move ${interview.id} to ${slot.startIst} IST where all panelists are free.`,
      });
      onToast(`Reschedule approval ${res.approval.id} created`, "ok");
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to propose reschedule", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleProposeCancel() {
    if (!interview) return;
    setBusyAction("cancel");
    try {
      const res = await uiApi.proposeCancel(callerId, {
        interviewId: interview.id,
        reason: `Coordinator requested cancellation proposal for ${interview.id}.`,
      });
      onToast(`Cancel approval ${res.approval.id} created`, "ok");
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to propose cancel", "error");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <AnimatePresence>
      {interview && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(3, 6, 12, 0.72)",
              backdropFilter: "blur(6px)",
              zIndex: 60,
            }}
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="glass-panel"
            style={{
              position: "fixed",
              top: 0,
              right: 0,
              bottom: 0,
              width: "min(540px, 95vw)",
              zIndex: 65,
              borderRadius: "1rem 0 0 1rem",
              padding: "1.25rem",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "1rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span className="badge badge-info font-mono">{interview.id} · v{interview.version}</span>
                  <span className="badge badge-indigo">{interview.status}</span>
                </div>
                <h2 className="font-display" style={{ margin: "0.45rem 0 0.15rem", fontSize: "1.2rem" }}>
                  {candidate?.name ?? interview.candidateId}
                </h2>
                <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                  {role?.title ?? interview.roleId} · {interview.round}
                </div>
              </div>
              <button type="button" className="btn" onClick={onClose} aria-label="Close drawer">
                <X size={16} />
              </button>
            </div>

            <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem", fontSize: "0.8rem" }}>
              <div><strong>Start (IST):</strong> <span className="font-mono">{interview.startIst}</span></div>
              <div style={{ marginTop: "0.25rem" }}><strong>End (IST):</strong> <span className="font-mono">{interview.endIst}</span></div>
              <div style={{ marginTop: "0.25rem" }}>
                <strong>Meeting Link:</strong>{" "}
                {interview.meetingLink ? (
                  <span className="font-mono" style={{ color: "#6ee7b7" }}>{interview.meetingLink}</span>
                ) : (
                  <span style={{ color: "#fcd34d" }}>Missing</span>
                )}
              </div>
            </div>

            {/* Assignments + Interactive RSVP Simulator */}
            <div className="glass-card" style={{ borderRadius: "0.85rem", padding: "0.9rem" }}>
              <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: "0.6rem" }}>
                Panelists & Live RSVP Controls
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                {assignments.map((a) => {
                  const person = peopleMap.get(a.personId);
                  const canAct = isCoordinator || callerId === a.personId;
                  return (
                    <div
                      key={a.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "0.5rem",
                        padding: "0.45rem 0.6rem",
                        borderRadius: "0.6rem",
                        background: "rgba(9, 13, 22, 0.65)",
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.82rem" }}>
                          {person?.name ?? a.personId}
                        </div>
                        <div className="font-mono" style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>
                          {a.personId} · RSVP: {a.rsvp}
                        </div>
                      </div>

                      {canAct && interview.status !== "cancelled" && interview.status !== "completed" && (
                        <div style={{ display: "flex", gap: "0.35rem" }}>
                          <button
                            type="button"
                            className="btn btn-emerald"
                            style={{ padding: "0.35rem 0.55rem", fontSize: "0.73rem" }}
                            disabled={busyAction !== null || a.rsvp === "accepted"}
                            onClick={() => handleRsvp(a.personId, "accepted")}
                          >
                            <Check size={12} /> Accept
                          </button>
                          <button
                            type="button"
                            className="btn btn-rose"
                            style={{ padding: "0.35rem 0.55rem", fontSize: "0.73rem" }}
                            disabled={busyAction !== null || a.rsvp === "declined"}
                            onClick={() => handleRsvp(a.personId, "declined")}
                          >
                            <UserX size={12} /> Decline
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {isCoordinator && (
              <div className="glass-card" style={{ borderRadius: "0.85rem", padding: "0.9rem", display: "flex", flexDirection: "column", gap: "0.7rem" }}>
                <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>
                  Coordinator Mutation Proposals (Creates Approval Cards)
                </div>

                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                  <select
                    className="select"
                    style={{ width: "auto", flex: 1 }}
                    value={replaceTarget}
                    onChange={(e) => setReplaceTarget(e.target.value)}
                  >
                    {assignments.map((a) => (
                      <option key={a.personId} value={a.personId}>
                        Replace: {peopleMap.get(a.personId)?.name ?? a.personId} ({a.rsvp})
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-cyan" disabled={loadingTools} onClick={loadBackups}>
                    <ArrowRightLeft size={14} /> Find Backups
                  </button>
                </div>

                {backups.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                    {backups.map((b) => {
                      const eligible = b.person.active && b.free && b.missingCompetencies.length === 0;
                      return (
                        <div
                          key={b.person.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "0.5rem",
                            padding: "0.5rem 0.65rem",
                            borderRadius: "0.6rem",
                            background: "rgba(9, 13, 22, 0.65)",
                          }}
                        >
                          <div>
                            <div style={{ fontSize: "0.8rem", fontWeight: 600 }}>
                              {b.person.name}{" "}
                              {b.person.id === recommendedBackupId && (
                                <span className="badge badge-ok" style={{ marginLeft: "0.3rem" }}>Recommended</span>
                              )}
                            </div>
                            <div style={{ fontSize: "0.71rem", color: "var(--text-secondary)" }}>
                              {b.free ? "Free" : `${b.overlapCount} overlap`} · Load: {b.weeklyLoadCount}/wk
                              {b.missingCompetencies.length > 0 ? ` · Missing: ${b.missingCompetencies.join(", ")}` : ""}
                            </div>
                          </div>
                          {eligible && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: "0.35rem 0.6rem", fontSize: "0.74rem" }}
                              disabled={busyAction !== null}
                              onClick={() => handleProposeSwap(b.person.id)}
                            >
                              Propose Swap
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button type="button" className="btn" disabled={loadingTools} onClick={loadSlots}>
                    <CalendarClock size={14} /> Find Free IST Slots
                  </button>
                  <button
                    type="button"
                    className="btn btn-rose"
                    disabled={busyAction !== null || interview.status === "cancelled"}
                    onClick={handleProposeCancel}
                  >
                    <Trash2 size={14} /> Propose Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-cyan"
                    onClick={() => {
                      onClose();
                      onAskEve(`Check conflicts, panelist RSVPs, and best next step for interview ${interview.id} in IST.`);
                    }}
                  >
                    <Sparkles size={14} /> Ask Eve
                  </button>
                </div>

                {slots.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                    {slots.slice(0, 5).map((slot) => (
                      <div
                        key={slot.start}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "0.5rem",
                          padding: "0.5rem 0.65rem",
                          borderRadius: "0.6rem",
                          background: "rgba(9, 13, 22, 0.65)",
                        }}
                      >
                        <div className="font-mono" style={{ fontSize: "0.74rem" }}>
                          {slot.startIst} → {slot.endIst} IST
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ padding: "0.35rem 0.6rem", fontSize: "0.74rem" }}
                          disabled={busyAction !== null}
                          onClick={() => handleProposeReschedule(slot)}
                        >
                          Propose Move
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
