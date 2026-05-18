import { useState, useEffect } from "react";
import {
  FileCheck,
  Activity,
  FileText,
  Eye,
  Home,
  CheckCircle,
  ClipboardList,
} from "lucide-react";
import { Link } from "react-router-dom";
import DashboardLayout from "@/components/layout/DashboardLayout";
import StatCard from "@/components/ui/StatCard";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { AuthorityProcessTimeline } from "@/components/authority/AuthorityProcessTimeline";
import { authorityNavItems } from "./authorityNav";

type AuthorityStats = {
  pending_patta: number;
  pending_verification_queue: number;
  pending_transfers: number;
  ownership_transfers_completed: number;
  active_live_listings: number;
  total_logs: number;
};

const AuthorityDashboard = () => {
  const API = getApiBase();
  const [stats, setStats] = useState<AuthorityStats>({
    pending_patta: 0,
    pending_verification_queue: 0,
    pending_transfers: 0,
    ownership_transfers_completed: 0,
    active_live_listings: 0,
    total_logs: 0,
  });
  const [pendingList, setPendingList] = useState<Record<string, unknown>[]>([]);
  const [completedList, setCompletedList] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const [sRes, pRes, cRes] = await Promise.all([
          axios.get(`${API}/authority/stats`),
          axios.get(`${API}/authority/pending-requests`),
          axios.get(`${API}/authority/completed-transfers`),
        ]);
        if (sRes.data.status === "success") {
          setStats({
            pending_patta: Number(sRes.data.pending_patta) || 0,
            pending_verification_queue: Number(sRes.data.pending_verification_queue) || 0,
            pending_transfers: Number(sRes.data.pending_transfers) || 0,
            ownership_transfers_completed: Number(sRes.data.ownership_transfers_completed) || 0,
            active_live_listings: Number(sRes.data.active_live_listings) || 0,
            total_logs: Number(sRes.data.total_logs) || 0,
          });
        }
        if (pRes.data.status === "success" && Array.isArray(pRes.data.data)) {
          setPendingList(pRes.data.data.slice(0, 16));
        }
        if (cRes.data.status === "success" && Array.isArray(cRes.data.data)) {
          setCompletedList(cRes.data.data);
        }
      } catch (err) {
        console.error("Failed to fetch authority dashboard data", err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [API]);

  const authorityName = localStorage.getItem("authorityName") || "Official";

  return (
    <DashboardLayout title="Dashboard" navItems={authorityNavItems} role="authority">
      <div className="glass-card p-5 md:p-6 mb-8 border border-primary/15 bg-gradient-to-r from-primary/5 to-transparent transition-all duration-500">
        <h1 className="text-xl md:text-2xl font-semibold text-white tracking-tight">
          Welcome, {authorityName}
        </h1>
        <p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">
          Registry overview — pending work, transfers, and marketplace listings. Completed transfers remain visible here for compliance.
        </p>
      </div>

      <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
        <ClipboardList className="w-5 h-5 text-primary" />
        Pending & pipeline
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-8">
        <StatCard title="Pending verification queue" value={stats.pending_verification_queue} icon={FileCheck} color="yellow" />
        <StatCard title="Pending patta requests" value={stats.pending_patta} icon={FileText} color="green" />
        <StatCard title="Active transfers (in progress)" value={stats.pending_transfers} icon={Activity} color="blue" />
        <StatCard title="Ownership transfers completed" value={stats.ownership_transfers_completed} icon={CheckCircle} color="purple" />
        <StatCard title="Active live listings" value={stats.active_live_listings} icon={Home} color="yellow" />
      </div>

      <div className="flex flex-wrap gap-3 mb-8">
        <Link
          to="/authority/verify"
          className="px-5 py-2.5 bg-violet-600 hover:bg-violet-700 text-white rounded-lg font-medium transition flex items-center gap-2"
        >
          <FileCheck className="w-4 h-4" />
          Open document verification
        </Link>
        <Link
          to="/authority/patta"
          className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium transition flex items-center gap-2"
        >
          <FileText className="w-4 h-4" />
          Patta request approval
        </Link>
      </div>

      <div className="glass-card p-0 overflow-hidden mb-8 border border-gray-800">
        <div className="p-4 border-b border-gray-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-white">Ongoing transfers</h3>
            <p className="text-xs text-gray-500">
              Live queue from the server — expand any row for step-by-step dates (visit, docs, scale, registration). Same queue as Document Verification.
            </p>
          </div>
          <Link to="/authority/verify" className="text-sm text-primary hover:underline">
            View all →
          </Link>
        </div>
        {loading ? (
          <div className="p-12 text-center text-gray-500 animate-pulse">Loading…</div>
        ) : pendingList.length === 0 ? (
          <div className="p-12 text-center text-gray-500">No items in the verification queue.</div>
        ) : (
          <div className="divide-y divide-gray-800/90">
            {pendingList.map((r, idx) => {
              const id = String(r.req_id ?? "");
              return (
                <div key={id || `pending-${idx}`} className="p-4 space-y-3 hover:bg-gray-900/30 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm text-primary font-bold">{id}</p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        <span className="text-gray-400">{String(r.land_id ?? "—")}</span>
                        <span className="text-gray-600 mx-1">·</span>
                        {String(r.owner_name ?? "")} → {String(r.buyer_name ?? "")}
                        <span className="text-gray-600 mx-1">·</span>
                        {r.requested_acres ? `${String(r.requested_acres)} ac` : "—"}
                      </p>
                    </div>
                    <span className="text-[10px] uppercase tracking-wide px-2 py-1 rounded border border-yellow-500/35 bg-yellow-500/10 text-yellow-400 shrink-0">
                      {String(r.status ?? "")}
                    </span>
                  </div>
                  <AuthorityProcessTimeline row={r} compactDefault />
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="glass-card p-0 overflow-hidden mb-8 border border-emerald-900/40">
        <div className="p-4 border-b border-emerald-900/35 flex flex-wrap items-center justify-between gap-2 bg-emerald-950/20">
          <div>
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <CheckCircle className="w-5 h-5 text-emerald-400" />
              Ownership transfers completed
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Registry view — final step done; certificate issued when registration was approved. Matches the dashboard stat above.
            </p>
          </div>
        </div>
        {loading ? (
          <div className="p-12 text-center text-gray-500 animate-pulse">Loading…</div>
        ) : completedList.length === 0 ? (
          <div className="p-12 text-center text-gray-500">No completed ownership transfers yet.</div>
        ) : (
          <div className="divide-y divide-gray-800/90">
            {completedList.map((r, idx) => {
              const id = String(r.req_id ?? "");
              const xferAt = String(r.transfer_completed_at ?? "").trim();
              return (
                <div key={id || `done-${idx}`} className="p-4 space-y-3 hover:bg-gray-900/30 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm text-primary font-bold">{id}</p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        <span className="text-gray-400">{String(r.land_id ?? "—")}</span>
                        <span className="text-gray-600 mx-1">·</span>
                        {String(r.owner_name ?? "")} → {String(r.buyer_name ?? "")}
                        {xferAt ? (
                          <>
                            <span className="text-gray-600 mx-1">·</span>
                            <span className="text-gray-500">Transfer: {xferAt}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="text-[10px] uppercase tracking-wide px-2 py-1 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-400 font-semibold">
                        Completed
                      </span>
                      {r.certificate_url ? (
                        <a
                          href={`${API}/uploads/${String(r.certificate_url)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-sky-400 hover:underline"
                        >
                          Certificate
                        </a>
                      ) : null}
                    </div>
                  </div>
                  <AuthorityProcessTimeline row={r} compactDefault />
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="glass-card overflow-hidden mt-4">
        <div className="p-6 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-white">All live land assets</h2>
            <p className="text-sm text-gray-500">Properties currently on the public marketplace</p>
          </div>
          <Link to="/user/lands" className="text-sm text-primary hover:underline flex items-center gap-1">
            <Eye className="w-4 h-4" /> View as buyer
          </Link>
        </div>
        <div className="overflow-x-auto">
          <LiveLandsTable API={API} />
        </div>
      </div>
    </DashboardLayout>
  );
};

const LiveLandsTable = ({ API }: { API: string }) => {
  const [lands, setLands] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLands = async () => {
      try {
        const res = await axios.get(`${API}/buyer/all-live-lands`);
        if (res.data.status === "success") {
          setLands(res.data.data);
        }
      } catch (err) {
        console.error("Failed to fetch live lands", err);
      } finally {
        setLoading(false);
      }
    };
    fetchLands();
  }, [API]);

  if (loading) return <div className="p-10 text-center text-gray-500 animate-pulse">Loading registry…</div>;
  if (lands.length === 0) return <div className="p-10 text-center text-gray-500">No active land records.</div>;

  return (
    <table className="w-full text-left">
      <thead>
        <tr className="bg-gray-800/50 border-b border-gray-800">
          <th className="p-4 text-xs font-bold uppercase tracking-wider text-gray-500">Land ID</th>
          <th className="p-4 text-xs font-bold uppercase tracking-wider text-gray-500">Owner</th>
          <th className="p-4 text-xs font-bold uppercase tracking-wider text-gray-500">Location</th>
          <th className="p-4 text-xs font-bold uppercase tracking-wider text-gray-500">Listing Ac</th>
          <th className="p-4 text-xs font-bold uppercase tracking-wider text-gray-500">Survey rem.</th>
          <th className="p-4 text-xs font-bold uppercase tracking-wider text-gray-500">Market value</th>
          <th className="p-4 text-xs font-bold uppercase tracking-wider text-gray-500">Status</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-800">
        {lands.map((land: Record<string, unknown>) => (
          <tr key={String(land.land_id)} className="hover:bg-gray-800/30 transition-colors">
            <td className="p-4 font-mono text-sm text-primary">{String(land.land_id)}</td>
            <td className="p-4 text-sm text-gray-300 font-medium">{String(land.owner_name ?? "")}</td>
            <td className="p-4 text-sm text-gray-400">
              {String(land.village ?? "")}, {String(land.district ?? "")}
            </td>
            <td className="p-4 text-sm text-gray-300">
              {String(land.area)}{" "}
              <span className="text-[10px] bg-green-500/10 text-green-500 px-1 py-0.5 rounded ml-1 font-bold">AC</span>
            </td>
            <td className="p-4 text-sm text-emerald-300/90">
              {land.survey_remaining_acres != null && land.survey_remaining_acres !== ""
                ? `${String(land.survey_remaining_acres)} Ac`
                : "—"}
            </td>
            <td className="p-4 text-sm font-bold text-white">₹{String(land.market_price ?? "")}</td>
            <td className="p-4">
              <span className="px-2 py-1 bg-green-500/10 text-green-500 border border-green-500/20 rounded-full text-[10px] font-bold uppercase">
                {String(land.status ?? "")}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export default AuthorityDashboard;
