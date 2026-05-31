/**
 * Flask API base for `axios.get(\`${getApiBase()}/buyer/...\`)` etc.
 *
 * - **`VITE_API_URL`** in `.env` wins (set full origin, e.g. `http://127.0.0.1:5000` or `https://api.example.com`).
 * - **`vite dev`**: defaults to **`/api`** so the dev-server proxy forwards to Flask on port 5000 (see `vite.config.ts`).
 * - **Production** (static build, `npm run build`): uses **`http(s)://<current host>:5000`** unless `VITE_API_URL` is set.
 *   If the UI is served over **HTTPS**, calling `http://…:5000` may be blocked (mixed content); set `VITE_API_URL` to an HTTPS API or same-origin `/api` behind nginx.
 */
export function getApiBase(): string {
  const fromEnv = import.meta.env.VITE_API_URL as string | undefined;
  if (fromEnv && String(fromEnv).trim()) {
    return String(fromEnv).replace(/\/$/, "");
  }
  if (import.meta.env.DEV) {
    return "/api";
  }
  if (typeof window !== "undefined" && window.location?.hostname) {
    const proto = window.location.protocol === "https:" ? "https" : "http";
    // If running locally, continue using port 5000
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
      return `${proto}://${window.location.hostname}:5000`;
    }
    // On hosted production (Render, Railway, etc.), use the same domain/port
    return `${proto}://${window.location.hostname}`;
  }
  return "http://127.0.0.1:5000";
}

