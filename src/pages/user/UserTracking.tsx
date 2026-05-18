import { useState, useEffect, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Clock, Search, ChevronDown, ChevronUp } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { UserTrackingTimelineBody } from "./UserTrackingTimelineBody";
import { userNavItems } from "./userNav";
import { getTransferTimelineIndex } from "@/lib/transferTimeline";

const navItems = userNavItems;

const formatDateDisplay = (value?: string) => {
  const raw = String(value || "").trim();
  if (!raw) return "—";
  if (/^\d{2}\/\d{2}\/\d{4}\s\d{2}:\d{2}\s(AM|PM)$/i.test(raw)) return raw.toUpperCase();

  const iso = raw.includes("T") ? raw : raw.replace(" ", "T");
  const dt = new Date(iso);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toLocaleString("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).replace(",", "");
  }
  return raw;
};

function landRecordIdHints(record: Record<string, string> | null | undefined): { k: string; v: string }[] {
  if (!record) return [];
  const out: { k: string; v: string }[] = [];
  for (const [k, v] of Object.entries(record)) {
    const ks = k.toLowerCase();
    const vs = String(v ?? "").trim();
    if (!vs) continue;
    if (/(tct|reg|survey|sub.?div|patta|chitta|ec|deed|block)/i.test(k) || /(no|number|id|no\.)/i.test(ks)) {
      out.push({ k, v: vs });
    }
  }
  return out.slice(0, 12);
}

