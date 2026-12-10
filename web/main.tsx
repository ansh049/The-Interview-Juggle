import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

interface ErrorBoundaryState {
  error: Error | null;
}

class StudioErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Interview Juggle UI error:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: "100vh", background: "#07090e", color: "#f1f5f9", padding: "2rem", fontFamily: "system-ui, sans-serif" }}>
          <div style={{ maxWidth: 620, margin: "3rem auto", padding: "1.5rem", borderRadius: "1rem", border: "1px solid rgba(244,63,94,0.45)", background: "rgba(19,26,40,0.85)" }}>
            <h2 style={{ margin: "0 0 0.5rem", color: "#fda4af" }}>Something went wrong rendering this view</h2>
            <p style={{ margin: "0 0 1rem", color: "#cbd5e1", fontSize: "0.9rem" }}>
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              style={{ padding: "0.55rem 1rem", borderRadius: "0.6rem", border: "none", background: "#f59e0b", color: "#090c14", fontWeight: 700, cursor: "pointer" }}
            >
              Recover View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <StudioErrorBoundary>
      <App />
    </StudioErrorBoundary>
  </StrictMode>,
);
