import { MapPin, FileCheck, Eye, QrCode, Copy, ShieldCheck, X } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { useState, useEffect } from "react";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import QRCode from "react-qr-code";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ownerNavItems as navItems } from "./ownerNav";

export default function MyLands() {
  const [lands, setLands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedLand, setSelectedLand] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);

  const ownerName = localStorage.getItem("ownerName") || "Unknown Owner";
  const API = getApiBase();

  useEffect(() => {
    const fetchLands = async () => {
      try {
        const res = await axios.post(`${API}/owner/my-live-lands`, { ownerName });
        if (res.data.status === "success") {
          setLands(res.data.data);
        }
      } catch (err) {
        console.error("Failed to fetch lands", err);
      } finally {
        setLoading(false);
      }
    };
    fetchLands();
  }, [ownerName]);

  const openDetails = (land) => {
    setSelectedLand(land);
    setDetailsOpen(true);
  };

  const openQR = (land) => {
    setSelectedLand(land);
    setQrOpen(true);
  };

  const openDocs = (land) => {
    setSelectedLand(land);
    setDocsOpen(true);
  };

  const landRecordEntries = (land) => {
    const rec = land?.land_record;
    if (!rec || typeof rec !== "object") return [];
    return Object.entries(rec).filter(([k, v]) => String(v ?? "").trim() !== "");
  };

  const hasDocs = (land) => {
    // Future-proof: backend may send these later (patta/ec/chitta etc)
    const urls = [
      land?.patta_doc_url,
      land?.ec_doc_url,
      land?.chitta_doc_url,
      land?.documents?.patta,
      land?.documents?.ec,
      land?.documents?.chitta,
    ].filter(Boolean);
    return urls.length > 0;
  };

  return (
    <DashboardLayout
      title="My Registered Lands"
      subtitle="View and manage all lands registered under your ownership"
      navItems={navItems}
      role="owner"
    >
      <BackButton to="/owner/dashboard" />

      {/* View Details — DialogContent + ! overrides (same portal path as QR modal); avoids custom Content animate opacity bug (black screen) */}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent
          className={cn(
            /* Stack above overlay (z-[100]); opaque surface so backdrop never reads through */
            "isolate !z-[120] gap-0 overflow-hidden border border-gray-700 bg-gray-950 p-0 text-neutral-50 shadow-2xl sm:rounded-xl",
            "!left-[50%] !top-[max(0.5rem,env(safe-area-inset-top,0px))] !translate-x-[-50%] !translate-y-0",
            "!flex !max-h-[calc(100vh-1rem)] !w-[min(calc(100vw-1rem),48rem)] !max-w-3xl !flex-col",
            "!opacity-100 !shadow-[0_25px_50px_-12px_rgba(0,0,0,0.85)] !animate-none motion-reduce:transition-none",
            "[&>button]:z-10 [&>button]:text-neutral-200 [&>button]:hover:text-white",
          )}
        >
            <DialogHeader className="shrink-0 border-b border-gray-700 bg-gray-950 px-5 pb-3 pt-5 pr-14 sm:px-6 sm:pt-6">
              <DialogTitle className="flex items-center gap-2">
                <Eye className="h-5 w-5 shrink-0 text-green-400" />
                Land Details
              </DialogTitle>
            </DialogHeader>
            {selectedLand ? (
              <div
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-gray-950 px-5 pb-6 pt-4 sm:px-6 [scrollbar-gutter:stable] [&::-webkit-scrollbar]:w-3 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-track]:bg-gray-900 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-500 hover:[&::-webkit-scrollbar-thumb]:bg-gray-400"
                style={{
                  maxHeight: "calc(100vh - 7.5rem)",
                  WebkitOverflowScrolling: "touch",
                  scrollbarWidth: "thin",
                  scrollbarColor: "#9ca3af #030712",
                }}
              >
                <div className="space-y-4">
                  <div className="rounded-xl border border-green-500/20 bg-green-500/10 p-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div className="space-y-1">
                        <div className="text-xs text-green-200/90">Land ID</div>
                        <div className="font-mono text-lg font-bold text-green-300">{selectedLand.land_id}</div>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-gray-300">
                        <ShieldCheck className="h-4 w-4 text-green-400" />
                        Status: <span className="font-semibold text-green-300">{selectedLand.status || "Active"}</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                      <div className="mb-1 text-xs text-gray-400">Survey No</div>
                      <div className="font-mono text-sm text-gray-100">{selectedLand.survey_no || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                      <div className="mb-1 text-xs text-gray-400">Patta No</div>
                      <div className="font-mono text-sm text-gray-100">{selectedLand.patta_no || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                      <div className="mb-1 text-xs text-gray-400">Owner</div>
                      <div className="text-sm font-semibold text-gray-100">{selectedLand.owner_name || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                      <div className="mb-1 text-xs text-gray-400">District</div>
                      <div className="text-sm text-gray-100">{selectedLand.district || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                      <div className="mb-1 text-xs text-gray-400">Village</div>
                      <div className="text-sm text-gray-100">{selectedLand.village || "—"}</div>
                    </div>
                    <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                      <div className="mb-1 text-xs text-gray-400">Area</div>
                      <div className="text-sm text-gray-100">{selectedLand.area || "—"}</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                    <div className="mb-2 text-xs text-gray-400">Description</div>
                    <div className="whitespace-pre-wrap text-sm text-gray-100">
                      {selectedLand.description || "—"}
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-800 bg-gray-950/60 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-semibold text-white">Full land record (reference)</div>
                      <Button
                        variant="outline"
                        className="shrink-0 border-gray-600 text-gray-100 hover:bg-gray-800"
                        onClick={() => {
                          const rec = selectedLand.land_record || {};
                          navigator.clipboard.writeText(JSON.stringify(rec, null, 2));
                        }}
                      >
                        <Copy className="mr-2 h-4 w-4" /> Copy JSON
                      </Button>
                    </div>
                    {landRecordEntries(selectedLand).length === 0 ? (
                      <div className="text-sm text-gray-400">No reference record fields available yet.</div>
                    ) : (
                      <div className="space-y-2">
                        {landRecordEntries(selectedLand).map(([k, v]) => (
                          <div
                            key={k}
                            className="flex flex-col gap-1 border-b border-gray-700/90 pb-2 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                          >
                            <div className="min-w-0 shrink-0 text-xs text-gray-400 sm:max-w-[45%]">{k}</div>
                            <div className="min-w-0 break-words text-xs text-gray-100 sm:max-w-[55%] sm:text-right">
                              {String(v)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
        </DialogContent>
      </Dialog>

      {/* QR Modal (stylish background) */}
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="bg-gray-950 border border-gray-800 text-white max-w-xl p-0 overflow-hidden [&>button]:hidden">
          <div className="relative">
            <div className="absolute inset-0 opacity-80">
              <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-purple-500/25 blur-3xl animate-pulse" />
              <div className="absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-green-500/20 blur-3xl animate-pulse" />
              <div className="absolute inset-0 opacity-[0.10] bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.18)_1px,transparent_1px)] [background-size:22px_22px]" />
            </div>

            <div className="relative p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-gray-400">SecureLandX Digital Pass</div>
                  <div className="text-xl font-bold mt-1 flex items-center gap-2">
                    <QrCode className="w-5 h-5 text-purple-300" />
                    Scan to view details
                  </div>
                  {selectedLand ? (
                    <div className="mt-2 text-xs text-gray-300">
                      Land: <span className="font-mono text-green-300">{selectedLand.land_id}</span>
                      {" "}• Survey: <span className="font-mono">{selectedLand.survey_no}</span>
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="rounded-full border border-white/15 bg-white/5 p-2 text-gray-300 transition hover:bg-white/10 hover:text-white"
                  onClick={() => setQrOpen(false)}
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {selectedLand ? (
                <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                  <div className="rounded-2xl bg-white p-4 inline-flex items-center justify-center">
                    <QRCode
                      value={JSON.stringify({
                        LandID: selectedLand.land_id,
                        SurveyNo: selectedLand.survey_no,
                        PattaNo: selectedLand.patta_no,
                        Owner: selectedLand.owner_name,
                        District: selectedLand.district,
                        Village: selectedLand.village,
                        Status: "VERIFIED BY SECURELANDX",
                      })}
                      size={220}
                    />
                  </div>

                  <div className="space-y-3">
                    <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-4">
                      <div className="text-xs text-gray-500">How to verify</div>
                      <div className="text-sm text-gray-200 mt-1 leading-relaxed">
                       When the QR code is scanned on the Buyer Portal / QR Verify page, the corresponding land record details are automatically displayed.</div>
                    </div>

                    <Button
                      className="w-full bg-purple-600 hover:bg-purple-700"
                      onClick={() => {
                        navigator.clipboard.writeText(selectedLand.land_id);
                        alert("Land ID copied");
                      }}
                    >
                      <Copy className="w-4 h-4 mr-2" />
                      Copy Land ID
                    </Button>

                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Documents Modal (only when available) */}
      <Dialog open={docsOpen} onOpenChange={setDocsOpen}>
        <DialogContent className="bg-gray-900 border border-gray-800 text-white max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-blue-300" />
              Documents
            </DialogTitle>
          </DialogHeader>
          {selectedLand ? (
            hasDocs(selectedLand) ? (
              <div className="text-sm text-gray-200">
                Documents available. (Backend will provide URLs in document phase — we’ll render them here.)
              </div>
            ) : (
              <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-4 text-sm text-gray-300">
                Documents not available yet. Document phase varappo automatically inga show aagum.
              </div>
            )
          ) : null}
        </DialogContent>
      </Dialog>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-green-500"></div>
        </div>
      ) : lands.length === 0 ? (
        <div className="text-center py-20 bg-gray-900 border border-gray-800 rounded-xl space-y-3">
          <p className="text-gray-400">No live listings found for your account yet.</p>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            After a patta split is approved and published, your land appears here. Use <span className="text-gray-400">Patta request</span> in the side menu if you need to start a split.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {lands.map((land) => (
            <div key={land.land_id} className="bg-gray-900 border border-gray-800 rounded-xl p-6 hover:border-green-500 transition-all">
              
              {/* Top Section */}
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <h3 className="text-lg font-semibold text-white">
                    Land ID: {land.land_id} | Survey No: {land.survey_no}
                  </h3>
                  <p className="text-sm text-gray-400 flex items-center gap-2">
                    <MapPin className="w-4 h-4" />
                    {land.district} • {land.taluk} Taluk • {land.village} Village
                  </p>
                </div>

                <span className={`px-3 py-1 text-xs rounded-full border bg-green-500/10 text-green-400 border-green-500/30`}>
                  {land.status}
                </span>
              </div>

              {/* Divider */}
              <div className="border-t border-gray-800 my-4" />

              {/* Land Details Grid */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <p className="text-gray-400">Owner Name</p>
                  <p className="text-white font-medium">{land.owner_name}</p>
                </div>
                <div>
                  <p className="text-gray-400">Patta Number</p>
                  <p className="text-white font-medium">{land.patta_no}</p>
                </div>
                <div>
                  <p className="text-gray-400">Area Size</p>
                  <p className="text-white font-medium">
                    {land.area.split(' ')[0]} <b className="text-green-400 font-bold bg-green-500/10 px-1 py-0.5 rounded uppercase tracking-wider text-xs">ACRES</b>
                  </p>
                </div>
                <div>
                  <p className="text-gray-400">Registered On</p>
                  <p className="text-white font-medium text-xs mt-0.5">{land.date_added || "-"}</p>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap gap-3 mt-6">
                <button
                  onClick={() => openDetails(land)}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-700 text-sm text-gray-300 hover:border-green-500 hover:text-green-400 transition"
                >
                  <Eye className="w-4 h-4" />
                  View Details
                </button>

                <button
                  onClick={() => openDocs(land)}
                  disabled={!hasDocs(land)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg border text-sm transition ${
                    hasDocs(land)
                      ? "border-gray-700 text-gray-300 hover:border-blue-500 hover:text-blue-400"
                      : "border-gray-800 text-gray-500 cursor-not-allowed opacity-60"
                  }`}
                  title={hasDocs(land) ? "View documents" : "Documents not available yet"}
                >
                  <FileCheck className="w-4 h-4" />
                  Documents
                </button>

                <button
                  onClick={() => openQR(land)}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-700 text-sm text-gray-300 hover:border-purple-500 hover:text-purple-400 transition"
                >
                  <QrCode className="w-4 h-4" />
                  Show QR
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
