import { useEffect, useState, useMemo } from "react";
import { FileText, ExternalLink, FolderOpen } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { ownerNavItems } from "./ownerNav";

type Row = Record<string, unknown>;

function docLinksForRequest(r: Row, api: string): { key: string; label: string; href: string }[] {
  const out: { key: string; label: string; href: string }[] = [];
  const add = (key: string, label: string, fname: unknown) => {
    const f = String(fname || "").trim();
    if (!f) return;
    out.push({ key: `${String(r.req_id)}-${key}`, label, href: `${api}/uploads/${f}` });
  };
  add("patta", "Patta (visit)", r.patta_doc_url);
  add("ec", "EC", r.ec_doc_url);
  add("chitta", "Chitta", r.chitta_doc_url);
  add("cert", "Registration certificate", r.certificate_url);
  return out;
}

export default function OwnerDocuments() {
  const ownerName = localStorage.getItem("ownerName") || "";
  const API = getApiBase();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const res = await axios.post(`${API}/owner/sell-requests`, { ownerName });
        if (!cancelled && res.data?.status === "success" && Array.isArray(res.data.data)) {
          setRows(res.data.data);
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
  }, [ownerName, API]);

  const grouped = useMemo(() => {
    return rows.map((r) => ({
      req_id: String(r.req_id ?? ""),
      land_id: String(r.land_id ?? ""),
      buyer_name: String(r.buyer_name ?? ""),
      status: String(r.status ?? ""),
      docs: docLinksForRequest(r, API),
    }));
  }, [rows, API]);

  return (
    <DashboardLayout
      title="Documents"
      subtitle="Files you uploaded and authority-issued records linked to each sell request."
      navItems={ownerNavItems}
      role="owner"
    >
      <BackButton to="/owner/dashboard" />

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
        </div>
      ) : grouped.length === 0 ? (
        <div className="glass-card p-10 text-center text-muted-foreground border border-border rounded-xl">
          <FolderOpen className="w-12 h-12 mx-auto mb-3 opacity-40" />
          <p>No sell requests yet — documents appear after requests progress.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map((g) => (
            <div
              key={g.req_id}
              className="glass-card border border-border rounded-xl p-5 transition-all duration-300 hover:border-primary/30"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                  <p className="font-mono text-sm text-primary font-semibold">{g.req_id}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Land <span className="font-mono text-foreground">{g.land_id}</span> · Buyer {g.buyer_name}
                  </p>
                  <p className="text-xs text-amber-200/90 mt-2">Status: {g.status}</p>
                </div>
                <FileText className="w-8 h-8 text-muted-foreground opacity-50 shrink-0" strokeWidth={1.5} />
              </div>
              {g.docs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No documents on file for this request yet.</p>
              ) : (
                <ul className="space-y-2">
                  {g.docs.map((d) => (
                    <li key={d.key} className="flex flex-wrap items-center justify-between gap-2 text-sm border border-border/60 rounded-lg px-3 py-2 bg-secondary/20">
                      <span className="text-foreground">{d.label}</span>
                      <a
                        href={d.href}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-primary hover:underline text-xs font-medium"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
