import { motion } from "framer-motion";
import {
  ClipboardCheck,
  FileText,
  Info,
  Lock,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { uiApi } from "../api";
import type {
  Assignment,
  Candidate,
  DebriefReport,
  Feedback,
  Interview,
  Person,
  Recommendation,
  Role,
} from "../types";

interface FeedbackDebriefStudioProps {
  callerId: string;
  interviews: Interview[];
  candidatesMap: Map<string, Candidate>;
  rolesMap: Map<string, Role>;
  peopleMap: Map<string, Person>;
  assignmentsByIv: Map<string, Assignment[]>;
  feedbacks: Feedback[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: "ok" | "error" | "info") => void;
  onAskEve: (prompt: string) => void;
  onSwitchCaller: (personId: string) => void;
}

export function FeedbackDebriefStudio({
  callerId,
  interviews,
  candidatesMap,
  rolesMap,
  peopleMap,
  assignmentsByIv,
  feedbacks,
  onRefresh,
  onToast,
  onAskEve,
  onSwitchCaller,
}: FeedbackDebriefStudioProps) {
  const [selectedIvId, setSelectedIvId] = useState<string>(() => {
    const completed = interviews.find((i) => i.status === "completed");
    return completed?.id ?? interviews[0]?.id ?? "";
  });

  const selectedInterview = useMemo(
    () => interviews.find((i) => i.id === selectedIvId) ?? interviews[0],
    [interviews, selectedIvId],
  );

  useEffect(() => {
    if (selectedInterview && selectedInterview.id !== selectedIvId) {
      setSelectedIvId(selectedInterview.id);
    }
  }, [selectedInterview, selectedIvId]);

  const role = selectedInterview ? rolesMap.get(selectedInterview.roleId) : undefined;
  const ivAssignments = selectedInterview ? assignmentsByIv.get(selectedInterview.id) ?? [] : [];
  const ivFeedbacks = useMemo(
    () => (selectedInterview ? feedbacks.filter((f) => f.interviewId === selectedInterview.id) : []),
    [feedbacks, selectedInterview],
  );

  const [panelistId, setPanelistId] = useState<string>("");
  const [rawText, setRawText] = useState(
    "Strong system architecture decomposition with clear trade-off analysis.",
  );
  const [recommendation, setRecommendation] = useState<Recommendation>("yes");
  const [strengthsText, setStrengthsText] = useState(
    "Clear back-of-the-envelope capacity estimates; proactive edge-case handling",
  );
  const [concernsText, setConcernsText] = useState(
    "Limited hands-on experience with multi-region active-active failover",
  );
  const [scores, setScores] = useState<Record<string, { score: 1 | 2 | 3 | 4; evidence: string }>>(
    {},
  );
  const [confirmSubmit, setConfirmSubmit] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [validationQuestions, setValidationQuestions] = useState<string[]>([]);

  const [debrief, setDebrief] = useState<DebriefReport | null>(null);
  const [debriefLoading, setDebriefLoading] = useState(false);
  const [debriefError, setDebriefError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedInterview) return;
    const callerIsAssigned = ivAssignments.some((a) => a.personId === callerId);
    setPanelistId(callerIsAssigned ? callerId : (ivAssignments[0]?.personId ?? ""));
    setDebrief(null);
    setDebriefError(null);
    setValidationQuestions([]);
  }, [selectedInterview?.id, callerId]);

  useEffect(() => {
    if (!role) return;
    const next: Record<string, { score: 1 | 2 | 3 | 4; evidence: string }> = {};
    for (const c of role.competencies) {
      next[c.id] = {
        score: 3,
        evidence: `Demonstrated solid command of ${c.name} with specific examples during Q&A.`,
      };
    }
    setScores(next);
  }, [role?.id]);

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedInterview || !role) return;
    setSubmitting(true);
    setValidationQuestions([]);
    try {
      const ratings = role.competencies
        .filter((c) => (scores[c.id]?.evidence ?? "").trim().length > 0)
        .map((c) => ({
          competencyId: c.id,
          score: scores[c.id]?.score ?? 3,
          evidence: scores[c.id]!.evidence.trim(),
        }));
      const res = await uiApi.submitFeedback(callerId, {
        interviewId: selectedInterview.id,
        panelistId: panelistId || undefined,
        rawText,
        ratings,
        strengths: strengthsText
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean),
        concerns: concernsText
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean),
        recommendation,
        confirm: confirmSubmit,
      });
      const questions = res.validation?.targetedQuestions ?? [];
      const isComplete = res.validation?.status === "complete";
      setValidationQuestions(questions);
      onToast(
        isComplete
          ? `Feedback saved as COMPLETE for ${selectedInterview.id}`
          : `Feedback needs detail (${questions.length} coaching prompts)`,
        isComplete ? "ok" : "info",
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to submit feedback", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBuildDebrief() {
    if (!selectedInterview) return;
    setDebriefLoading(true);
    setDebriefError(null);
    try {
      const res = await uiApi.buildDebrief(callerId, selectedInterview.id);
      setDebrief(res.report);
      onToast(`Generated source-cited debrief for ${selectedInterview.id}`, "ok");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to build debrief";
      setDebriefError(msg);
      onToast(msg, "error");
    } finally {
      setDebriefLoading(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <div
        className="glass-panel"
        style={{
          borderRadius: "1rem",
          padding: "1rem 1.15rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.8rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <ClipboardCheck size={19} color="#10b981" />
          <div>
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Feedback Rubric & Source-Cited Debrief Studio
            </h2>
            <p style={{ margin: "0.14rem 0 0", fontSize: "0.77rem", color: "var(--text-secondary)" }}>
              Prevents groupthink with blinded peer feedback, coaches vague notes, and cites exact panelist quotes
            </p>
          </div>
        </div>

        <select
          className="select"
          style={{ width: "auto", minWidth: "300px" }}
          value={selectedInterview?.id ?? ""}
          onChange={(e) => setSelectedIvId(e.target.value)}
        >
          {interviews.map((iv) => {
            const cand = candidatesMap.get(iv.candidateId)?.name ?? iv.candidateId;
            return (
              <option key={iv.id} value={iv.id}>
                {cand} · {iv.round} ({iv.id}, {iv.status})
              </option>
            );
          })}
        </select>
      </div>

      <div className="two-col-grid">
        {/* Left: Submitted Feedback + Interactive Submission */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.05rem" }}>
            <h3 className="font-display" style={{ margin: "0 0 0.35rem", fontSize: "0.96rem" }}>
              Panelist Feedback Cards ({ivFeedbacks.length})
            </h3>
            <p style={{ margin: "0 0 0.75rem", fontSize: "0.75rem", color: "var(--text-secondary)", display: "flex", alignItems: "center", gap: "0.35rem" }}>
              <Info size={13} color="#22d3ee" />
              Switch persona in the header to test how panelists see peer scores masked until they submit & confirm their own.
            </p>

            {ivFeedbacks.length === 0 ? (
              <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                No feedback entries recorded yet for {selectedInterview?.id}.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                {ivFeedbacks.map((fb) => {
                  const p = peopleMap.get(fb.panelistId);
                  return (
                    <motion.div
                      key={fb.id}
                      layout
                      className="glass-card"
                      style={{ borderRadius: "0.8rem", padding: "0.85rem" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                        <span style={{ fontWeight: 700, fontSize: "0.86rem" }}>
                          {p?.name ?? fb.panelistId}
                        </span>
                        <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                          {fb.redacted && (
                            <span className="badge badge-muted">
                              <Lock size={11} /> Peer Blinded
                            </span>
                          )}
                          <span
                            className={`badge ${
                              fb.status === "complete"
                                ? "badge-ok"
                                : fb.status === "needs_detail"
                                  ? "badge-medium"
                                  : "badge-high"
                            }`}
                          >
                            {fb.status.replace(/_/g, " ")}
                          </span>
                          {fb.recommendation && (
                            <span className="badge badge-indigo">
                              {fb.recommendation.replace(/_/g, " ")}
                            </span>
                          )}
                        </div>
                      </div>
                      <p
                        style={{
                          margin: "0.45rem 0 0",
                          fontSize: "0.81rem",
                          color: fb.redacted ? "var(--text-muted)" : "var(--text-secondary)",
                          fontStyle: fb.redacted ? "italic" : "normal",
                          lineHeight: 1.45,
                        }}
                      >
                        {fb.rawText}
                      </p>
                      {!fb.redacted && fb.ratings.length > 0 && (
                        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.55rem" }}>
                          {fb.ratings.map((r) => {
                            const compName = role?.competencies.find((c) => c.id === r.competencyId)?.name ?? r.competencyId;
                            return (
                              <span key={r.competencyId} className="badge badge-info">
                                {compName}: <strong>{r.score}/4</strong>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {fb.status === "needs_detail" && selectedInterview && (
                        <div style={{ marginTop: "0.55rem" }}>
                          <button
                            type="button"
                            className="btn btn-cyan"
                            onClick={() =>
                              onAskEve(
                                `Coach panelist ${fb.panelistId} on their incomplete feedback for ${selectedInterview.id}: "${fb.rawText}". Ask at most 2 targeted follow-up questions.`,
                              )
                            }
                          >
                            <Sparkles size={13} /> Coach Vague Notes with Eve AI
                          </button>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmitFeedback}
            className="glass-panel"
            style={{ borderRadius: "1rem", padding: "1.05rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <h3 className="font-display" style={{ margin: 0, fontSize: "0.95rem" }}>
                Submit / Update Rubric Feedback
              </h3>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setRawText("Seemed good, 7/10");
                  setStrengthsText("");
                  setConcernsText("");
                  if (role) {
                    const cleared: Record<string, { score: 1 | 2 | 3 | 4; evidence: string }> = {};
                    for (const c of role.competencies) {
                      cleared[c.id] = { score: 3, evidence: "good" };
                    }
                    setScores(cleared);
                  }
                  setConfirmSubmit(false);
                }}
              >
                Try Vague Example ("Seemed good, 7/10")
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
              <div>
                <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                  Panelist
                </label>
                <select className="select" value={panelistId} onChange={(e) => setPanelistId(e.target.value)}>
                  {ivAssignments.map((a) => (
                    <option key={a.personId} value={a.personId}>
                      {peopleMap.get(a.personId)?.name ?? a.personId}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                  Recommendation
                </label>
                <select
                  className="select"
                  value={recommendation}
                  onChange={(e) => setRecommendation(e.target.value as Recommendation)}
                >
                  <option value="strong_yes">Strong Yes</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                  <option value="strong_no">Strong No</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                Overall Observation
              </label>
              <textarea
                className="textarea"
                rows={2}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
            </div>

            {role && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {role.competencies.map((c) => (
                  <div
                    key={c.id}
                    className="glass-card"
                    style={{ borderRadius: "0.7rem", padding: "0.6rem 0.75rem" }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                      <div>
                        <span style={{ fontSize: "0.81rem", fontWeight: 600 }}>{c.name}</span>
                        <div style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>{c.description}</div>
                      </div>
                      <select
                        className="select"
                        style={{ width: "90px", padding: "0.3rem 0.45rem" }}
                        value={scores[c.id]?.score ?? 3}
                        onChange={(e) =>
                          setScores((prev) => ({
                            ...prev,
                            [c.id]: {
                              score: Number(e.target.value) as 1 | 2 | 3 | 4,
                              evidence: prev[c.id]?.evidence ?? "",
                            },
                          }))
                        }
                      >
                        <option value={1}>1 / 4</option>
                        <option value={2}>2 / 4</option>
                        <option value={3}>3 / 4</option>
                        <option value={4}>4 / 4</option>
                      </select>
                    </div>
                    <input
                      className="input"
                      style={{ marginTop: "0.45rem", fontSize: "0.77rem" }}
                      value={scores[c.id]?.evidence ?? ""}
                      onChange={(e) =>
                        setScores((prev) => ({
                          ...prev,
                          [c.id]: {
                            score: prev[c.id]?.score ?? 3,
                            evidence: e.target.value,
                          },
                        }))
                      }
                      placeholder="Specific behavioral or technical evidence..."
                    />
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
              <div>
                <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                  Strengths (semicolon `;` separated)
                </label>
                <input className="input" value={strengthsText} onChange={(e) => setStrengthsText(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                  Concerns (semicolon `;` separated)
                </label>
                <input className="input" value={concernsText} onChange={(e) => setConcernsText(e.target.value)} />
              </div>
            </div>

            {panelistId && callerId !== panelistId && (
              <div
                className="glass-card"
                style={{
                  borderRadius: "0.75rem",
                  padding: "0.68rem 0.8rem",
                  borderColor: "rgba(34,211,238,0.4)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.65rem",
                  flexWrap: "wrap",
                  fontSize: "0.77rem",
                }}
              >
                <span style={{ color: "var(--text-secondary)" }}>
                  Only <strong>{peopleMap.get(panelistId)?.name ?? panelistId}</strong> can submit their own rubric (strict RBAC authorship).
                </span>
                <button
                  type="button"
                  className="btn btn-cyan"
                  style={{ padding: "0.34rem 0.65rem", fontSize: "0.73rem" }}
                  onClick={() => onSwitchCaller(panelistId)}
                >
                  Switch Persona to {peopleMap.get(panelistId)?.name ?? panelistId}
                </button>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.8rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={confirmSubmit}
                  onChange={(e) => setConfirmSubmit(e.target.checked)}
                />
                Confirm submission & unlock peer visibility
              </label>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || !panelistId || callerId !== panelistId}
              >
                <Send size={14} />
                {submitting ? "Submitting..." : "Submit Feedback"}
              </button>
            </div>

            {validationQuestions.length > 0 && (
              <div className="glass-card" style={{ borderRadius: "0.75rem", padding: "0.75rem", borderColor: "rgba(245,158,11,0.45)" }}>
                <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#fcd34d" }}>
                  Coaching Follow-ups Needed:
                </div>
                <ul style={{ margin: "0.35rem 0 0", paddingLeft: "1.1rem", fontSize: "0.78rem" }}>
                  {validationQuestions.map((q, idx) => (
                    <li key={idx}>{q}</li>
                  ))}
                </ul>
              </div>
            )}
          </form>
        </div>

        {/* Right: Source-Cited Debrief Synthesis */}
        <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.85rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
              <FileText size={18} color="#818cf8" />
              <div>
                <h3 className="font-display" style={{ margin: 0, fontSize: "0.98rem" }}>
                  Source-Cited Debrief Packet
                </h3>
                <div style={{ fontSize: "0.73rem", color: "var(--text-secondary)" }}>
                  Neutral synthesis — never ranks or auto-hires candidates
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-cyan"
              disabled={debriefLoading || !selectedInterview}
              onClick={handleBuildDebrief}
            >
              <Sparkles size={14} />
              {debriefLoading ? "Synthesizing..." : "Build Debrief"}
            </button>
          </div>

          {debriefError && (
            <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem", borderColor: "var(--tone-rose-border)", fontSize: "0.83rem", color: "var(--tone-rose-text)", marginBottom: "0.8rem" }}>
              {debriefError}
            </div>
          )}

          {!debrief ? (
            <div className="glass-card" style={{ borderRadius: "0.85rem", padding: "1.35rem", color: "var(--text-secondary)", fontSize: "0.84rem", lineHeight: 1.55 }}>
              Select a completed interview (such as <strong>Karan Malhotra · Deep Technical (int-08)</strong>) and click{" "}
              <strong>Build Debrief</strong> to visualize competency averages, direct panelist citations, agreements/disagreements, strengths, and concerns side by side.
            </div>
          ) : (() => {
            const views = debrief.panelistViews ?? [];
            const missing = debrief.missingFeedback ?? [];
            const needsDetail = debrief.needsDetailFeedback ?? [];
            const totalExpected = views.length + missing.length + needsDetail.length;

            const recCounts: Record<string, number> = {};
            for (const v of views) {
              if (v.recommendation) {
                recCounts[v.recommendation] = (recCounts[v.recommendation] ?? 0) + 1;
              }
            }

            const compBuckets = new Map<
              string,
              {
                competencyId: string;
                competencyName: string;
                entries: Array<{ panelistId: string; panelistName: string; feedbackId: string; score: number; evidence: string }>;
              }
            >();
            for (const v of views) {
              for (const r of v.ratings ?? []) {
                const existing = compBuckets.get(r.competencyId) ?? {
                  competencyId: r.competencyId,
                  competencyName: r.competencyName,
                  entries: [],
                };
                existing.entries.push({
                  panelistId: v.panelistId,
                  panelistName: v.panelistName,
                  feedbackId: v.feedbackId,
                  score: r.score,
                  evidence: r.evidence,
                });
                compBuckets.set(r.competencyId, existing);
              }
            }
            const competencyMatrix = Array.from(compBuckets.values());

            const citedStrengths = views.flatMap((v) =>
              (v.strengths ?? []).map((text) => ({ panelistName: v.panelistName, feedbackId: v.feedbackId, text })),
            );
            const citedConcerns = views.flatMap((v) =>
              (v.concerns ?? []).map((text) => ({ panelistName: v.panelistName, feedbackId: v.feedbackId, text })),
            );

            return (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}
              >
                <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                    <div>
                      <div className="font-display" style={{ fontWeight: 700, fontSize: "0.98rem" }}>
                        {debrief.candidateName} · {debrief.roleTitle}
                      </div>
                      <div className="font-mono" style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
                        {debrief.interviewId} · {debrief.round} · {debrief.scheduledIst}
                      </div>
                    </div>
                    <span className={`badge ${missing.length === 0 && needsDetail.length === 0 && views.length > 0 ? "badge-ok" : "badge-medium"}`}>
                      {views.length}/{totalExpected || views.length} complete rubrics
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
                    {Object.entries(recCounts).map(([rec, count]) => (
                      <span key={rec} className="badge badge-indigo">
                        {rec.replace(/_/g, " ")}: {count}
                      </span>
                    ))}
                    {debrief.excludedFlaggedCount > 0 && (
                      <span className="badge badge-muted">
                        Protected remarks redacted: {debrief.excludedFlaggedCount}
                      </span>
                    )}
                  </div>
                </div>

                {debrief.insufficientEvidenceNote && (
                  <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.8rem", borderColor: "var(--tone-amber-border)", fontSize: "0.82rem", color: "var(--tone-amber-text)" }}>
                    <strong>Heads up:</strong> {debrief.insufficientEvidenceNote}
                    {missing.length > 0 && (
                      <div style={{ marginTop: "0.25rem", color: "var(--text-secondary)" }}>
                        Missing feedback: {missing.map((m) => m.panelistName).join(", ")}
                      </div>
                    )}
                    {needsDetail.length > 0 && (
                      <div style={{ marginTop: "0.25rem", color: "var(--text-secondary)" }}>
                        Needs coaching detail: {needsDetail.map((m) => m.panelistName).join(", ")}
                      </div>
                    )}
                  </div>
                )}

                {((debrief.agreements?.length ?? 0) > 0 || (debrief.disagreements?.length ?? 0) > 0) && (
                  <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                    <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--tone-cyan-text)" }}>
                      Source-Cited Alignment & Divergences
                    </div>
                    {(debrief.agreements ?? []).map((a, idx) => (
                      <div key={`ag-${idx}`} style={{ fontSize: "0.82rem", color: "var(--tone-emerald-text)", fontWeight: 500 }}>
                        • {a.text}{" "}
                        <span className="font-mono" style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>
                          [{a.sourceFeedbackIds.join(", ")}]
                        </span>
                      </div>
                    ))}
                    {(debrief.disagreements ?? []).map((d, idx) => (
                      <div key={`dis-${idx}`} style={{ fontSize: "0.82rem", color: "var(--tone-amber-text)", fontWeight: 500 }}>
                        • {d.text}{" "}
                        <span className="font-mono" style={{ fontSize: "0.71rem", color: "var(--text-muted)" }}>
                          [{d.sourceFeedbackIds.join(", ")}]
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {competencyMatrix.map((row) => {
                  const avg =
                    row.entries.length > 0
                      ? row.entries.reduce((sum, e) => sum + e.score, 0) / row.entries.length
                      : null;
                  const pct = avg !== null ? (avg / 4) * 100 : 0;
                  return (
                    <div key={row.competencyId} className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontWeight: 700, fontSize: "0.85rem" }}>{row.competencyName}</span>
                        <span className="badge badge-info font-mono">
                          Avg {avg !== null ? avg.toFixed(1) : "N/A"} / 4
                        </span>
                      </div>
                      <div style={{ height: 6, borderRadius: 999, background: "rgba(148,163,184,0.16)", marginTop: "0.45rem", overflow: "hidden" }}>
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.55, ease: "easeOut" }}
                          style={{
                            height: "100%",
                            borderRadius: 999,
                            background: "linear-gradient(90deg, #4f46e5, #0d9488)",
                          }}
                        />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginTop: "0.6rem" }}>
                        {row.entries.map((e) => (
                          <div key={`${e.panelistId}-${e.feedbackId}`} style={{ fontSize: "0.81rem", color: "var(--text-secondary)", borderLeft: "3px solid var(--brand-primary)", paddingLeft: "0.65rem" }}>
                            <strong style={{ color: "var(--text-primary)" }}>{e.panelistName} ({e.score}/4):</strong> "{e.evidence}"{" "}
                            <span className="font-mono" style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                              [{e.feedbackId}]
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {(citedStrengths.length > 0 || citedConcerns.length > 0) && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
                    <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.75rem", borderColor: "var(--tone-emerald-border)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8rem", fontWeight: 700, color: "var(--tone-emerald-text)", marginBottom: "0.4rem" }}>
                        <ThumbsUp size={13} /> Cited Strengths
                      </div>
                      {citedStrengths.length === 0 ? (
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>None recorded.</div>
                      ) : (
                        citedStrengths.map((s, i) => (
                          <div key={i} style={{ fontSize: "0.79rem", color: "var(--text-secondary)", marginBottom: "0.3rem" }}>
                            <strong style={{ color: "var(--text-primary)" }}>{s.panelistName}:</strong> {s.text}
                          </div>
                        ))
                      )}
                    </div>
                    <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.75rem", borderColor: "var(--tone-amber-border)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8rem", fontWeight: 700, color: "var(--tone-amber-text)", marginBottom: "0.4rem" }}>
                        <ThumbsDown size={13} /> Cited Concerns
                      </div>
                      {citedConcerns.length === 0 ? (
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>None recorded.</div>
                      ) : (
                        citedConcerns.map((c, i) => (
                          <div key={i} style={{ fontSize: "0.79rem", color: "var(--text-secondary)", marginBottom: "0.3rem" }}>
                            <strong style={{ color: "var(--text-primary)" }}>{c.panelistName}:</strong> {c.text}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem", borderColor: "var(--tone-indigo-border)" }}>
                  <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--tone-indigo-text)" }}>Human Decision Boundary</div>
                  <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                    All claims above cite verified feedback IDs without auto-ranking candidates or generating an automated hire/no-hire verdict.
                  </div>
                </div>
              </motion.div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