function LandRecordFull({ record }: { record: Record<string, string> | null | undefined }) {
  const [open, setOpen] = useState(false);
  if (!record || Object.keys(record).length === 0) {
    return <p className="text-xs text-gray-500">No land record fields for this request.</p>;
  }
  return (
    <div className="border border-gray-700 rounded-lg bg-gray-950/60 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs text-gray-400 hover:text-primary"
      >
        <span>Land record fields</span>
        {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {open && (
        <div className="max-h-56 overflow-y-auto px-3 pb-3 space-y-1 border-t border-gray-800">
          {Object.entries(record).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2 text-[11px] border-b border-gray-800/80 pb-1">
              <span className="text-gray-500 shrink-0">{k}</span>
              <span className="text-gray-200 text-right">{String(v ?? "—")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const UserTracking = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [lookupInput, setLookupInput] = useState("");
  const [lookupResult, setLookupResult] = useState<any | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [buyerAckBusy, setBuyerAckBusy] = useState<string | null>(null);
  const [buyerRejectReason, setBuyerRejectReason] = useState<Record<string, string>>({});

  const buyerName = localStorage.getItem("userName") || "Unknown Buyer";
  const buyerEmail = localStorage.getItem("userEmail") || "";
  const API = getApiBase();
  const lookupInputRef = useRef(lookupInput);
  lookupInputRef.current = lookupInput;

  const fetchByCode = async (code: string) => {
    const c = code.trim();
    if (!c) return;
    setLookupError("");
    try {
      const res = await axios.get(`${API}/buyer/request-status/${encodeURIComponent(c)}`);
      if (res.data.status === "success") {
        setLookupResult(res.data.data);
      } else {
        setLookupError(res.data.message || "Not found");
        setLookupResult(null);
      }
    } catch (err: any) {
      setLookupError(err.response?.data?.message || "No request found for this ID");
      setLookupResult(null);
    }
  };

  const fetchRequests = async () => {
    try {
      setLoading(true);
      const res = await axios.post(`${API}/buyer/my-requests`, { buyerName, buyerEmail });
      if (res.data.status === "success") {
        setRequests(res.data.data);
        const syncCode = searchParams.get("track")?.trim() || lookupInputRef.current?.trim();
        if (syncCode) {
          try {
            const st = await axios.get(`${API}/buyer/request-status/${encodeURIComponent(syncCode)}`);
            if (st.data.status === "success") {
              setLookupResult(st.data.data);
              setLookupError("");
            }
          } catch {
            /* keep prior lookup card if offline */
          }
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchRequests();
  }, [buyerName, buyerEmail]);

  useEffect(() => {
    const t = searchParams.get("track");
    if (t) {
      setLookupInput(t);
      void fetchByCode(t);
    }
  }, [searchParams]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") void fetchRequests();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [buyerName, buyerEmail]);

  const runLookup = () => {
    const c = lookupInput.trim();
    if (!c) return;
    setSearchParams({ track: c });
    void fetchByCode(c);
  };

  const refreshTrackingData = async () => {
    await fetchRequests();
  };

  const handleBuyerAck = async (reqRow: any, decision: "approve" | "reject", path?: "direct" | "scale") => {
    const rid = String(reqRow.req_id || "").trim();
    if (!rid) return;
    if (decision === "reject") {
      const reason = (buyerRejectReason[rid] || "").trim();
      if (!reason) {
        alert("Enter a short reason to reject and stop this request.");
        return;
      }
    }
    setBuyerAckBusy(rid);
    try {
      const res = await axios.post(`${API}/buyer/acknowledge-verified-docs`, {
        req_id: rid,
        buyerName,
        decision: decision === "approve" ? "approve" : "reject",
        reason: decision === "reject" ? (buyerRejectReason[rid] || "").trim() : "",
        ...(decision === "approve" ? { path: path ?? "direct" } : {}),
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Updated.");
        await refreshTrackingData();
      } else {
        alert(res.data.message || "Failed");
      }
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || (e as Error)?.message || "Failed");
    } finally {
      setBuyerAckBusy(null);
    }
  };

  const renderRequestCard = (req: any, keyPrefix: string) => {
    const currentStep = getTransferTimelineIndex(String(req.status || ""));
    return (
      <div key={`${keyPrefix}-${req.req_id}`} className="glass-card p-6 border border-gray-800 transition-all duration-300">
        <div className="flex flex-col lg:flex-row gap-4 mb-4">
          <div className="flex-1 rounded-xl border border-cyan-500/25 bg-cyan-950/25 p-4">
            <p className="text-xs font-medium text-cyan-200/90 mb-2">Track &amp; registry hints</p>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <div>
                <span className="text-gray-500 text-xs block">Track ID</span>
                <span className="font-mono text-green-400 font-semibold">{req.track_id || "—"}</span>
              </div>
              <div>
                <span className="text-gray-500 text-xs block">Request ID</span>
                <span className="font-mono text-blue-300 font-semibold">{req.req_id}</span>
              </div>
              <div>
                <span className="text-gray-500 text-xs block">Land ID</span>
                <span className="font-mono text-primary">{req.land_id}</span>
              </div>
              <div>
                <span className="text-gray-500 text-xs block">Request status</span>
                <span className="text-amber-100/95">{req.status}</span>
              </div>
            </div>
            {landRecordIdHints(req.land_record).length > 0 ? (
              <div className="mt-3 pt-3 border-t border-cyan-500/20 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                {landRecordIdHints(req.land_record).map((h) => (
                  <span key={h.k}>
                    <span className="text-gray-500">{h.k}: </span>
                    <span className="font-mono text-gray-200">{h.v}</span>
                  </span>
                ))}
              </div>
            ) : null}
            <p className="text-[11px] text-gray-500 mt-2">Owner: {req.owner_name}</p>
          </div>
          <div className="lg:w-72 p-4 bg-gray-800/90 rounded-lg border border-gray-700 shrink-0">
            <p className="text-sm text-muted-foreground mb-1">Current status</p>
            <p className="text-sm font-semibold text-primary">{req.status}</p>
            {(req as { docs_review_decision?: string }).docs_review_decision && (
              <p className="text-xs mt-2 text-gray-400 leading-snug">
                Docs:{" "}
                <span
                  className={
                    (req as { docs_review_decision?: string }).docs_review_decision === "rejected"
                      ? "text-red-400 font-medium"
                      : "text-emerald-400 font-medium"
                  }
                >
                  {(req as { docs_review_decision?: string }).docs_review_decision === "rejected" ? "Rejected by authority" : "Approved by authority"}
                </span>
                {req.status === "Buyer Review Pending" &&
                (req as { docs_review_decision?: string }).docs_review_decision === "approved" ? (
                  <span className="block text-amber-300/95 mt-1">→ Confirm your decision below</span>
                ) : null}
              </p>
            )}
            {req.status === "Visit Locked" && (
              <p className="text-xs text-green-400 mt-2 flex items-center gap-1">
                <Clock className="w-3 h-3" /> Scheduled: {formatDateDisplay(req.authority_locked_date)}
              </p>
            )}
            <Button asChild variant="outline" size="sm" className="mt-3 w-full border-gray-600">
              <Link to="/user/dashboard">Back to home</Link>
            </Button>
          </div>
        </div>

        <UserTrackingTimelineBody
          req={req}
          currentStep={currentStep}
          API={API}
          buyerName={buyerName}
          buyerAckBusy={buyerAckBusy}
          buyerRejectReason={buyerRejectReason}
          setBuyerRejectReason={setBuyerRejectReason}
          onBuyerAck={handleBuyerAck}
          refreshTrackingData={refreshTrackingData}
          formatDateDisplay={formatDateDisplay}
          LandRecordFull={LandRecordFull}
        />

      </div>
    );
  };

  return (
    <DashboardLayout
      title="Status tracking"
      subtitle="Each step shows its own land data, visit docs, payments, and certificate."
      navItems={navItems}
      role="user"
    >
      <BackButton to="/user/dashboard" />

      <div className="glass-card p-4 mb-6 border border-border">
        <p className="text-sm text-muted-foreground mb-3">Look up by Tracking ID (TRK-…) or Request ID (REQ-…)</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            placeholder="e.g. TRK-A1B2C3D4 or REQ-XXXXXXXX"
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            className="bg-secondary flex-1"
          />
          <Button onClick={runLookup} className="gap-2">
            <Search className="w-4 h-4" /> Lookup
          </Button>
        </div>
        {lookupError && <p className="text-sm text-red-400 mt-2">{lookupError}</p>}
      </div>

      {lookupResult && <div className="mb-8">{renderRequestCard(lookupResult, "lookup")}</div>}

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
        </div>
      ) : requests.length === 0 && !lookupResult ? (
        <div className="text-center py-20 bg-gray-900 border border-gray-800 rounded-xl">
          <p className="text-gray-400">No active tracking found. Submit a buy request to track its progress.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {(lookupResult ? requests.filter((r) => r.req_id !== lookupResult.req_id) : requests).map((req) =>
            renderRequestCard(req, "list")
          )}
        </div>
      )}

    </DashboardLayout>
  );
};

export default UserTracking;
