import { useMemo, useState, useEffect } from "react";
import { Check, X, Calendar, User as UserIcon } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { AuthorityProcessTimeline } from "@/components/authority/AuthorityProcessTimeline";
import { MeetingLocationInline, trimLoc } from "@/lib/meetingLocationDisplay";
import { authorityNavItems } from "./authorityNav";

const DATE_12H_REGEX = /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[0-2])\/\d{4}\s(0[1-9]|1[0-2]):[0-5][0-9]\s(AM|PM)$/i;

const formatDateDisplay = (value?: string) => {
  const raw = String(value || "").trim();
  if (!raw) return "—";
  if (DATE_12H_REGEX.test(raw)) return raw.toUpperCase();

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

export default function AuthorityVerify() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [lockedDate, setLockedDate] = useState("");
  const [reviewReason, setReviewReason] = useState("");
  const [lockDateError, setLockDateError] = useState("");
  /** Required before approving registration — issues landscape SecureLandX certificate (optional logo in backend/static). */
  const [regDigitalSignAck, setRegDigitalSignAck] = useState(false);
  /** Required on scale approve — uploaded before POST /authority/scale-done */
  const [scaleGeotagFile, setScaleGeotagFile] = useState<File | null>(null);

  const API = getApiBase();
  const authorityName = useMemo(() => localStorage.getItem("authorityName") || "Authority", []);

  useEffect(() => {
    fetchRequests();
  }, []);

  const fetchRequests = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API}/authority/pending-requests`);
      if (res.data.status === "success") {
        setRequests(res.data.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleLockDate = async () => {
    if (!lockedDate) {
      alert("Please select 1 final date to lock.");
      return;
    }
    if (!DATE_12H_REGEX.test(lockedDate.trim())) {
      setLockDateError("Use this 12-hour format: DD/MM/YYYY hh:mm AM/PM");
      return;
    }
    setLockDateError("");
    
    try {
      const res = await axios.post(`${API}/authority/lock-date`, {
        req_id: selectedRequest.req_id,
        locked_date: lockedDate,
        actor: authorityName,
      });
      if (res.data.status === "success") {
        alert("Visit Officially Locked!");
        setSelectedRequest(null);
        setLockedDate("");
        fetchRequests();
      } else {
        alert("Error: " + res.data.message);
      }
    } catch (err) {
      console.error(err);
      alert("Failed to lock date.");
    }
  };

  const handleVisitDone = async (reqId: string) => {
    try {
      const res = await axios.post(`${API}/authority/visit-done`, { req_id: reqId, actor: authorityName });
      if (res.data.status === "success") {
        alert("Visit marked completed. Ask owner to submit documents.");
        fetchRequests();
      } else {
        alert("Error: " + res.data.message);
      }
    } catch (err) {
      console.error(err);
      alert("Failed to mark visit done.");
    }
  };

  const handleReviewDocs = async (reqId: string, decision: "approved" | "rejected", reason?: string) => {
    try {
      const payload: any = { req_id: reqId, decision, actor: authorityName };
      if (decision === "rejected") payload.reason = reason || "";

      const res = await axios.post(`${API}/authority/review-visit-docs`, payload);
      if (res.data.status === "success") {
        alert(res.data.message || (decision === "approved" ? "Documents approved." : "Documents rejected."));
        setReviewReason("");
        setSelectedRequest(null);
        fetchRequests();
      } else {
        alert("Error: " + res.data.message);
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || "Failed to review documents.");
    }
  };

  const handleScaleLock = async (reqId: string, locked: string) => {
    try {
      const res = await axios.post(`${API}/authority/scale-lock-date`, { req_id: reqId, locked_date: locked, actor: authorityName });
      if (res.data.status === "success") {
        alert("Scale verification date locked.");
        fetchRequests();
      } else alert("Error: " + res.data.message);
    } catch (e) {
      console.error(e);
      alert("Failed to lock scale date.");
    }
  };

  const handleScaleDone = async (
    req: { req_id: string; scale_geotag_image_url?: string },
    decision: "approved" | "rejected",
    reason?: string,
  ) => {
    const reqId = req.req_id;
    try {
      if (decision === "approved") {
        const hasUrl = String(req.scale_geotag_image_url || "").trim();
        if (!hasUrl && !scaleGeotagFile) {
          alert("Upload a site verification image (geotagged photo recommended) before approving.");
          return;
        }
        if (scaleGeotagFile) {
          const fd = new FormData();
          fd.append("req_id", reqId);
          fd.append("actor", authorityName);
          fd.append("file", scaleGeotagFile);
          const up = await axios.post(`${API}/authority/upload-scale-geotag`, fd, {
            headers: { "Content-Type": "multipart/form-data" },
          });
          if (up.data.status !== "success") {
            alert(up.data.message || "Image upload failed.");
            return;
          }
          setScaleGeotagFile(null);
        }
      }
      const payload: Record<string, unknown> = { req_id: reqId, decision, actor: authorityName };
      if (decision === "rejected") payload.reason = reason || "";
      const res = await axios.post(`${API}/authority/scale-done`, payload);
      if (res.data.status === "success") {
        alert(decision === "approved" ? "Scale verification approved. Advance payment is next (then registration scheduling)." : "Scale verification rejected.");
        fetchRequests();
      } else alert("Error: " + res.data.message);
    } catch (e) {
      console.error(e);
      alert("Failed to update scale verification.");
    }
  };

  const handleRegLock = async (reqId: string, locked: string) => {
    try {
      const res = await axios.post(`${API}/authority/registration-lock-date`, { req_id: reqId, locked_date: locked, actor: authorityName });
      if (res.data.status === "success") {
        alert("Registration date locked.");
        fetchRequests();
      } else alert("Error: " + res.data.message);
    } catch (e) {
      console.error(e);
      alert("Failed to lock registration date.");
    }
  };

  const handleRegDone = async (reqId: string, decision: "approved" | "rejected", reason?: string) => {
    try {
      const payload: Record<string, unknown> = { req_id: reqId, decision, actor: authorityName };
      if (decision === "rejected") payload.reason = reason || "";
      if (decision === "approved") payload.digital_sign_ack = true;
      const res = await axios.post(`${API}/authority/registration-done`, payload);
      if (res.data.status === "success") {
        setRegDigitalSignAck(false);
        alert(decision === "approved" ? "Registration approved. Ownership transferred and certificate issued." : "Registration rejected.");
        fetchRequests();
      } else alert("Error: " + res.data.message);
    } catch (e: unknown) {
      console.error(e);
      const ax = e as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || "Failed to complete registration step.");
    }
  };

  return (
    <DashboardLayout
      title="Document verification"
      subtitle="Monthly review — approve or reject submitted documents; one consolidated record per request (verified parties & land data)"
      navItems={authorityNavItems}
      role="authority"
    >
      <BackButton to="/authority/dashboard" />
      <div className="glass-card p-6 border border-gray-800">
        <h2 className="text-xl font-bold text-white mb-2">Pending verifications</h2>
        <p className="text-xs text-gray-500 mb-6">Review visit locks, submitted documents, scale, registration, and payments as they reach your queue.</p>
        
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
          </div>
        ) : requests.length === 0 ? (
          <div className="text-center py-20 bg-gray-900 border border-gray-800 rounded-xl">
            <p className="text-gray-400">No pending verification requests.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {requests.map(req => (
              <div key={req.req_id} className="bg-gray-800 border border-gray-700 rounded-xl p-5 flex flex-col md:flex-row justify-between items-center gap-4">
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-primary font-bold">{req.req_id}</span>
                    <span className="text-xs bg-yellow-500/20 text-yellow-500 px-2 py-1 rounded font-semibold">{req.status}</span>
                  </div>
                   <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-2 text-sm text-gray-300">
                     <div>
                       <span className="text-gray-500 block text-xs">Land ID</span>
                       <span className="font-medium text-white">{req.land_id}</span>
                     </div>
                     <div>
                       <span className="text-gray-500 block text-xs">Owner Name</span>
                       <span className="font-medium text-white">{req.owner_name}</span>
                     </div>
                     <div>
                       <span className="text-gray-500 block text-xs">Buyer Name</span>
                       <span className="font-medium text-white">{req.buyer_name}</span>
                     </div>
                     <div>
                       <span className="text-blue-500 block text-xs font-semibold">Target Area</span>
                       <span className="font-bold text-blue-400">{req.requested_acres ? `${req.requested_acres} Acres` : 'Full Land'}</span>
                     </div>
                  </div>
                  <AuthorityProcessTimeline row={req as unknown as Record<string, unknown>} compactDefault className="mt-3" />
                </div>
                
                <div className="shrink-0 w-full md:w-auto">
                    {req.status === "Visit Locked" ? (
                      <Button
                        className="w-full bg-green-600 hover:bg-green-700 text-white"
                        onClick={() => handleVisitDone(req.req_id)}
                      >
                        Mark Visit Done
                      </Button>
                    ) : req.status === "Documents Submitted" ? (
                      <Dialog>
                        <DialogTrigger asChild>
                          <Button
                            className="w-full md:w-auto bg-primary hover:bg-primary/80 text-black"
                            onClick={() => {
                              setSelectedRequest(req);
                              setReviewReason("");
                            }}
                          >
                            Review Documents & Transfer
                          </Button>
                        </DialogTrigger>
                        <DialogContent className="bg-gray-900 border-gray-800 text-white">
                          <DialogHeader>
                            <DialogTitle>Authority document verification (required)</DialogTitle>
                          </DialogHeader>
                          <div className="space-y-4 py-4">
                            <div className="bg-blue-500/10 border border-blue-500/20 text-blue-300 rounded-lg p-3 text-sm space-y-2">
                              <p>
                                You must choose <strong>Approve</strong> or <strong>Reject</strong>. Reject requires a reason. After approval, the <strong>buyer</strong> chooses the path on Status tracking:
                              </p>
                              <ul className="list-disc pl-4 space-y-1 text-blue-200/95 text-xs leading-relaxed">
                                <li>
                                  <strong className="text-blue-100">Approve &amp; proceed</strong> — advance (from live listing when set) → registration scheduling; no scale visit step.
                                </li>
                                <li>
                                  <strong className="text-blue-100">Request scale verification</strong> — you (land owner) approve or reject the scale path; if approved, the buyer proposes three scale dates, you pick two, authority locks one; after the visit, authority marks scale done; then advance is requested from the listing amounts; registration scheduling follows advance payment.
                                </li>
                              </ul>
                            </div>

                            <div className="grid grid-cols-1 gap-2 text-xs text-gray-300 bg-gray-800 p-4 rounded-xl">
                              <div className="flex items-center justify-between gap-3">
                                <span>Patta Doc</span>
                                {req.patta_doc_url ? (
                                  <a className="text-primary hover:underline" href={`${API}/uploads/${req.patta_doc_url}`} target="_blank" rel="noreferrer">
                                    Download
                                  </a>
                                ) : <span className="text-gray-500">—</span>}
                              </div>
                              <div className="flex items-center justify-between gap-3">
                                <span>EC Doc</span>
                                {req.ec_doc_url ? (
                                  <a className="text-primary hover:underline" href={`${API}/uploads/${req.ec_doc_url}`} target="_blank" rel="noreferrer">
                                    Download
                                  </a>
                                ) : <span className="text-gray-500">—</span>}
                              </div>
                              <div className="flex items-center justify-between gap-3">
                                <span>Chitta Doc</span>
                                {req.chitta_doc_url ? (
                                  <a className="text-primary hover:underline" href={`${API}/uploads/${req.chitta_doc_url}`} target="_blank" rel="noreferrer">
                                    Download
                                  </a>
                                ) : <span className="text-gray-500">—</span>}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <Button
                                className="w-full bg-green-600 hover:bg-green-700 text-white"
                                onClick={() => handleReviewDocs(req.req_id, "approved")}
                              >
                                Approve documents (verified)
                              </Button>
                              <div>
                                <Label className="text-sm text-gray-400 font-medium mb-1 block">Rejection Reason</Label>
                                <Input
                                  value={reviewReason}
                                  onChange={(e) => setReviewReason(e.target.value)}
                                  placeholder="Type reason for rejection..."
                                  className="bg-gray-800 border-gray-700"
                                />
                                <Button
                                  className="w-full mt-2"
                                  variant="outline"
                                  onClick={() => handleReviewDocs(req.req_id, "rejected", reviewReason)}
                                >
                                  Reject
                                </Button>
                              </div>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>
                    ) : req.status === "Pending Authority Lock" ? (
                      <Dialog>
                        <DialogTrigger asChild>
                          <Button 
                            className="w-full md:w-auto bg-primary hover:bg-primary/80" 
                            onClick={() => { setSelectedRequest(req); setLockedDate(""); }}
                          >
                            Review & Lock Date
                          </Button>
                        </DialogTrigger>
                        <DialogContent className="bg-gray-900 border-gray-800 text-white max-h-[min(92vh,620px)] overflow-y-auto sm:max-w-lg">
                          <DialogHeader>
                            <DialogTitle>Lock 1 Visit Date</DialogTitle>
                          </DialogHeader>
                          <div className="space-y-3 py-2">
                            <div className="bg-blue-500/10 border border-blue-500/20 text-blue-400 rounded-lg p-2.5 text-sm space-y-1">
                              {String(req.visit_authority_direct || "").trim() === "1" ? (
                                <p>
                                  This request uses <strong className="text-blue-200">authority-direct visit scheduling</strong>: choose exactly{" "}
                                  <strong>1</strong> slot from the <strong>buyer&apos;s three</strong> proposed dates (no owner shortlist).
                                </p>
                              ) : (
                                <p>
                                  Choose exactly <strong>1 final date</strong> from the <strong>owner&apos;s two slots</strong>. Meeting / site location is shown
                                  below for review.
                                </p>
                              )}
                              <p className="text-blue-200/80 text-xs">Signed in as {authorityName}.</p>
                            </div>

                            <div className="space-y-2 mt-1">
                              <Label className="text-sm text-gray-300">
                                {String(req.visit_authority_direct || "").trim() === "1"
                                  ? "Buyer proposals (pick 1)"
                                  : "Owner's slots (click one to lock)"}
                              </Label>
                              {String(req.visit_authority_direct || "").trim() === "1"
                                ? [req.date1, req.date2, req.date3].map((date: string, idx: number) =>
                                    date ? (
                                      <div key={idx}>
                                        <div
                                          onClick={() => {
                                            setLockedDate(date);
                                            setLockDateError("");
                                          }}
                                          className={`p-2.5 rounded-lg border flex items-start cursor-pointer transition-colors gap-2 ${
                                            lockedDate === date
                                              ? "bg-primary/20 border-primary text-primary"
                                              : "bg-gray-800 border-gray-700 hover:border-gray-500 text-gray-300"
                                          }`}
                                        >
                                          <div
                                            className={`w-5 h-5 rounded-full border flex shrink-0 justify-center items-center mt-0.5 ${
                                              lockedDate === date ? "bg-primary border-primary" : "border-gray-500"
                                            }`}
                                          >
                                            {lockedDate === date && <div className="w-2.5 h-2.5 bg-black rounded-full" />}
                                          </div>
                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                              <Calendar className="w-4 h-4 shrink-0" />
                                              <span className="font-medium text-sm">{formatDateDisplay(date)}</span>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    ) : null
                                  )
                                : (() => {
                                    const locO1 = trimLoc(req.owner_visit_location1);
                                    const locO2 = trimLoc(req.owner_visit_location2);
                                    const ownerSameLoc = Boolean(locO1 && locO2 && locO1 === locO2);
                                    const noLocations = !locO1 && !locO2;
                                    return (
                                      <>
                                        {[
                                          { date: req.owner_selected_date1, idx: 0 as const },
                                          { date: req.owner_selected_date2, idx: 1 as const },
                                        ].map(({ date, idx }) =>
                                          date ? (
                                            <div key={idx}>
                                              <div
                                                onClick={() => {
                                                  setLockedDate(date);
                                                  setLockDateError("");
                                                }}
                                                className={`p-2.5 rounded-lg border flex items-start cursor-pointer transition-colors gap-2 ${
                                                  lockedDate === date
                                                    ? "bg-primary/20 border-primary text-primary"
                                                    : "bg-gray-800 border-gray-700 hover:border-gray-500 text-gray-300"
                                                }`}
                                              >
                                                <div
                                                  className={`w-5 h-5 rounded-full border flex shrink-0 justify-center items-center mt-0.5 ${
                                                    lockedDate === date ? "bg-primary border-primary" : "border-gray-500"
                                                  }`}
                                                >
                                                  {lockedDate === date && <div className="w-2.5 h-2.5 bg-black rounded-full" />}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                  <div className="flex items-center gap-2">
                                                    <Calendar className="w-4 h-4 shrink-0" />
                                                    <span className="font-medium text-sm">{formatDateDisplay(date)}</span>
                                                  </div>
                                                  {!ownerSameLoc && !noLocations ? (
                                                    (idx === 0 ? locO1 : locO2) ? (
                                                      <div className="text-[11px] text-gray-400 mt-1.5 pl-6 leading-snug">
                                                        <span className="text-gray-500">Meeting place: </span>
                                                        <MeetingLocationInline value={idx === 0 ? locO1 : locO2} />
                                                      </div>
                                                    ) : (
                                                      <p className="text-[11px] text-amber-400/90 mt-1 pl-6">No location for this slot.</p>
                                                    )
                                                  ) : null}
                                                </div>
                                              </div>
                                            </div>
                                          ) : null
                                        )}
                                        {ownerSameLoc && locO1 ? (
                                          <div className="rounded-lg border border-gray-700/80 bg-gray-800/40 p-2.5 text-[11px] text-gray-400">
                                            <span className="text-gray-500">Meeting place: </span>
                                            <MeetingLocationInline value={locO1} />
                                          </div>
                                        ) : noLocations ? (
                                          <p className="text-[11px] text-amber-400/90 pl-1">No location on file (older request).</p>
                                        ) : null}
                                      </>
                                    );
                                  })()}
                            </div>

                            {lockDateError && <p className="text-xs text-red-400">{lockDateError}</p>}

                            <Button className="w-full mt-2 shrink-0" onClick={handleLockDate} disabled={!lockedDate}>
                              Confirm & Lock Date
                            </Button>
                          </div>
                        </DialogContent>
                      </Dialog>
                    ) : (
                      req.status === "Pending Scale Authority Lock" ? (
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button className="w-full md:w-auto bg-primary hover:bg-primary/80" onClick={() => { setSelectedRequest(req); setLockedDate(""); }}>
                              Lock Scale Date
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="bg-gray-900 border-gray-800 text-white">
                            <DialogHeader>
                              <DialogTitle>Lock 1 Scale Verification Date</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-3">
                              <Label className="text-sm text-gray-300">Owner Selected Dates (Click to choose)</Label>
                              {[req.owner_scale_selected_date1, req.owner_scale_selected_date2].map((d, idx) => d ? (
                                <div key={idx} onClick={() => setLockedDate(d)} className={`p-3 rounded-lg border flex items-center cursor-pointer ${lockedDate === d ? "bg-primary/20 border-primary text-primary" : "bg-gray-800 border-gray-700 hover:border-gray-500 text-gray-300"}`}>
                                  <div className={`w-5 h-5 rounded-full border mr-3 flex items-center justify-center ${lockedDate === d ? "bg-primary border-primary" : "border-gray-500"}`}>
                                    {lockedDate === d && <div className="w-2.5 h-2.5 bg-black rounded-full" />}
                                  </div>
                                  <Calendar className="w-4 h-4 mr-2" /> <span className="text-sm font-medium">{formatDateDisplay(d)}</span>
                                </div>
                              ) : null)}
                              <Button className="w-full" disabled={!lockedDate} onClick={() => handleScaleLock(req.req_id, lockedDate)}>
                                Confirm Scale Lock
                              </Button>
                            </div>
                          </DialogContent>
                        </Dialog>
                      ) : req.status === "Scale Visit Locked" ? (
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button
                              className="w-full md:w-auto bg-green-600 hover:bg-green-700 text-white"
                              onClick={() => {
                                setSelectedRequest(req);
                                setReviewReason("");
                                setScaleGeotagFile(null);
                              }}
                            >
                              Complete Scale Verification
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="bg-gray-900 border-gray-800 text-white">
                            <DialogHeader>
                              <DialogTitle>Scale Verification Decision</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-3">
                              <div className="text-sm text-gray-300">
                                Locked date: <b className="text-green-300">{formatDateDisplay(req.authority_scale_locked_date)}</b>
                              </div>
                              <p className="text-xs text-gray-400 leading-relaxed">
                                Before <strong className="text-gray-200">approve</strong>, upload a site verification image (geotagged photo recommended). Reject only
                                needs a reason.
                              </p>
                              {req.scale_geotag_image_url ? (
                                <a
                                  className="text-sm text-primary hover:underline inline-block"
                                  href={`${API}/uploads/${req.scale_geotag_image_url}`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  View uploaded verification image
                                </a>
                              ) : null}
                              <div className="space-y-1">
                                <Label className="text-sm text-gray-400">Site verification image</Label>
                                <Input
                                  type="file"
                                  accept="image/*"
                                  className="bg-gray-800 border-gray-700"
                                  onChange={(e) => setScaleGeotagFile(e.target.files?.[0] || null)}
                                />
                              </div>
                              <Button className="w-full bg-green-600 hover:bg-green-700" onClick={() => handleScaleDone(req, "approved")}>
                                Approve Scale Verification
                              </Button>
                              <div className="space-y-2">
                                <Label className="text-sm text-gray-400">Rejection reason</Label>
                                <Input value={reviewReason} onChange={(e) => setReviewReason(e.target.value)} className="bg-gray-800 border-gray-700" />
                                <Button variant="outline" className="w-full" onClick={() => handleScaleDone(req, "rejected", reviewReason)}>
                                  Reject
                                </Button>
                              </div>
                            </div>
                          </DialogContent>
                        </Dialog>
                      ) : req.status === "Pending Registration Authority Lock" ? (
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button className="w-full md:w-auto bg-primary hover:bg-primary/80" onClick={() => { setSelectedRequest(req); setLockedDate(""); }}>
                              Lock Registration Date
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="bg-gray-900 border-gray-800 text-white">
                            <DialogHeader>
                              <DialogTitle>Lock 1 Registration Date</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-3">
                              <Label className="text-sm text-gray-300">Owner Selected Dates (Click to choose)</Label>
                              {[req.owner_reg_selected_date1, req.owner_reg_selected_date2].map((d, idx) => d ? (
                                <div key={idx} onClick={() => setLockedDate(d)} className={`p-3 rounded-lg border flex items-center cursor-pointer ${lockedDate === d ? "bg-primary/20 border-primary text-primary" : "bg-gray-800 border-gray-700 hover:border-gray-500 text-gray-300"}`}>
                                  <div className={`w-5 h-5 rounded-full border mr-3 flex items-center justify-center ${lockedDate === d ? "bg-primary border-primary" : "border-gray-500"}`}>
                                    {lockedDate === d && <div className="w-2.5 h-2.5 bg-black rounded-full" />}
                                  </div>
                                  <Calendar className="w-4 h-4 mr-2" /> <span className="text-sm font-medium">{formatDateDisplay(d)}</span>
                                </div>
                              ) : null)}
                              <Button className="w-full" disabled={!lockedDate} onClick={() => handleRegLock(req.req_id, lockedDate)}>
                                Confirm Registration Lock
                              </Button>
                            </div>
                          </DialogContent>
                        </Dialog>
                      ) : req.status === "Registration Locked" ? (
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button
                              className="w-full md:w-auto bg-green-600 hover:bg-green-700 text-white"
                              onClick={() => {
                                setSelectedRequest(req);
                                setReviewReason("");
                                setRegDigitalSignAck(false);
                              }}
                            >
                              Complete Registration
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="bg-gray-900 border-gray-800 text-white max-w-lg">
                            <DialogHeader>
                              <DialogTitle>Complete registration & issue certificate</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-4">
                              <div className="text-sm text-gray-300">
                                Locked registration slot:{" "}
                                <b className="text-green-300">{formatDateDisplay(req.authority_reg_locked_date)}</b>
                              </div>
                              <p className="text-xs text-gray-400 leading-relaxed border border-gray-700 rounded-lg p-3 bg-gray-800/50">
                                The <strong className="text-gray-300">final certificate</strong> is generated only when you approve here (after the
                                buyer has completed total payment and the registration slot is locked). It is a{" "}
                                <strong className="text-gray-300">landscape</strong> PDF-style PNG with SecureLandX header (optional logo:{" "}
                                <code className="text-gray-500">backend/static/certificate_logo.png</code>), transfer details, and your digital
                                signature line. It is <strong className="text-gray-300">for reference only</strong> — use TN e‑Services for official
                                patta transfer.
                              </p>
                              <a
                                href="https://eservices.tn.gov.in/eservicesnew/index.html"
                                target="_blank"
                                rel="noreferrer"
                                className="text-sm text-sky-400 hover:underline block"
                              >
                                TN e‑Services — patta &amp; revenue services (opens in new tab)
                              </a>
                              <div className="flex items-start gap-3 rounded-lg border border-emerald-500/35 bg-emerald-950/25 p-3">
                                <Checkbox
                                  id="reg-digital-sign"
                                  checked={regDigitalSignAck}
                                  onCheckedChange={(v) => setRegDigitalSignAck(v === true)}
                                  className="mt-0.5 border-emerald-400 data-[state=checked]:bg-emerald-600"
                                />
                                <label htmlFor="reg-digital-sign" className="text-sm text-gray-200 leading-snug cursor-pointer select-none">
                                  I confirm <strong className="text-white">digital signature</strong> as the issuing authority (
                                  {authorityName}). I have reviewed the transfer and authorize certificate issuance.
                                </label>
                              </div>
                              <Button
                                className="w-full bg-green-600 hover:bg-green-700"
                                disabled={!regDigitalSignAck}
                                onClick={() => handleRegDone(req.req_id, "approved")}
                              >
                                Approve registration &amp; issue certificate
                              </Button>
                              <div className="space-y-2 pt-2 border-t border-gray-700">
                                <Label className="text-sm text-gray-400">Rejection reason</Label>
                                <Input
                                  value={reviewReason}
                                  onChange={(e) => setReviewReason(e.target.value)}
                                  className="bg-gray-800 border-gray-700"
                                  placeholder="Required if rejecting"
                                />
                                <Button variant="outline" className="w-full" onClick={() => handleRegDone(req.req_id, "rejected", reviewReason)}>
                                  Reject registration
                                </Button>
                              </div>
                              {req.certificate_url ? (
                                <a
                                  className="text-primary underline text-sm inline-block"
                                  href={`${API}/uploads/${req.certificate_url}`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Download certificate
                                </a>
                              ) : null}
                            </div>
                          </DialogContent>
                        </Dialog>
                      ) : (
                        <Button variant="outline" disabled className="w-full border-gray-700 opacity-50 text-gray-400">
                          No action
                        </Button>
                      )
                    )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
