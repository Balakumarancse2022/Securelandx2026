import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Clock as ClockIcon, Eye, Wallet } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import StatusBadge from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/button";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import BuyerTransferActions from "./BuyerTransferActions";
import { userNavItems } from "./userNav";

const navItems = userNavItems;

const COMPLETED = "Ownership Transferred";

const statusToBadge = (status: string): "processing" | "approved" | "pending" | "completed" | "rejected" => {
  if (status === COMPLETED) return "completed";
  if (status === "Documents Rejected" || status === "Buyer Declined After Verification") return "rejected";
  if (
    status === "Visit Locked" ||
    status === "Pending Authority Lock" ||
    status === "Documents Pending" ||
    status === "Documents Submitted" ||
    status === "Buyer Review Pending"
  )
    return "processing";
  if (status === "Pending Owner Review") return "pending";
  return "processing";
};

function canPayAdvance(r: { status?: string; advance_amount_requested?: string }) {
  const amt = String(r.advance_amount_requested || "").trim();
  if (r.status === "Advance Payment Requested") return true;
  if (r.status === "Advance Payment Pending" && amt) return true;
  return false;
}

function canPayTotal(r: { status?: string; total_amount_requested?: string }) {
  const amt = String(r.total_amount_requested || "").trim();
  return r.status === "Total Payment Requested" && Boolean(amt);
}

