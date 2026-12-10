import { motion } from "framer-motion";
import {
  ClipboardCheck,
  FileText,
  Lock,
  Send,
  Sparkles,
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
  const [rawText, setRawText] = useState("Strong system architecture decomposition with clear trade-off analysis.");
  const [recommendation, setRecommendation] = useState<Recommendation>("yes");
  const [strengthsText, setStrengthsText] = useState("Clear back-of-the-envelope capacity estimates; proactive edge-case handling");
  const [concernsText, setConcernsText] = useState("Limited hands-on experience with multi-region active-active failover");
  const [scores, setScores] = useState<Record<string, { score: 1 | 2 | 3 | 4; evidence: string }>>({});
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
      const ratings = role.competencies.map((c) => ({
        competencyId: c.id,
        score: scores[c.id]?.score ?? 3,
        evidence: scores[c.id]?.evidence.trim() || "Observed during technical round.",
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
      setValidationQuestions(res.validation.questions);
      onToast(
        res.validation.complete
          ? `Feedback saved as COMPLETE for ${selectedInterview.id}`
          : `Feedback needs detail (${res.validation.questions.length} coaching prompts)`,
        res.validation.complete ? "ok" : "info",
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
          padding: "0.95rem 1.15rem",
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
            <h2 className="font-display" style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
              Feedback Rubric & Source-Cited Debrief Studio
            </h2>
            <p style={{ margin: "0.14rem 0 0", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
              Enforces early-feedback blinders, anti-vague coaching validation, and neutral debrief synthesis
            </p>
          </div>
        </div>

        <select
          className="select"
          style={{ width: "auto", minWidth: "290px" }}
          value={selectedInterview?.id ?? ""}
          onChange={(e) => setSelectedIvId(e.target.value)}
        >
          {interviews.map((iv) => {
            const cand = candidatesMap.get(iv.candidateId)?.name ?? iv.candidateId;
            return (
              <option key={iv.id} value={iv.id}>
                {iv.id} · {cand} ({iv.status})
              </option>
            );
          })}
        </select>
      </div>

      <div className="two-col-grid">
        {/* Left: Submitted Feedback + Interactive Submission */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div className="glass-panel" style={{ borderRadius: "1rem", padding: "1.05rem" }}>
            <h3 className="font-display" style={{ margin: "0 0 0.75rem", fontSize: "0.95rem" }}>
              Panelist Feedback Status ({ivFeedbacks.length})
            </h3>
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
                      style={{ borderRadius: "0.8rem", padding: "0.8rem" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                        <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                          {p?.name ?? fb.panelistId}
                        </span>
                        <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                          {fb.redacted && (
                            <span className="badge badge-muted">
                              <Lock size={11} /> Blinded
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
                            {fb.status}
                          </span>
                          {fb.recommendation && (
                            <span className="badge badge-indigo">{fb.recommendation}</span>
                          )}
                        </div>
                      </div>
                      <p
                        style={{
                          margin: "0.45rem 0 0",
                          fontSize: "0.8rem",
                          color: fb.redacted ? "var(--text-muted)" : "var(--text-secondary)",
                          fontStyle: fb.redacted ? "italic" : "normal",
                        }}
                      >
                        {fb.rawText}
                      </p>
                      {!fb.redacted && fb.ratings.length > 0 && (
                        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.55rem" }}>
                          {fb.ratings.map((r) => (
                            <span key={r.competencyId} className="badge badge-info font-mono">
                              {r.competencyId}: {r.score}/4
                            </span>
                          ))}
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
                            <Sparkles size={13} /> Coach with AI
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
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 className="font-display" style={{ margin: 0, fontSize: "0.95rem" }}>
                Submit / Update Structured Feedback
              </h3>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setRawText("Seemed good, 7/10");
                  setConfirmSubmit(false);
                }}
              >
                Test Vague Input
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
                      {peopleMap.get(a.personId)?.name ?? a.personId} ({a.personId})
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
                  <option value="strong_yes">strong_yes</option>
                  <option value="yes">yes</option>
                  <option value="no">no</option>
                  <option value="strong_no">strong_no</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                Summary Notes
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
                      <span style={{ fontSize: "0.8rem", fontWeight: 600 }}>{c.name}</span>
                      <select
                        className="select"
                        style={{ width: "86px", padding: "0.3rem 0.45rem" }}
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
                      style={{ marginTop: "0.4rem", fontSize: "0.77rem" }}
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
                      placeholder="Specific behavioral/technical evidence..."
                    />
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem" }}>
              <div>
                <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                  Strengths (`;` separated)
                </label>
                <input className="input" value={strengthsText} onChange={(e) => setStrengthsText(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginBottom: "0.25rem" }}>
                  Concerns (`;` separated)
                </label>
                <input className="input" value={concernsText} onChange={(e) => setConcernsText(e.target.value)} />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.8rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={confirmSubmit}
                  onChange={(e) => setConfirmSubmit(e.target.checked)}
                />
                Confirm & unlock peer visibility
              </label>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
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
              <h3 className="font-display" style={{ margin: 0, fontSize: "0.98rem" }}>
                Source-Cited Debrief Packet
              </h3>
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
            <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem", borderColor: "rgba(244,63,94,0.4)", fontSize: "0.82rem", color: "#fda4af", marginBottom: "0.8rem" }}>
              {debriefError}
            </div>
          )}

          {!debrief ? (
            <div className="glass-card" style={{ borderRadius: "0.85rem", padding: "1.35rem", color: "var(--text-secondary)", fontSize: "0.84rem", lineHeight: 1.55 }}>
              Select a completed or feedback-populated interview (for example <strong>int-08</strong> or <strong>int-01</strong> after submitting panelist feedback) and click <strong>Build Debrief</strong> to generate a competency matrix with direct panelist citations and zero automated hiring rankings.
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}
            >
              <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.85rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                  <div>
                    <div className="font-display" style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                      {debrief.candidateName} · {debrief.roleTitle}
                    </div>
                    <div className="font-mono" style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
                      {debrief.interviewId} · {debrief.round} · {debrief.generatedAtIst}
                    </div>
                  </div>
                  <span className="badge badge-ok">
                    {debrief.completeness.submittedCount}/{debrief.completeness.expectedCount} submitted
                  </span>
                </div>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
                  {Object.entries(debrief.recommendationDistribution).map(([rec, count]) => (
                    <span key={rec} className="badge badge-indigo">
                      {rec}: {count}
                    </span>
                  ))}
                </div>
              </div>

              {debrief.competencyMatrix.map((row) => (
                <div key={row.competencyId} className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.8rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontWeight: 700, fontSize: "0.84rem" }}>{row.competencyName}</span>
                    <span className="badge badge-info font-mono">
                      Avg: {row.averageScore !== null ? row.averageScore.toFixed(1) : "N/A"} / 4
                    </span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginTop: "0.55rem" }}>
                    {row.entries.map((e) => (
                      <div key={e.panelistId} style={{ fontSize: "0.78rem", color: "var(--text-secondary)", borderLeft: "2px solid rgba(34,211,238,0.4)", paddingLeft: "0.55rem" }}>
                        <strong style={{ color: "var(--text-primary)" }}>{e.panelistName} ({e.score}/4):</strong> "{e.evidence}"
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              <div className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.8rem", borderColor: "rgba(129,140,248,0.35)" }}>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#c7d2fe" }}>Decision Boundary</div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                  {debrief.decisionNote}
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
