import { CheckCircle, XCircle, FileText, MapPin } from "lucide-react";
import { useState, useEffect } from "react";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { authorityNavItems } from "./authorityNav";

const API = getApiBase();

/** Suffixes after `/SD-`: A–Z, then AA–AZ, BA–BZ (78 options; each Regenerate advances). */
const SD_SUFFIX_POOL = (() => {
  const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const out = [...L];
  for (const a of ["A", "B"]) {
    for (const b of L) {
      out.push(a + b);
    }
  }
  return out;
})();

function nextSubdivisionPatta(currentFull, basePattaNo) {
  const prefix = `${basePattaNo}/SD-`;
  const raw = String(currentFull || "").trim();
  let suffix = "";
  if (raw.includes("/SD-")) {
    suffix = raw.split("/SD-").pop() || "";
  }
  let idx = SD_SUFFIX_POOL.indexOf(suffix);
  if (idx < 0) idx = -1;
  idx = (idx + 1) % SD_SUFFIX_POOL.length;
  return `${prefix}${SD_SUFFIX_POOL[idx]}`;
}

export default function AuthorityPattaRequests() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rejectReason, setRejectReason] = useState({});
  const [selectedId, setSelectedId] = useState(null);

  const toNumber = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  };

  const fetchRequests = async () => {
    try {
      const res = await axios.get(`${API}/authority/patta-requests`);
      if (res.data.status === "success") {
        const list = res.data.data || [];
        setRequests(list);
        setSelectedId((prev) => {
          if (prev && list.some((r) => r.request_id === prev)) return prev;
          return null;
        });
      }
    } catch (err) {
      console.error("Failed to fetch requests", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, []);

  const selected = requests.find((r) => r.request_id === selectedId) || null;

  if (loading) {
    return (
      <DashboardLayout title="Patta request approval" navItems={authorityNavItems} role="authority">
        <div className="flex justify-center py-24">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-500" />
      </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title="Patta request approval" navItems={authorityNavItems} role="authority">
        <BackButton to="/authority/dashboard" />

      {requests.length > 0 && !selectedId ? (
        <p className="text-sm text-gray-500 mb-4">Select a request in the list to open full details.</p>
      ) : null}

      <div
        className={
          selectedId
            ? "grid grid-cols-1 lg:grid-cols-[minmax(280px,340px)_1fr] gap-6 items-start min-h-[60vh]"
            : "max-w-2xl"
        }
      >
        {/* List */}
        <div className="glass-card border border-gray-800 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-white">Requests</h2>
            <p className="text-[11px] text-gray-500 mt-0.5">{requests.length} total</p>
          </div>
          <ScrollArea className="flex-1 h-[min(70vh,560px)]">
            <div className="p-2 space-y-1">
              {requests.length === 0 ? (
                <p className="text-sm text-gray-500 px-2 py-6 text-center">No patta requests</p>
              ) : (
                requests.map((req) => {
                  const active = req.request_id === selectedId;
                  return (
                    <button
              key={req.request_id}
                      type="button"
                      onClick={() => setSelectedId(req.request_id)}
                      className={`w-full text-left rounded-lg px-3 py-3 transition border ${
                        active
                          ? "bg-transparent border-emerald-500/70 shadow-[inset_0_0_0_1px_hsl(160,60%,40%,0.35)]"
                          : "bg-gray-900/30 border-gray-800 hover:border-gray-600 hover:bg-gray-800/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-xs text-emerald-400 font-semibold truncate">{req.request_id}</span>
                        <StatusBadge status={req.status} />
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1 line-clamp-2 leading-snug">
                        {req.village || "—"}, {req.district || "—"}
                      </p>
                      <p className="text-[10px] text-gray-600 mt-1">{req.request_date || "—"}</p>
                    </button>
                  );
                })
              )}
            </div>
          </ScrollArea>
        </div>

        {/* Detail — only after a request is selected */}
        {selectedId ? (
        <div className="glass-card border border-gray-800 p-6 md:p-8 transition-opacity duration-200">
          {!selected ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-500 py-16">
              <FileText className="w-12 h-12 mb-3 opacity-40" />
              <p>Loading…</p>
                  </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-white tracking-tight">{selected.request_id}</h2>
                  <p className="text-sm text-gray-500 mt-1">Submitted {selected.request_date || "—"}</p>
                </div>
                <StatusBadge status={selected.status} />
              </div>

              <AddressBlock req={selected} />

              <div className="grid sm:grid-cols-2 gap-4 text-sm">
                <div className="rounded-lg border border-gray-800 bg-gray-950/50 p-4">
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">Owner</span>
                  <p className="text-gray-100 font-medium mt-1">{selected.owner_name}</p>
                  </div>
                <div className="rounded-lg border border-gray-800 bg-gray-950/50 p-4">
                  <span className="text-[10px] uppercase tracking-wider text-gray-500">Patta / survey</span>
                  <p className="text-gray-100 font-mono mt-1">{selected.patta_number}</p>
                  <p className="text-gray-400 text-xs mt-1">Survey {selected.survey_number}</p>
                  </div>
                  </div>

              <div className="grid sm:grid-cols-2 gap-3 text-sm border-y border-gray-800 py-4">
                <div className="flex justify-between gap-4">
                  <span className="text-gray-500">Original acres</span>
                  <span className="text-gray-200">
                    {selected.survey_original_acres != null ? `${selected.survey_original_acres} Ac` : `${selected.total_acres} Ac`}
                  </span>
                  </div>
                <div className="flex justify-between gap-4">
                  <span className="text-gray-500">Requested split</span>
                  <span className="text-emerald-400 font-semibold">{selected.requested_acres} Ac</span>
                  </div>
                <div className="flex justify-between gap-4">
                  <span className="text-gray-500">Approved split total</span>
                  <span className="text-blue-300">{selected.approved_split_total_acres || "0"} Ac</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-gray-500">Remaining (CRT −)</span>
                  <span className="text-emerald-300 font-medium">{selected.remaining_acres || "0"} Ac</span>
                  </div>
                </div>

              {selected.land_record && Object.keys(selected.land_record).length > 0 && (
                <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-4">
                  <p className="text-xs text-gray-400 mb-2">Land record</p>
                  <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                    {Object.entries(selected.land_record).map(([k, v]) => (
                      <div key={k} className="text-[11px] flex justify-between gap-3 border-b border-gray-900/80 pb-1">
                        <span className="text-gray-500 shrink-0">{k}</span>
                        <span className="text-gray-300 text-right break-words">{String(v || "—")}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              <div className="flex flex-wrap gap-4 text-sm">
                <div>
                  <span className="text-gray-500">Total value</span>
                  <p className="text-amber-300 font-mono">₹{selected.total_market_value || "0"}</p>
                </div>
                <div>
                  <span className="text-gray-500">Advance</span>
                  <p className="text-blue-300 font-mono">₹{selected.advance_amount || "0"}</p>
                </div>
                <div>
                  <span className="text-gray-500">Balance</span>
                  <p className="text-emerald-300 font-mono">
                    ₹{Math.max(toNumber(selected.total_market_value) - toNumber(selected.advance_amount), 0)}
                  </p>
                </div>
              </div>

              {selected.status === "Submitted" || selected.status === "Under Process" ? (
                <div className="flex flex-wrap gap-3 pt-4 border-t border-gray-800">
                  <Dialog>
                    <DialogTrigger asChild>
                      <Button variant="outline" className="border-red-500/40 text-red-400 hover:bg-red-950/40">
                        <XCircle className="w-4 h-4 mr-2" />
                        Reject
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="bg-gray-900 border border-gray-800 text-white">
                      <DialogHeader>
                        <DialogTitle>Reject patta request</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 py-3">
                        <textarea
                          rows={4}
                          value={rejectReason[selected.request_id] || ""}
                          onChange={(e) =>
                            setRejectReason((prev) => ({ ...prev, [selected.request_id]: e.target.value }))
                          }
                          placeholder="Reason for rejection…"
                          className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-red-500"
                        />
                        <Button
                          className="w-full bg-red-600 hover:bg-red-700"
                          onClick={() => {
                            const reason = (rejectReason[selected.request_id] || "").trim();
                            if (!reason) {
                              alert("Enter a rejection reason.");
                              return;
                            }
                            axios
                              .post(`${API}/authority/patta-request/reject`, { requestId: selected.request_id, reason })
                              .then((res) => {
                                if (res.data.status === "success") {
                                  alert("Request rejected.");
                                  fetchRequests();
                                } else alert(res.data.message || "Failed");
                              })
                              .catch(() => alert("Failed to reject"));
                          }}
                        >
                          Submit rejection
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>

                  <Dialog>
                    <DialogTrigger asChild>
                      <Button className="bg-emerald-600 hover:bg-emerald-700 text-white">
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Approve &amp; generate
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="bg-gray-900 border border-gray-800 text-white max-w-md">
                      <DialogHeader>
                        <DialogTitle>Approve subdivision</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="bg-gray-950 p-4 rounded-lg border border-gray-800 space-y-2 text-sm">
                          <p>
                            <span className="text-gray-500">Patta</span>{" "}
                            <span className="text-gray-200 font-mono">{selected.patta_number}</span>
                          </p>
                          <p>
                            <span className="text-gray-500">Owner</span>{" "}
                            <span className="text-gray-200">{selected.owner_name}</span>
                          </p>
                          <p>
                            <span className="text-gray-500">Requested area</span>{" "}
                            <span className="text-amber-300">{selected.requested_acres} Ac</span>
                          </p>
                        </div>
                        <div>
                          <label className="text-sm text-gray-300 block mb-2">Approved area (acres)</label>
                          <input 
                            type="number" 
                            step="0.01"
                            id={`area-${selected.request_id}`}
                            defaultValue={selected.requested_acres}
                            className="w-full bg-gray-800 border-gray-700 rounded-lg px-4 py-2 text-emerald-400 border focus:outline-none mb-3"
                          />
                          <label className="text-sm text-gray-300 block mb-2">Generated subdivision patta no.</label>
                          <div className="flex items-center gap-2 mb-3">
                            <input 
                              type="text" 
                              id={`patta-${selected.request_id}`}
                              defaultValue={
                                selected.new_patta_number ||
                                `${selected.patta_number}/SD-${SD_SUFFIX_POOL[0]}`
                              }
                              className="w-full bg-gray-800 border-gray-700 rounded-lg px-4 py-2 font-mono text-emerald-400 border focus:outline-none"
                            />
                            <Button 
                              type="button"
                              variant="outline"
                              className="border-gray-700 bg-gray-900 text-gray-400 shrink-0"
                              title={`Cycle suffix: A–Z, then AA–AZ, BA–BZ (${SD_SUFFIX_POOL.length} options)`}
                              onClick={() => {
                                const el = document.getElementById(`patta-${selected.request_id}`);
                                if (!el) return;
                                el.value = nextSubdivisionPatta(el.value, selected.patta_number);
                              }}
                            >
                              Next ({SD_SUFFIX_POOL.length})
                            </Button>
                          </div>
                          <label className="text-sm text-gray-300 block mb-2">Authority password</label>
                          <input 
                            type="password" 
                            id={`auth-pwd-${selected.request_id}`}
                            placeholder="Enter password…"
                            className="w-full bg-gray-800 border-gray-700 rounded-lg px-4 py-2 text-white border focus:outline-none"
                          />
                        </div>
                        <Button 
                          className="w-full bg-emerald-600 hover:bg-emerald-700"
                          onClick={() => {
                            const pwd = document.getElementById(`auth-pwd-${selected.request_id}`).value;
                            const approvedPatta = document.getElementById(`patta-${selected.request_id}`).value;
                            const approvedArea = document.getElementById(`area-${selected.request_id}`).value;
                              if (!pwd || !approvedPatta || !approvedArea) {
                              alert("Fill all fields.");
                              return;
                            }
                            axios
                              .post(`${API}/authority/patta-request/approve`, {
                                requestId: selected.request_id,
                                splitPatta: approvedPatta,
                                approvedArea: approvedArea,
                                password: pwd,
                              })
                              .then((res) => {
                              if (res.data.status === "success") {
                                  alert("Approved and generated.");
                                fetchRequests();
                                } else alert(res.data.message || "Failed");
                              })
                              .catch(() => alert("Failed to approve"));
                          }}
                        >
                          Confirm &amp; send to owner
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              ) : (
                <div className="rounded-lg border border-gray-800 bg-gray-900/40 px-4 py-3 text-center text-sm text-gray-500 uppercase tracking-widest">
                  {selected.status}
                </div>
              )}
            </div>
          )}
        </div>
        ) : null}
      </div>
    </DashboardLayout>
  );
}

function AddressBlock({ req }) {
  return (
    <div className="rounded-xl border border-slate-600/35 bg-gradient-to-br from-slate-950/80 to-gray-900/40 p-5">
      <div className="flex items-center gap-2 text-slate-400 text-xs font-semibold uppercase tracking-wider mb-3">
        <MapPin className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
        Address &amp; locality
      </div>
      <div className="space-y-2 text-sm">
        <p className="text-white text-base font-medium leading-snug">{req.village || "—"}</p>
        <p className="text-slate-300">{req.district || "—"}</p>
        <div className="pt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
          <span>
            Taluk: <span className="text-slate-400">{req.taluk || "—"}</span>
          </span>
          <span>
            Survey: <span className="text-slate-400 font-mono">{req.survey_number}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

const StatusBadge = ({ status }) => {
  let style = "text-yellow-500 border-yellow-500/50 bg-transparent";
  let label = status || "Pending";

  if (status === "Approved") {
    style = "text-green-400 border-green-500/55 bg-transparent";
  } else if (status && status.startsWith("Rejected")) {
    style = "text-red-400 border-red-500/55 bg-transparent";
    label = "Rejected";
  } else if (status === "Submitted" || status === "Under Process") {
    style = "text-blue-400 border-blue-500/55 bg-transparent";
  }

  return (
    <span title={status} className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md border ${style}`}>
      {label}
    </span>
  );
};
