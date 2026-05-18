import { useState, useEffect, useMemo } from "react";
import { Map, Clock, ListChecks, CheckCircle2 } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import StatCard from "@/components/ui/StatCard";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { userNavItems } from "./userNav";

const COMPLETED = "Ownership Transferred";

const UserDashboard = () => {
  const [stats, setStats] = useState({
    total_live_lands: 0,
    my_buy_requests: 0,
  });
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const buyerName = localStorage.getItem("userName") || "Guest User";
  const buyerEmail = localStorage.getItem("userEmail") || "";
  const buyerPayload = () => ({ buyerName, buyerEmail });
  const qrVerified = localStorage.getItem("userQrVerified") === "1";
  const qrSnapStr = localStorage.getItem("userQrSnapshot") || "";
  const API = getApiBase();

  const qrSnapParsed = useMemo(() => {
    if (!qrSnapStr.trim()) return null;
    try {
      const o = JSON.parse(qrSnapStr) as { verified_at?: string; raw?: string; kind?: string };
      return {
        at: o.verified_at || "",
        raw: o.raw || "",
        kind: o.kind || "",
      };
    } catch {
      return { at: "", raw: qrSnapStr, kind: "text" };
    }
  }, [qrSnapStr]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const [st, rq] = await Promise.all([
          axios.post(`${API}/user/stats`, buyerPayload()).catch(() => ({ data: {} })),
          axios.post(`${API}/buyer/my-requests`, buyerPayload()).catch(() => ({ data: {} })),
        ]);
        if (cancelled) return;
        if (st.data?.status === "success") setStats(st.data);
        if (rq.data?.status === "success" && Array.isArray(rq.data.data)) setRequests(rq.data.data);
      } catch (err) {
        console.error("Dashboard load failed", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [buyerName, buyerEmail, API]);

  const activeRequests = useMemo(
    () => requests.filter((r) => String(r.status) !== COMPLETED),
    [requests],
  );
  const completedRequests = useMemo(
    () => requests.filter((r) => String(r.status) === COMPLETED),
    [requests],
  );

  return (
    <DashboardLayout title="Dashboard" navItems={userNavItems} role="user">
      <div className="glass-card p-5 md:p-6 mb-8 border border-blue-500/20 bg-gradient-to-r from-blue-900/35 to-transparent transition-all duration-500">
        <h1 className="text-xl md:text-2xl font-semibold text-white tracking-tight">
          Welcome, {buyerName}
        </h1>
        <p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">
          Active transfers, completed purchases, and records stay on this portal for reference. Use <strong className="text-foreground">Live lands</strong> in the sidebar to browse listings.
        </p>
        {buyerEmail ? (
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm border border-blue-500/25 rounded-lg px-4 py-3 bg-blue-950/20">
            <span className="text-muted-foreground">Account</span>
            <span className="text-white font-mono text-xs">{buyerEmail}</span>
            <span className="text-muted-foreground">·</span>
            <span className="text-muted-foreground">QR scan</span>
            {qrVerified ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <CheckCircle2 className="w-4 h-4" /> Verified
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">Unverified</span>
            )}
            {qrVerified && qrSnapParsed?.at ? (
              <span className="text-xs text-muted-foreground w-full sm:w-auto">
                Verified at: <span className="text-gray-300 font-mono">{qrSnapParsed.at}</span>
              </span>
            ) : null}
          </div>
        ) : null}
        {buyerEmail && qrVerified && qrSnapParsed?.raw ? (
          <details className="mt-3 text-left border border-blue-500/20 rounded-lg bg-gray-900/40 px-3 py-2">
            <summary className="text-xs font-medium text-cyan-400/90 cursor-pointer select-none">
              QR verified scan data
            </summary>
            <p className="text-[10px] text-muted-foreground mt-2 mb-1">
              Type: {qrSnapParsed.kind || "—"}
            </p>
            <pre className="text-[10px] leading-relaxed text-gray-300 font-mono whitespace-pre-wrap break-all max-h-40 overflow-auto mt-1 p-2 rounded bg-black/30 border border-gray-800">
              {qrSnapParsed.raw}
            </pre>
          </details>
        ) : null}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        <StatCard title="Live listings (total)" value={stats.total_live_lands} icon={Map} color="blue" />
        <StatCard title="My active requests" value={stats.my_buy_requests} icon={Clock} color="purple" />
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
        </div>
      ) : (
        <>
          <section className="mb-10">
            <h2 className="text-lg font-semibold text-white mb-4">My active requests</h2>
            {activeRequests.length === 0 ? (
              <div className="glass-card p-6 border border-gray-800 text-sm text-muted-foreground rounded-xl">
                No active requests. Send a buy request from Live lands.
              </div>
            ) : (
              <div className="space-y-3">
                {activeRequests.slice(0, 6).map((r) => (
                  <div
                    key={r.req_id}
                    className="glass-card p-4 border border-violet-500/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-all duration-300 hover:border-violet-500/40"
                  >
                    <div>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-mono text-green-400">{r.track_id || "—"}</span>
                        {" · "}
                        <span className="font-mono text-blue-300">{r.req_id}</span>
                        {" · "}
                        <span className="font-mono text-primary">{r.land_id}</span>
                      </p>
                      <p className="text-sm text-gray-200 mt-1">{r.status}</p>
      </div>
                    <Button asChild size="sm" variant="secondary" className="shrink-0">
                      <Link to={`/user/tracking?track=${encodeURIComponent(r.track_id || r.req_id)}`}>
                        <ListChecks className="w-4 h-4 mr-1" /> Track
            </Link>
          </Button>
        </div>
                ))}
                {activeRequests.length > 6 ? (
                  <p className="text-xs text-muted-foreground text-center">
                    +{activeRequests.length - 6} more — see <Link className="text-primary underline" to="/user/requests">My requests</Link>
                  </p>
                ) : null}
              </div>
            )}
          </section>

          <section className="mb-6">
            <h2 className="text-lg font-semibold text-white mb-4">Completed transfers</h2>
            {completedRequests.length === 0 ? (
              <div className="glass-card p-6 border border-gray-800 text-sm text-muted-foreground rounded-xl">
                No completed transfers yet. When ownership is transferred, they appear here and under Owned lands.
              </div>
            ) : (
              <div className="space-y-3">
                {completedRequests.map((r) => (
                  <div
                    key={r.req_id}
                    className="glass-card p-4 border border-emerald-500/25 bg-emerald-950/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-all duration-300"
                  >
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-mono text-sm text-primary font-semibold">{r.land_id}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.track_id || "—"} · {r.req_id}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline" className="border-gray-600">
                        <Link to="/user/owned-lands">Owned lands</Link>
                      </Button>
                      <Button asChild size="sm" className="bg-emerald-700 hover:bg-emerald-600">
                        <Link to={`/user/tracking?track=${encodeURIComponent(r.track_id || r.req_id)}`}>Open details</Link>
          </Button>
        </div>
      </div>
                ))}
        </div>
            )}
          </section>
        </>
      )}

      <div className="glass-card p-5 border border-blue-500/15 bg-blue-950/15 text-sm text-gray-300">
        <p>
          Request only up to the <strong className="text-blue-200">listing acreage</strong> shown on each property. Use{" "}
          <strong className="text-blue-200">Payments</strong> in the sidebar for advance and registration balance (same flow, two routes).
        </p>
      </div>
    </DashboardLayout>
  );
};

export default UserDashboard;
