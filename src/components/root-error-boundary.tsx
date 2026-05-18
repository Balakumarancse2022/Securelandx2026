import { Component, type ErrorInfo, type ReactNode } from "react";

type State = { error: Error | null };

export class RootErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: "100vh",
            padding: 24,
            fontFamily: '"Poppins", system-ui, sans-serif',
            background: "#0f1419",
            color: "#e8eaed",
          }}
        >
          <h1 style={{ fontSize: "1.25rem", marginBottom: 12 }}>SecureLandX failed to load the UI</h1>
          <p style={{ opacity: 0.85, marginBottom: 16 }}>
            Open the browser developer console (F12) for the full stack. Common causes: blocked script (404 / wrong deploy
            path), or an extension blocking the app.
          </p>
          <pre
            style={{
              padding: 12,
              borderRadius: 8,
              background: "#1a1f26",
              color: "#f87171",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontSize: 13,
            }}
          >
            {String(this.state.error)}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}
