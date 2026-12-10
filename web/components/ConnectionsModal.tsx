import { AnimatePresence, motion } from "framer-motion";
import { Calendar, CheckCircle2, Cpu, Database, Lock, MessageSquare, ShieldAlert, X } from "lucide-react";
import { useState } from "react";
import { getStoredBearerToken, setStoredBearerToken } from "../api";
import type { IntegrationSummary } from "../types";

interface ConnectionsModalProps {
  open: boolean;
  integrations?: IntegrationSummary;
  onClose: () => void;
  onTokenSaved: () => void;
}

export function ConnectionsModal({
  open,
  integrations,
  onClose,
  onTokenSaved,
}: ConnectionsModalProps) {
  const [tokenInput, setTokenInput] = useState(() => getStoredBearerToken());

  const rows = [
    {
      title: "Persistence Adapter",
      icon: Database,
      value: (integrations?.dbAdapter ?? "sqlite").toUpperCase(),
      ok: integrations?.dbConfigured ?? true,
      detail:
        integrations?.dbAdapter === "mongodb"
          ? integrations.dbConfigured
            ? "Connected via MONGODB_URI"
            : "Set MONGODB_URI in .env"
          : "Local durable SQLite (switchable to MongoDB via DB_ADAPTER=mongodb)",
    },
    {
      title: "Google Calendar",
      icon: Calendar,
      value: (integrations?.calendarMode ?? "mock").toUpperCase(),
      ok: integrations?.calendarConfigured ?? true,
      detail:
        integrations?.calendarMode === "real"
          ? integrations.calendarConfigured
            ? "GOOGLE_CALENDAR_OAUTH_TOKEN configured"
            : "Missing GOOGLE_CALENDAR_OAUTH_TOKEN in .env"
          : "Safe deterministic mock mode (set CALENDAR_MODE=real + OAuth token for live writes)",
    },
    {
      title: "Slack Notifications",
      icon: MessageSquare,
      value: (integrations?.slackMode ?? "mock").toUpperCase(),
      ok: integrations?.slackConfigured ?? true,
      detail:
        integrations?.slackMode === "real"
          ? integrations.slackConfigured
            ? "SLACK_BOT_TOKEN & SLACK_SIGNING_SECRET configured"
            : "Missing SLACK_BOT_TOKEN or SLACK_SIGNING_SECRET"
          : "Captured locally for testing (set SLACK_MODE=real + Slack credentials for live posts)",
    },
    {
      title: "LLM Provider",
      icon: Cpu,
      value: `${(integrations?.llmProvider ?? "groq").toUpperCase()} · ${integrations?.llmModel ?? "openai/gpt-oss-20b"}`,
      ok: integrations?.llmKeyConfigured ?? true,
      detail: integrations?.llmKeyConfigured
        ? "API key ready with TPM pacing & 429 retry-after backoff"
        : "Set GROQ_API_KEY in .env or EVE_MOCK_MODEL=1",
    },
  ];

  return (
    <AnimatePresence>
      {open && (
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
              zIndex: 75,
            }}
          />
          <div
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 80,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "1rem",
              pointerEvents: "none",
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              className="glass-panel"
              style={{
                pointerEvents: "auto",
                width: "min(560px, 100%)",
                maxHeight: "calc(100vh - 2rem)",
                overflowY: "auto",
                borderRadius: "1.05rem",
                padding: "1.25rem",
                display: "flex",
                flexDirection: "column",
                gap: "0.9rem",
              }}
            >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h2 className="font-display" style={{ margin: 0, fontSize: "1.08rem" }}>
                  System Connections & Security Mode
                </h2>
                <p style={{ margin: "0.18rem 0 0", fontSize: "0.77rem", color: "var(--text-secondary)" }}>
                  Live adapter health without exposing secrets
                </p>
              </div>
              <button type="button" className="btn" onClick={onClose} aria-label="Close modal">
                <X size={15} />
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              {rows.map((r) => {
                const Icon = r.icon;
                return (
                  <div key={r.title} className="glass-card" style={{ borderRadius: "0.8rem", padding: "0.75rem 0.9rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 700, fontSize: "0.86rem" }}>
                        <Icon size={15} color="#22d3ee" />
                        {r.title}
                      </div>
                      <span className={`badge ${r.ok ? "badge-ok" : "badge-high"}`}>
                        {r.ok ? <CheckCircle2 size={11} /> : <ShieldAlert size={11} />}
                        {r.value}
                      </span>
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", marginTop: "0.3rem" }}>
                      {r.detail}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="glass-card" style={{ borderRadius: "0.85rem", padding: "0.85rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontWeight: 700, fontSize: "0.84rem" }}>
                  <Lock size={14} color="#f59e0b" />
                  Route Auth ({integrations?.strictAuth ? "Strict Bearer Required" : "Local Dev Admitted"})
                </span>
                <span className={`badge ${integrations?.personaSwitchAllowed === false ? "badge-indigo" : "badge-muted"}`}>
                  {integrations?.personaSwitchAllowed === false ? "Persona Locked" : "Demo Switcher On"}
                </span>
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                When `UI_STRICT_AUTH=1` or `NODE_ENV=production`, requests require your `EVE_HTTP_BEARER_TOKEN`.
              </div>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <input
                  type="password"
                  className="input"
                  placeholder="Optional Bearer Token for strict auth..."
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setStoredBearerToken(tokenInput);
                    onTokenSaved();
                    onClose();
                  }}
                >
                  Save Token
                </button>
              </div>
            </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
