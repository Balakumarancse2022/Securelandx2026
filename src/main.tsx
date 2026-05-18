import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { RootErrorBoundary } from "@/components/root-error-boundary";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error('Missing element #root — check index.html');
}

createRoot(rootEl).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>,
);
