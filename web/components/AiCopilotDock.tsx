import { AnimatePresence, motion } from "framer-motion";
import { activeTurn, openInteractions } from "eve/events";
import { useEveAgent } from "eve/react";
import {
  Bot,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getStoredBearerToken } from "../api";
import { AssistantMarkdown } from "./AssistantMarkdown";

interface AiCopilotDockProps {
  open: boolean;
  callerId: string;
  queuedPrompt: string | null;
  onConsumeQueuedPrompt: () => void;
  onClose: () => void;
  onAgentTurnComplete: () => void;
}

const QUICK_PROMPTS = [
  "Show today's at-risk interviews in Asia/Kolkata.",
  "Check int-02 declined panelist and propose a backup swap.",
  "Summarize weekly schedule metrics and pending approvals.",
  "Build a source-cited debrief for int-08.",
];

export function AiCopilotDock({
  open,
  callerId,
  queuedPrompt,
  onConsumeQueuedPrompt,
  onClose,
  onAgentTurnComplete,
}: AiCopilotDockProps) {
  const agent = useEveAgent({
    followAgents: true,
    prepareSend: (turn) => ({
      ...turn,
      clientContext: {
        timezone: "Asia/Kolkata",
        callerId,
      },
    }),
    headers: () => {
      const token = getStoredBearerToken();
      return {
        "x-caller-id": callerId,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      };
    },
    onFinish: () => {
      onAgentTurnComplete();
    },
  });

  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && queuedPrompt && agent.status !== "resuming") {
      const prompt = queuedPrompt;
      onConsumeQueuedPrompt();
      void agent.send(prompt);
    }
  }, [open, queuedPrompt, agent.status]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [agent.messages, open]);

  const isRunning = activeTurn(agent.view) !== undefined || agent.status === "busy";
  const pendingInteractions = openInteractions(agent.view).filter(
    (item) => item.request.kind !== "sign-in" && item.answer === undefined,
  );

  function submitText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || agent.status === "resuming") return;
    setInput("");
    void agent.send(trimmed);
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          className="glass-panel"
          style={{
            position: "fixed",
            right: "1.25rem",
            bottom: "1.25rem",
            width: "min(450px, calc(100vw - 2rem))",
            height: "min(670px, calc(100vh - 5rem))",
            zIndex: 70,
            borderRadius: "1.1rem",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            borderColor: "rgba(34, 211, 238, 0.35)",
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: "0.85rem 1rem",
              borderBottom: "1px solid var(--border-subtle)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              background: "var(--bg-subtle)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: "0.7rem",
                  background: "linear-gradient(135deg, #4f46e5, #0d9488)",
                  display: "grid",
                  placeItems: "center",
                  color: "#ffffff",
                }}
              >
                <Bot size={17} />
              </div>
              <div>
                <div className="font-display" style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                  Eve Coordinator Copilot
                </div>
                <div style={{ fontSize: "0.73rem", color: isRunning ? "var(--brand-primary)" : "var(--text-secondary)", fontWeight: isRunning ? 600 : 400 }}>
                  {isRunning ? "Thinking & running tools..." : "Groq openai/gpt-oss-20b · Ready"}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: "0.35rem" }}>
              <button
                type="button"
                className="btn"
                style={{ padding: "0.42rem" }}
                title="New session"
                onClick={() => agent.newSession()}
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                className="btn"
                style={{ padding: "0.42rem" }}
                title="Close"
                onClick={onClose}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div style={{ flex: 1, overflowY: "auto", padding: "0.9rem", display: "flex", flexDirection: "column", gap: "0.7rem" }}>
            {agent.messages.length === 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                  Ask the live Eve agent to triage conflicts, propose swaps/reschedules, coach vague feedback, or synthesize debriefs.
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", marginTop: "0.25rem" }}>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="glass-card"
                      onClick={() => submitText(q)}
                      style={{
                        textAlign: "left",
                        borderRadius: "0.7rem",
                        padding: "0.55rem 0.72rem",
                        fontSize: "0.78rem",
                        color: "var(--text-primary)",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.45rem",
                      }}
                    >
                      <Sparkles size={13} color="#f59e0b" />
                      <span>{q}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {agent.messages.map((m) => (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "stretch",
                  maxWidth: m.role === "user" ? "88%" : "100%",
                  borderRadius: "0.85rem",
                  padding: "0.72rem 0.9rem",
                  background:
                    m.role === "user"
                      ? "var(--tone-indigo-bg)"
                      : "var(--bg-card)",
                  border: `1px solid ${m.role === "user" ? "var(--tone-indigo-border)" : "var(--border-subtle)"}`,
                  color: "var(--text-primary)",
                  fontSize: "0.84rem",
                  lineHeight: 1.55,
                }}
              >
                <div className="font-mono" style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginBottom: "0.25rem" }}>
                  {m.role.toUpperCase()}
                </div>

                {m.parts.map((part, idx) => {
                  if (part.type === "text") {
                    return (
                      <div key={part.id ?? idx}>
                        {m.role === "assistant" ? (
                          <AssistantMarkdown text={part.text} />
                        ) : (
                          <div style={{ whiteSpace: "pre-wrap" }}>{part.text}</div>
                        )}
                      </div>
                    );
                  }
                  if (part.type === "tool") {
                    return (
                      <div
                        key={part.callId}
                        className="sub-card"
                        style={{
                          margin: "0.35rem 0",
                          padding: "0.42rem 0.6rem",
                          fontSize: "0.74rem",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "0.5rem",
                        }}
                      >
                        <span className="font-mono" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                          <Wrench size={12} color="var(--brand-primary)" />
                          {part.label || part.name}
                        </span>
                        <span
                          className={`badge ${
                            part.state === "completed"
                              ? "badge-ok"
                              : part.state === "failed" || part.state === "rejected"
                                ? "badge-high"
                                : "badge-info"
                          }`}
                          style={{ fontSize: "0.66rem" }}
                        >
                          {part.state}
                        </span>
                      </div>
                    );
                  }
                  return null;
                })}
              </motion.div>
            ))}

            {pendingInteractions.map(({ interactionId, request }) => (
              <div
                key={interactionId}
                className="glass-card"
                style={{ borderRadius: "0.8rem", padding: "0.75rem", borderColor: "rgba(245,158,11,0.5)" }}
              >
                <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "#fcd34d" }}>
                  {request.kind === "approval" ? "Approval Requested" : "Question"}
                </div>
                <p style={{ margin: "0.3rem 0 0.55rem", fontSize: "0.8rem" }}>{request.prompt}</p>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  {request.options?.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void agent.respond([{ interactionId, optionId: opt.id }])}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {agent.error && (
              <div className="badge badge-high" style={{ whiteSpace: "normal", borderRadius: "0.65rem", padding: "0.55rem" }}>
                {agent.error.message}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitText(input);
            }}
            style={{
              padding: "0.75rem",
              borderTop: "1px solid var(--border-subtle)",
              background: "var(--bg-subtle)",
              display: "flex",
              gap: "0.5rem",
            }}
          >
            <input
              className="input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Eve about conflicts, swaps, debriefs..."
              disabled={agent.status === "resuming"}
            />
            {isRunning ? (
              <button type="button" className="btn btn-rose" onClick={() => void agent.cancel()}>
                <Square size={14} />
              </button>
            ) : (
              <button
                type="submit"
                className="btn btn-primary"
                disabled={agent.status === "resuming" || !input.trim()}
              >
                {agent.status === "resuming" ? <Loader2 size={14} /> : <Send size={14} />}
              </button>
            )}
          </form>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
