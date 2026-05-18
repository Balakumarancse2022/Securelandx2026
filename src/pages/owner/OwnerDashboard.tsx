import { useState, useEffect } from "react";
import { LayoutDashboard, Map, FileText, Book } from "lucide-react";
import { Link } from "react-router-dom";
import DashboardLayout from "@/components/layout/DashboardLayout";
import StatCard from "@/components/ui/StatCard";
import { Button } from "@/components/ui/button";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { ownerNavItems } from "./ownerNav";

const OwnerDashboard = () => {
  const [stats, setStats] = useState({
    total_lands: 0,
    pending_sell_requests: 0,
    active_sell_pipeline: 0,
    transferred_sell_requests: 0,
    patta_requests: 0,
    survey_original_acres: "",
    survey_approved_split_acres: "",
    survey_remaining_acres: "",
  });
  const [loading, setLoading] = useState(true);

  const ownerName = localStorage.getItem("ownerName") || "";
  const surveyNo = localStorage.getItem("ownerSurvey") || "";
  const loggedInOwner = ownerName || "Owner User";

  const API = getApiBase();

  useEffect(() => {
    const fetchStats = async () => {
      if (!ownerName) {
        setLoading(false);
        return;
      }
      try {
        const res = await axios.post(`${API}/owner/stats`, {
          ownerName,
          surveyNo,
        });
        if (res.data.status === "success") {
          setStats((prev) => ({ ...prev, ...res.data }));
        }
      } catch (err) {
        console.error("Failed to fetch owner stats", err);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, [ownerName, surveyNo]);

  return (
    <DashboardLayout title="Dashboard" navItems={ownerNavItems} role="owner">
      <div className="glass-card p-5 md:p-6 mb-8 border border-primary/15 bg-gradient-to-r from-primary/5 to-transparent transition-all duration-500">
        <h1 className="text-xl md:text-2xl font-semibold text-white tracking-tight">
          Welcome, {loggedInOwner}
        </h1>
        <p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">
          Track sell requests, transferred deals, and patta requests from here.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard title="Land records (survey)" value={stats.total_lands} icon={Map} color="emerald" />
        <StatCard
          title="Active sell pipeline"
          value={stats.active_sell_pipeline ?? stats.pending_sell_requests}
          icon={FileText}
          color="blue"
        />
        <StatCard
          title="Transferred"
          value={stats.transferred_sell_requests ?? 0}
          icon={FileText}
          color="green"
        />
        <StatCard title="Patta requests" value={stats.patta_requests} icon={Book} color="yellow" />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
        </div>
      ) : null}

      {stats.survey_remaining_acres !== "" && (
        <div className="glass-card p-4 mb-8 border border-emerald-500/25 bg-emerald-950/20">
          <p className="text-sm text-emerald-100 font-medium">Survey acre balance (after approved splits)</p>
          <p className="text-xs text-gray-400 mt-1">
            Original {stats.survey_original_acres || "—"} Ac · Approved splits {stats.survey_approved_split_acres || "0"} Ac ·{" "}
            <span className="text-emerald-300 font-semibold">Remaining {stats.survey_remaining_acres} Ac</span>
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="glass-card p-6 flex flex-col border border-primary/25 hover:border-primary/40 transition-all duration-300">
          <Map className="h-10 w-10 text-primary mb-3" strokeWidth={1.75} />
          <h2 className="text-lg font-bold text-white mb-2">My lands</h2>
          <p className="text-gray-400 text-sm mb-6 flex-1">Listed and verified land parcels.</p>
          <Button asChild className="w-full bg-primary hover:bg-primary/90 text-black font-semibold">
            <Link to="/owner/lands">Open my lands</Link>
          </Button>
        </div>

        <div className="glass-card p-6 flex flex-col border border-blue-500/25 hover:border-blue-500/40 transition-all duration-300">
          <FileText className="h-10 w-10 text-blue-400 mb-3" strokeWidth={1.75} />
          <h2 className="text-lg font-bold text-white mb-2">Sell requests</h2>
          <p className="text-gray-400 text-sm mb-6 flex-1">Review buyers, actions, decision updates, and the transfer timeline.</p>
          <Button asChild className="w-full bg-blue-600 hover:bg-blue-700 text-white">
            <Link to="/owner/requests">Manage requests</Link>
          </Button>
        </div>

        <div className="glass-card p-6 flex flex-col border border-violet-500/25 hover:border-violet-500/40 transition-all duration-300 md:col-span-2">
          <Book className="h-10 w-10 text-amber-400 mb-3" strokeWidth={1.75} />
          <h2 className="text-lg font-bold text-white mb-2">Documents</h2>
          <p className="text-gray-400 text-sm mb-6">
            Central list of uploads and authority-issued files tied to each sell request.
          </p>
          <Button asChild variant="secondary" className="w-full md:max-w-xs">
            <Link to="/owner/documents">Open documents</Link>
          </Button>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default OwnerDashboard;