function RequestTable({
  requests,
  variant,
}: {
  requests: any[];
  variant: "active" | "done";
}) {
  const navigate = useNavigate();

  if (requests.length === 0) return null;

  return (
    <div className="overflow-x-auto rounded-lg border border-border/80">
      <table className="w-full">
        <thead>
          <tr className="border-b border-border bg-secondary/30">
            <th className="text-left text-sm font-medium text-muted-foreground p-4">Track ID</th>
            <th className="text-left text-sm font-medium text-muted-foreground p-4">Request ID</th>
            <th className="text-left text-sm font-medium text-muted-foreground p-4">Land ID</th>
            <th className="text-left text-sm font-medium text-muted-foreground p-4">Owner</th>
            <th className="text-left text-sm font-medium text-muted-foreground p-4">Status</th>
            <th className="text-left text-sm font-medium text-muted-foreground p-4">Submitted</th>
            <th className="text-left text-sm font-medium text-muted-foreground p-4">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {requests.map((request) => (
            <tr
              key={request.req_id}
              className={`hover:bg-secondary/20 transition-all duration-300 ${
                variant === "done" ? "bg-emerald-950/15 border-l-2 border-l-emerald-500/50" : ""
              }`}
            >
              <td className="p-4 text-sm font-mono text-green-400">{request.track_id || "—"}</td>
              <td className="p-4 text-sm font-mono text-foreground">{request.req_id}</td>
              <td className="p-4 text-sm font-mono text-primary">{request.land_id}</td>
              <td className="p-4 text-sm text-foreground">{request.owner_name}</td>
              <td className="p-4">
                <div className="space-y-1">
                  <StatusBadge status={statusToBadge(request.status)} />
                  <p className="text-xs text-muted-foreground">{request.status}</p>
                </div>
              </td>
              <td className="p-4 text-sm text-muted-foreground">{request.submission_date}</td>
              <td className="p-4">
                <div className="flex flex-wrap gap-2">
                  {variant === "active" && canPayAdvance(request) && (
                    <Button
                      size="sm"
                      className="bg-violet-600 hover:bg-violet-700"
                      onClick={() => navigate(`/user/advance-payment?req=${encodeURIComponent(request.req_id)}`)}
                    >
                      <Wallet className="h-4 w-4 mr-1" />
                      Pay advance
                    </Button>
                  )}
                  {variant === "active" && canPayTotal(request) && (
                    <Button
                      size="sm"
                      className="bg-teal-600 hover:bg-teal-700"
                      onClick={() => navigate(`/user/total-payment?req=${encodeURIComponent(request.req_id)}`)}
                    >
                      <Wallet className="h-4 w-4 mr-1" />
                      Pay total
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      navigate(`/user/tracking?track=${encodeURIComponent(request.track_id || request.req_id)}`)
                    }
                  >
                    <ClockIcon className="h-4 w-4 mr-1" />
                    Track
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => navigate("/user/lands")}>
                    <Eye className="h-4 w-4 mr-1" />
                    Lands
                  </Button>
                  {variant === "done" && (
                    <Button variant="secondary" size="sm" onClick={() => navigate("/user/owned-lands")}>
                      Owned
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const UserRequests = () => {
  const navigate = useNavigate();
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const buyerName = localStorage.getItem("userName") || "Unknown Buyer";
  const buyerEmail = localStorage.getItem("userEmail") || "";
  const API = getApiBase();

  const refreshRequests = useCallback(async () => {
    try {
      const res = await axios.post(`${API}/buyer/my-requests`, { buyerName, buyerEmail });
      if (res.data.status === "success") {
        setRequests(res.data.data);
      }
    } catch (e) {
      console.error(e);
    }
  }, [API, buyerName, buyerEmail]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const res = await axios.post(`${API}/buyer/my-requests`, { buyerName, buyerEmail });
        if (!cancelled && res.data.status === "success") {
          setRequests(res.data.data);
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [API, buyerName, buyerEmail]);

  const activeList = useMemo(() => requests.filter((r) => r.status !== COMPLETED), [requests]);
  const doneList = useMemo(() => requests.filter((r) => r.status === COMPLETED), [requests]);

  const pending = requests.filter((r) => r.status === "Pending Owner Review").length;
  const processing = requests.filter((r) => r.status !== "Pending Owner Review" && r.status !== COMPLETED).length;
  const completed = doneList.length;

  return (
    <DashboardLayout
      title="My requests"
      subtitle="Active pipeline and completed ownership transfers."
      navItems={navItems}
      role="user"
    >
      <BackButton to="/user/dashboard" />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        {[
          { label: "Total", value: requests.length, color: "text-foreground" },
          { label: "Pending owner", value: pending, color: "text-warning" },
          { label: "In progress", value: processing, color: "text-cyan-400" },
          { label: "Transferred", value: completed, color: "text-primary" },
        ].map((stat) => (
          <div
            key={stat.label}
            className="glass-card p-4 text-center transition-transform duration-300 hover:scale-[1.02]"
          >
            <p className={`text-2xl font-bold ${stat.color}`}>{stat.value}</p>
            <p className="text-xs text-muted-foreground">{stat.label}</p>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
        </div>
      ) : requests.length === 0 ? (
        <div className="text-center py-20 bg-gray-900 border border-gray-800 rounded-xl">
          <p className="text-gray-400">No requests yet. Browse lands and send a buy request.</p>
          <Button className="mt-4" onClick={() => navigate("/user/lands")}>
            View lands
          </Button>
        </div>
      ) : (
        <div className="space-y-10">
          <section className="glass-card overflow-hidden p-4 md:p-6 border border-violet-500/20">
            <h2 className="text-lg font-semibold text-foreground mb-1">Active &amp; in progress</h2>
            <p className="text-xs text-muted-foreground mb-4">
              Payments use the single <strong className="text-gray-300">Payments</strong> area in the sidebar (advance and total).
            </p>
            {activeList.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6">No active requests — see completed below.</p>
            ) : (
              <RequestTable requests={activeList} variant="active" />
            )}
          </section>

          <section className="glass-card overflow-hidden p-4 md:p-6 border border-emerald-500/25 bg-emerald-950/5">
            <h2 className="text-lg font-semibold text-emerald-100 mb-1">Completed — ownership transferred</h2>
            <p className="text-xs text-muted-foreground mb-4">
              These rows are finished; open <strong className="text-gray-400">Owned lands</strong> for certificates and summaries.
            </p>
            {doneList.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6">No completed transfers yet.</p>
            ) : (
              <RequestTable requests={doneList} variant="done" />
            )}
          </section>

          {requests.some(
            (r) => r.status === "Scale Verification Pending" || r.status === "Registration Scheduling Pending",
          ) && (
            <div className="p-4 border border-border rounded-xl space-y-4 bg-secondary/15">
              <p className="text-sm font-medium text-foreground">Action required — propose dates</p>
              {requests
                .filter((r) => r.status === "Scale Verification Pending" || r.status === "Registration Scheduling Pending")
                .map((r) => (
                  <BuyerTransferActions
                    key={r.req_id}
                    req={{ req_id: r.req_id, status: r.status }}
                    buyerName={buyerName}
                    apiBase={API}
                    onUpdated={refreshRequests}
                  />
                ))}
            </div>
          )}
        </div>
      )}
    </DashboardLayout>
  );
};

export default UserRequests;
