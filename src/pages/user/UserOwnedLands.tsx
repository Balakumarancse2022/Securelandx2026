import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { Home, Download, ExternalLink } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { Button } from "@/components/ui/button";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { userNavItems } from "./userNav";

const COMPLETED = "Ownership Transferred";

const UserOwnedLands = () => {
  const buyerName = localStorage.getItem("userName") || "Unknown Buyer";
  const buyerEmail = localStorage.getItem("userEmail") || "";
  const API = getApiBase();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.post(`${API}/buyer/my-requests`, { buyerName, buyerEmail });
      if (res.data.status === "success" && Array.isArray(res.data.data)) {
        setRows(res.data.data.filter((r: { status?: string }) => r.status === COMPLETED));
      } else {
        setRows([]);
      }
    } catch (e) {
      console.error(e);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [buyerName, buyerEmail, API]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <DashboardLayout
      title="Owned lands"
      subtitle="Completed transfers — certificate and tracking IDs."
      navItems={userNavItems}
      role="user"
    >
      <BackButton to="/user/dashboard" />

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
        </div>
      ) : rows.length === 0 ? (
        <div className="glass-card p-10 text-center border border-border rounded-xl">
          <Home className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-50" />
          <p className="text-muted-foreground">No completed ownership transfers yet.</p>
          <Button asChild className="mt-4" variant="secondary">
            <Link to="/user/lands">Browse live lands</Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((r) => (
            <div
              key={r.req_id}
              className="glass-card p-5 border border-emerald-500/25 bg-emerald-950/10 transition-all duration-300 hover:border-emerald-500/40"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Land</p>
                  <p className="font-mono text-lg text-primary font-semibold">{r.land_id}</p>
                  <p className="text-sm text-gray-300 mt-1">
                    Track <span className="font-mono text-green-400">{r.track_id || "—"}</span>
                    {" · "}
                    Req <span className="font-mono text-blue-300">{r.req_id}</span>
                  </p>
                  {r.owner_name ? (
                    <p className="text-xs text-muted-foreground mt-2">Previous owner: {r.owner_name}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline" className="border-gray-600">
                    <Link to={`/user/tracking?track=${encodeURIComponent(r.track_id || r.req_id)}`}>
                      <ExternalLink className="w-4 h-4 mr-1" /> Full tracking
                    </Link>
                  </Button>
                  {r.certificate_url ? (
                    <Button asChild size="sm" className="bg-emerald-600 hover:bg-emerald-700">
                      <a href={`${API}/uploads/${r.certificate_url}`} target="_blank" rel="noreferrer">
                        <Download className="w-4 h-4 mr-1" /> Certificate
                      </a>
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
};

export default UserOwnedLands;
