import { Fragment, useState, useEffect, useMemo } from "react";
import { LayoutDashboard, Map, FileText, Check, Calendar, User as UserIcon, RotateCcw, Download, ChevronDown, ChevronUp, CheckCircle, Circle } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import StatusBadge from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { downloadAdvanceReceiptTxt, downloadTotalReceiptTxt, parseAdvanceReceiptJson } from "@/lib/advanceReceipt";
import { ownerNavItems as navItems } from "./ownerNav";
import { TRANSFER_TIMELINE_STEPS, getTransferTimelineIndex, getOwnerStepDecisionLines } from "@/lib/transferTimeline";
const DATE_12H_REGEX = /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[0-2])\/\d{4}\s(0[1-9]|1[0-2]):[0-5][0-9]\s(AM|PM)$/i;

const formatDateDisplay = (value?: string) => {
  const raw = String(value || "").trim();
  if (!raw) return "—";

  // Already manual 12-hour format
  if (/^\d{2}\/\d{2}\/\d{4}\s\d{2}:\d{2}\s(AM|PM)$/i.test(raw)) return raw.toUpperCase();

  // Handle older ISO values from existing rows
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

/** Two slot indices with non-empty values (same date/time twice is allowed if buyer proposed identical slots). */
function ownerPickReady(pick: number[], three: string[]): boolean {
  if (pick.length !== 2) return false;
  const a = String(three[pick[0]] ?? "").trim();
  const b = String(three[pick[1]] ?? "").trim();
  return Boolean(a && b);
}

function reschedulePhaseForStatus(status: string): "scale" | "registration" | null {
  if (["Scale Dates Proposed", "Pending Scale Authority Lock", "Scale Visit Locked"].includes(status)) return "scale";
  if (["Registration Dates Proposed", "Pending Registration Authority Lock", "Registration Locked"].includes(status))
    return "registration";
  return null;
}

const OwnerRequests = () => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedReqId, setExpandedReqId] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  /** Owner-entered meeting / site location (duplicated on submit for API fields). */
  const [visitLocation, setVisitLocation] = useState("");
  const [dateError, setDateError] = useState("");
  const [docPatta, setDocPatta] = useState<File | null>(null);
  const [docEC, setDocEC] = useState<File | null>(null);
  const [docChitta, setDocChitta] = useState<File | null>(null);
  /** After registration date is locked: owner may set/override total balance due (mirrors request-advance). */
  const [totalAmount, setTotalAmount] = useState("");
  /** Slot indices 0|1|2 — not raw date strings (identical times on three rows broke selection). */
  const [scaleOwnerPick, setScaleOwnerPick] = useState<number[]>([]);
  const [regOwnerPick, setRegOwnerPick] = useState<number[]>([]);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleRow, setRescheduleRow] = useState<Record<string, unknown> | null>(null);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [rescheduleBusy, setRescheduleBusy] = useState(false);
  const [scalePathRejectReason, setScalePathRejectReason] = useState("");
  const [rewindBusy, setRewindBusy] = useState<string | null>(null);

  const ownerName = localStorage.getItem("ownerName") || "Unknown Owner";
  const API = getApiBase();

  useEffect(() => {
    fetchRequests();
  }, [ownerName]);

  const fetchRequests = async () => {
    try {
      setLoading(true);
      const res = await axios.post(`${API}/owner/sell-requests`, { ownerName });
      if (res.data.status === "success") {
        setRequests(res.data.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const activeList = useMemo(
    () => requests.filter((r: { status?: string }) => r.status !== "Ownership Transferred"),
    [requests],
  );
  const transferredList = useMemo(
    () => requests.filter((r: { status?: string }) => r.status === "Ownership Transferred"),
    [requests],
  );

  const toggleDateSelection = (date: string) => {
    if (selectedDates.includes(date)) {
      const next = selectedDates.filter((d) => d !== date);
      setSelectedDates(next);
      if (next.length !== 2) {
        setVisitLocation("");
      }
      return;
    }
    if (selectedDates.length >= 2) return;
    setSelectedDates([...selectedDates, date]);
  };

  const handleApproveDates = async () => {
    const effectiveDates = selectedDates;
    if (effectiveDates.length !== 2) {
      alert("You must select exactly 2 dates for the Authority to review.");
      return;
    }
    if (!effectiveDates.every((d) => DATE_12H_REGEX.test(d))) {
      setDateError("Use 12-hour format: DD/MM/YYYY hh:mm AM/PM");
      return;
    }
    setDateError("");
    const loc = visitLocation.trim();
    if (loc.length < 3) {
      alert("Enter where the site visit should happen (at least 3 characters).");
      return;
    }

    try {
      const res = await axios.post(`${API}/owner/sell-request/select-dates`, {
        req_id: selectedRequest.req_id,
        selected_dates: effectiveDates,
        visit_location1: loc,
        visit_location2: loc,
        actor: ownerName,
      });
      if (res.data.status === "success") {
        alert("Success! Dates and location submitted to Authority.");
        setSelectedRequest(null);
        setSelectedDates([]);
        setVisitLocation("");
        fetchRequests();
      } else {
        alert("Error: " + res.data.message);
      }
    } catch (err) {
      console.error(err);
      alert("Failed to submit dates.");
    }
  };

  const handleSubmitDocs = async () => {
    if (!selectedRequest?.req_id) return;
    if (!docPatta || !docEC || !docChitta) {
      alert("Please upload patta, EC, and chitta documents.");
      return;
    }
    try {
      const fd = new FormData();
      fd.append("req_id", selectedRequest.req_id);
      fd.append("actor", ownerName);
      fd.append("patta_doc", docPatta);
      fd.append("ec_doc", docEC);
      fd.append("chitta_doc", docChitta);
      const res = await axios.post(`${API}/owner/submit-visit-docs`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 120000,
      });
      if (res.data.status === "success") {
        alert("Documents submitted. Authority will review.");
        setDocPatta(null);
        setDocEC(null);
        setDocChitta(null);
        setSelectedRequest(null);
        fetchRequests();
      } else {
        alert("Failed to submit documents: " + (res.data.message || "Unknown error"));
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      const msg =
        typeof ax.response?.data?.message === "string" && ax.response.data.message
          ? ax.response.data.message
          : ax.message || "Failed to submit documents.";
      alert(msg);
    }
  };

  const handleRequestAdvance = async (reqRow?: any) => {
    const req = reqRow || selectedRequest;
    if (!req?.req_id) {
      alert("No request selected.");
      return;
    }
    const def = String((req as { default_advance_amount?: string }).default_advance_amount || "").trim();
    try {
      const res = await axios.post(`${API}/owner/request-advance`, {
        req_id: String(req.req_id).trim(),
        /** Empty lets the server apply live listing / patta split advance (same as enrich default). */
        amount: def || "",
        actor: ownerName,
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Request sent to buyer.");
        setSelectedRequest(null);
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: any) {
      console.error(err);
      const msg = err?.response?.data?.message;
      alert(typeof msg === "string" && msg ? msg : "Failed.");
    }
  };

  const handleRequestTotal = async (reqRow?: { req_id?: string }, opts?: { useListingBalance?: boolean }) => {
    const req = reqRow || selectedRequest;
    if (!req?.req_id) {
      alert("No request selected. Close the dialog and open it again.");
      return;
    }
    const useBal = Boolean(opts?.useListingBalance);
    const amount = String(totalAmount || "").trim();
    if (!useBal && !amount) {
      alert("Enter the balance amount, or use “Apply listing balance”.");
      return;
    }
    try {
      const res = await axios.post(`${API}/owner/request-total`, {
        req_id: String(req.req_id).trim(),
        actor: ownerName,
        ...(useBal ? { use_listing_balance: true } : { amount }),
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Total amount updated. Buyer can pay from Total payment page.");
        setTotalAmount("");
        setSelectedRequest(null);
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } } };
      alert(typeof ax.response?.data?.message === "string" && ax.response.data.message ? ax.response.data.message : "Failed to set total amount.");
    }
  };

  const handleConfirmAdvance = async (reqId: string) => {
    try {
      const res = await axios.post(`${API}/owner/confirm-advance`, {
        req_id: reqId,
        actor: ownerName,
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Confirmed.");
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err) {
      console.error(err);
      alert("Failed to confirm advance.");
    }
  };

  const handleRewindStep = async (reqId: string, steps = 1) => {
    const msg =
      steps > 1
        ? `Apply reconsideration (${steps} steps)? The workflow moves back and the buyer may need to act again.`
        : "Apply reconsideration? The workflow moves one step back and the buyer may need to act again.";
    if (!window.confirm(msg)) return;
    setRewindBusy(String(reqId));
    try {
      const res = await axios.post(`${API}/owner/sell-request/rewind-step`, {
        req_id: String(reqId).trim(),
        actor: ownerName,
        steps,
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Updated.");
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } } };
      alert(typeof ax.response?.data?.message === "string" && ax.response.data.message ? ax.response.data.message : "Could not apply reconsideration.");
    } finally {
      setRewindBusy(null);
    }
  };

  const handleRespondScalePath = async (reqId: string, decision: "approve" | "reject") => {
    if (decision === "reject" && scalePathRejectReason.trim().length < 2) {
      alert("Enter a short reason to reject (at least 2 characters).");
      return;
    }
    try {
      const res = await axios.post(`${API}/owner/respond-scale-path`, {
        req_id: String(reqId).trim(),
        decision,
        actor: ownerName,
        reason: decision === "reject" ? scalePathRejectReason.trim() : "",
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Updated.");
        setScalePathRejectReason("");
        setSelectedRequest(null);
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || "Failed to respond.");
    }
  };

  const handleConfirmTotal = async (reqId: string) => {
    try {
      const res = await axios.post(`${API}/owner/confirm-total`, {
        req_id: reqId,
        actor: ownerName,
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Confirmed. Authority can complete registration.");
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || "Failed to confirm total payment.");
    }
  };

  const toggleScaleOwnerPick = (slotIndex: number) => {
    setScaleOwnerPick((prev) => {
      if (prev.includes(slotIndex)) return prev.filter((i) => i !== slotIndex);
      if (prev.length >= 2) return prev;
      return [...prev, slotIndex];
    });
  };

  const toggleRegOwnerPick = (slotIndex: number) => {
    setRegOwnerPick((prev) => {
      if (prev.includes(slotIndex)) return prev.filter((i) => i !== slotIndex);
      if (prev.length >= 2) return prev;
      return [...prev, slotIndex];
    });
  };

  const handleOwnerScaleSelect = async (reqId: string) => {
    if (!selectedRequest) return;
    if (scaleOwnerPick.length !== 2) {
      alert("Select exactly 2 slots (tap two rows or use a quick pair).");
      return;
    }
    const slots = [
      String(selectedRequest.scale_date1 ?? "").trim(),
      String(selectedRequest.scale_date2 ?? "").trim(),
      String(selectedRequest.scale_date3 ?? "").trim(),
    ];
    const selected_dates = scaleOwnerPick.map((i) => slots[i]);
    if (selected_dates.length !== 2 || selected_dates.some((s) => !String(s || "").trim())) {
      alert("Select two valid slots.");
      return;
    }
    try {
      const res = await axios.post(`${API}/owner/scale-select-dates`, {
        req_id: reqId,
        selected_dates,
        actor: ownerName,
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Submitted to authority.");
        setSelectedRequest(null);
        setScaleOwnerPick([]);
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || "Failed to submit scale dates.");
    }
  };

  const handleOwnerRegSelect = async (reqId: string) => {
    if (!selectedRequest) return;
    if (regOwnerPick.length !== 2) {
      alert("Select exactly 2 slots (tap two rows or use a quick pair).");
      return;
    }
    const slots = [
      String(selectedRequest.reg_date1 ?? "").trim(),
      String(selectedRequest.reg_date2 ?? "").trim(),
      String(selectedRequest.reg_date3 ?? "").trim(),
    ];
    const selected_dates = regOwnerPick.map((i) => slots[i]);
    if (selected_dates.length !== 2 || selected_dates.some((s) => !String(s || "").trim())) {
      alert("Select two valid slots.");
      return;
    }
    try {
      const res = await axios.post(`${API}/owner/registration-select-dates`, {
        req_id: reqId,
        selected_dates,
        actor: ownerName,
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Submitted to authority.");
        setSelectedRequest(null);
        setRegOwnerPick([]);
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: unknown) {
      console.error(err);
      const ax = err as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || "Failed to submit registration dates.");
    }
  };

  const submitReschedule = async () => {
    if (!rescheduleRow?.req_id) return;
    const phase = reschedulePhaseForStatus(String(rescheduleRow.status || ""));
    const reason = rescheduleReason.trim();
    if (!phase) return;
    if (reason.length < 3) {
      alert("Enter a short reason so the buyer understands (at least 3 characters).");
      return;
    }
    setRescheduleBusy(true);
    try {
      const res = await axios.post(`${API}/owner/reschedule-transfer-step`, {
        req_id: rescheduleRow.req_id,
        actor: ownerName,
        phase,
        reason,
      });
      if (res.data.status === "success") {
        alert(res.data.message || "Rescheduled.");
        setRescheduleOpen(false);
        setRescheduleRow(null);
        setRescheduleReason("");
        fetchRequests();
      } else {
        alert(res.data.message || "Failed.");
      }
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } } };
      alert(ax.response?.data?.message || "Failed to reschedule.");
    } finally {
      setRescheduleBusy(false);
    }
  };

  return (
    <DashboardLayout
      title="Sell Requests"
      subtitle="Review incoming purchase requests and approve visit dates"
      navItems={navItems}
      role="owner"
    >
      <BackButton to="/owner/dashboard" />
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
        <div className="glass-card p-4 text-center transition-transform duration-300 hover:scale-[1.02]">
          <p className="text-2xl font-bold text-foreground">{activeList.length}</p>
          <p className="text-xs text-muted-foreground">Active pipeline</p>
        </div>
        <div className="glass-card p-4 text-center transition-transform duration-300 hover:scale-[1.02]">
          <p className="text-2xl font-bold text-warning">
            {requests.filter((r) => r.status === "Pending Owner Review").length}
          </p>
          <p className="text-xs text-muted-foreground">Pending your review</p>
        </div>
        <div className="glass-card p-4 text-center transition-transform duration-300 hover:scale-[1.02]">
          <p className="text-2xl font-bold text-emerald-400">{transferredList.length}</p>
          <p className="text-xs text-muted-foreground">Transferred</p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-green-500"></div>
        </div>
      ) : requests.length === 0 ? (
        <div className="text-center py-20 bg-gray-900 border border-gray-800 rounded-xl">
          <p className="text-gray-400">No sell requests received yet.</p>
        </div>
      ) : (
        <>
          {/* Active requests — simple list; expand row for ordered timeline */}
          <div className="glass-card overflow-hidden">
            <div className="p-4 border-b border-border">
              <h2 className="text-lg font-semibold text-foreground">Active sell requests</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Use the arrow to open the transfer timeline. Completed transfers are listed below.
              </p>
            </div>
            {activeList.length === 0 ? (
              <div className="p-10 text-center text-muted-foreground text-sm">No active requests — all are transferred or none in progress.</div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-secondary/30">
                    <th className="text-left text-sm font-medium text-muted-foreground p-2 w-12" aria-label="Expand timeline" />
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Request ID</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Buyer Info</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Land ID</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Status</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Submitted</th>
                    <th className="text-left text-sm font-medium text-muted-foreground p-4">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {activeList.map((request) => (
                    <Fragment key={request.req_id}>
                    <tr className="hover:bg-secondary/20 transition-colors">
                      <td className="p-2 align-middle">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 shrink-0"
                          aria-expanded={expandedReqId === request.req_id}
                          aria-label={expandedReqId === request.req_id ? "Collapse timeline" : "Expand timeline"}
                          onClick={() =>
                            setExpandedReqId(expandedReqId === request.req_id ? null : String(request.req_id))
                          }
                        >
                          {expandedReqId === request.req_id ? (
                            <ChevronUp className="h-4 w-4 text-primary" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          )}
                        </Button>
                      </td>
                      <td className="p-4 text-sm font-mono text-foreground">{request.req_id}</td>
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-gradient-to-tr from-pink-500 to-yellow-500 rounded-full p-0.5">
                            <div className="w-full h-full bg-gray-900 rounded-full flex items-center justify-center overflow-hidden border-2 border-gray-900">
                               <UserIcon className="w-5 h-5 text-gray-400" />
                            </div>
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white">{request.buyer_name}</p>
                            <p className="text-xs text-gray-400">Profile complete</p>
                          </div>
                        </div>
                      </td>
                      <td className="p-4 text-sm font-mono text-primary font-bold">{request.land_id}</td>
                      <td className="p-4 text-sm font-semibold">
                        <span className={`px-2 py-1 rounded text-xs ${request.status === "Pending Owner Review" ? "bg-yellow-500/20 text-yellow-400" : "bg-blue-500/20 text-blue-400"}`}>
                          {request.status}
                        </span>
                      </td>
                      <td className="p-4 text-sm text-muted-foreground">{formatDateDisplay(request.submission_date)}</td>
                      <td className="p-4">
                        <div className="flex flex-col gap-2 items-end max-w-[22rem]">
                        {request.status === "Pending Owner Review" ? (
                          <Dialog>
                            <DialogTrigger asChild>
                              <Button
                                size="sm"
                                onClick={() => {
                                  setSelectedRequest(request);
                                  setSelectedDates([]);
                                  setVisitLocation("");
                                  setDateError("");
                                }}
                                variant="outline"
                                className="text-green-500 border-green-500 hover:bg-green-500 hover:text-white"
                              >
                                Review & Enter 2 Dates
                              </Button>
                            </DialogTrigger>
                            <DialogContent className="bg-gray-900 border-gray-800 text-white max-h-[min(90vh,640px)] overflow-y-auto sm:max-w-lg">
                              <DialogHeader>
                                <DialogTitle>Review Buyer Request (3-2-1 Rule)</DialogTitle>
                              </DialogHeader>
                              <div className="space-y-3 py-2">
                                <div className="flex items-center gap-3 bg-gray-800 p-3 rounded-lg border border-gray-700">
                                    <div className="w-12 h-12 bg-gradient-to-tr from-purple-500 to-pink-500 rounded-full p-0.5">
                                        <div className="w-full h-full bg-gray-900 rounded-full flex items-center justify-center">
                                            <UserIcon className="w-6 h-6 text-gray-300" />
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-sm text-gray-400">Buyer Name</p>
                                        <div className="flex items-center gap-3">
                                          <p className="font-bold">{selectedRequest?.buyer_name}</p>
                                          <span className="text-xs bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded border border-blue-500/30">
                                            Wants: {selectedRequest?.requested_acres ? `${selectedRequest.requested_acres} Acres` : 'Full Land'}
                                          </span>
                                        </div>
                                    </div>
                                </div>
                                <div className="bg-yellow-500/10 border border-yellow-500/20 text-yellow-400 rounded-lg p-2.5 text-sm space-y-1">
                                  <p>
                                    Choose <strong>2 dates</strong>, then type the <strong>meeting / site location</strong> you want the buyer and authority to use.
                                  </p>
                                  <p className="text-yellow-200/80 text-xs">Logged in as {ownerName}.</p>
                                </div>

                                <div className="space-y-2 mt-1">
                                  <Label className="text-sm text-gray-300">Proposed Dates (Click any 2):</Label>
                                  {[selectedRequest?.date1, selectedRequest?.date2, selectedRequest?.date3].map((date, idx) => (
                                      date && (
                                        <div 
                                          key={idx} 
                                          onClick={() => toggleDateSelection(date)}
                                          className={`p-3 rounded-lg border flex items-center cursor-pointer transition-colors ${
                                            selectedDates.includes(date)
                                              ? "bg-green-500/20 border-green-500 text-green-300"
                                              : "bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-500"
                                          }`}
                                        >
                                          <div className={`w-5 h-5 rounded border flex justify-center items-center mr-3 ${selectedDates.includes(date) ? "bg-green-500 border-green-500" : "border-gray-500"}`}>
                                            {selectedDates.includes(date) && <Check className="w-3 h-3 text-black" />}
                                          </div>
                                          <Calendar className="w-4 h-4 mr-2 opacity-70" />
                                          <span className="font-medium text-sm">{formatDateDisplay(date)}</span>
                                        </div>
                                      )
                                  ))}
                                </div>
                                {dateError && <p className="text-xs text-red-400">{dateError}</p>}

                                {selectedDates.length === 2 ? (
                                  <div className="space-y-2 mt-2 border border-gray-700 rounded-lg p-2.5 bg-gray-800/50">
                                    <Label htmlFor="owner-visit-location" className="text-sm text-gray-300 flex items-center gap-2">
                                      <Map className="w-4 h-4 text-emerald-400 shrink-0" />
                                      Your location for this visit
                                    </Label>
                                    <p className="text-[11px] text-gray-500">
                                      Selected times: {formatDateDisplay(selectedDates[0])} · {formatDateDisplay(selectedDates[1])}
                                    </p>
                                    <Textarea
                                      id="owner-visit-location"
                                      value={visitLocation}
                                      onChange={(e) => setVisitLocation(e.target.value)}
                                      placeholder="Type address, village, survey number, or landmark — whatever you use for this land."
                                      rows={3}
                                      className="bg-secondary border-border min-h-[4.5rem] max-h-32 text-sm resize-y"
                                    />
                                  </div>
                                ) : null}

                                <Button
                                  className="w-full bg-green-600 hover:bg-green-700 mt-2 disabled:opacity-50 shrink-0"
                                  onClick={handleApproveDates}
                                  disabled={selectedDates.length !== 2 || visitLocation.trim().length < 3}
                                >
                                  Submit 2 dates &amp; location to Authority
                                </Button>
                              </div>
                            </DialogContent>
                          </Dialog>
                        ) : (request.status === "Documents Pending" || request.status === "Documents Rejected") ? (
                          <Dialog>
                            <DialogTrigger asChild>
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-purple-400 border-purple-500/30 hover:bg-purple-500/10"
                                onClick={() => {
                                  setSelectedRequest(request);
                                  setDocPatta(null);
                                  setDocEC(null);
                                  setDocChitta(null);
                                }}
                              >
                                {request.status === "Documents Rejected" ? "Resubmit Documents" : "Submit Documents"}
                              </Button>
                            </DialogTrigger>
                            <DialogContent className="bg-gray-900 border-gray-800 text-white">
                              <DialogHeader>
                                <DialogTitle>Submit Patta, EC & Chitta</DialogTitle>
                              </DialogHeader>
                              <div className="space-y-4 py-4">
                                <div className="bg-blue-500/10 border border-blue-500/20 text-blue-300 rounded-lg p-3 text-sm space-y-1">
                                  <p>Upload all 3 documents. Authority will review and either approve or reject with a reason.</p>
                                  <p className="text-blue-200/80 text-xs">
                                    Large uploads may take a moment. If the page failed after a reset or crash, open this page again — the system will restore the upload step if files were lost.
                                  </p>
                                </div>

                                <div className="space-y-2">
                                  <Label className="text-sm text-gray-300">Patta Document</Label>
                                  <Input
                                    type="file"
                                    accept="image/*"
                                    className="bg-secondary border-border pt-1.5"
                                    onChange={(e) => setDocPatta(e.target.files?.[0] || null)}
                                  />
                                </div>

                                <div className="space-y-2">
                                  <Label className="text-sm text-gray-300">EC Document</Label>
                                  <Input
                                    type="file"
                                    accept="image/*"
                                    className="bg-secondary border-border pt-1.5"
                                    onChange={(e) => setDocEC(e.target.files?.[0] || null)}
                                  />
                                </div>

                                <div className="space-y-2">
                                  <Label className="text-sm text-gray-300">Chitta Document</Label>
                                  <Input
                                    type="file"
                                    accept="image/*"
                                    className="bg-secondary border-border pt-1.5"
                                    onChange={(e) => setDocChitta(e.target.files?.[0] || null)}
                                  />
                                </div>

                                <Button
                                  className="w-full bg-purple-600 hover:bg-purple-700 disabled:opacity-50 mt-2"
                                  onClick={handleSubmitDocs}
                                  disabled={!docPatta || !docEC || !docChitta}
                                >
                                  Submit for Authority Review
                                </Button>
                              </div>
                            </DialogContent>
                          </Dialog>
                        ) : request.status === "Buyer Review Pending" ? (
                          <span className="text-xs text-amber-400 whitespace-normal max-w-[14rem] inline-block">
                            Waiting for buyer to approve or reject (after authority verified documents).
                          </span>
                        ) : request.status === "Owner Scale Approval Pending" ? (
                          <Dialog>
                            <DialogTrigger asChild>
                              <Button
                                size="sm"
                                className="bg-sky-600 hover:bg-sky-700 text-white"
                                onClick={() => {
                                  setSelectedRequest(request);
                                  setScalePathRejectReason("");
                                }}
                              >
                                Buyer: scale verification — respond
                              </Button>
                            </DialogTrigger>
                            <DialogContent className="bg-gray-900 border border-gray-800 text-white max-w-md">
                              <DialogHeader>
                                <DialogTitle>Scale verification path</DialogTitle>
                              </DialogHeader>
                              <div className="space-y-3 text-sm text-gray-300">
                                <p>
                                  The buyer chose <strong className="text-sky-300">scale verification</strong> at document review (not direct registration). If you
                                  approve, scale scheduling runs first (3 → 2 → 1 dates; authority completes the visit). Advance payment (listing defaults) opens only
                                  after scale verification is done; then registration scheduling. Reject ends this request.
                                </p>
                                <div className="flex flex-wrap gap-2 pt-2">
                                  <Button
                                    className="bg-emerald-600 hover:bg-emerald-700"
                                    onClick={() => selectedRequest && handleRespondScalePath(String(selectedRequest.req_id), "approve")}
                                  >
                                    Approve
                                  </Button>
                                </div>
                                <Label className="text-xs text-gray-400">Reason if rejecting</Label>
                                <Textarea
                                  value={scalePathRejectReason}
                                  onChange={(e) => setScalePathRejectReason(e.target.value)}
                                  placeholder="Required to reject"
                                  className="bg-gray-800 border-gray-700 min-h-[72px]"
                                />
                                <Button variant="destructive" onClick={() => selectedRequest && handleRespondScalePath(String(selectedRequest.req_id), "reject")}>
                                  Reject
                                </Button>
                              </div>
                            </DialogContent>
                          </Dialog>
                        ) : request.status === "Advance Payment Pending" ? (
                          <Button
                            type="button"
                            size="sm"
                            className="bg-amber-600 hover:bg-amber-700 text-white"
                            onClick={() => void handleRequestAdvance(request)}
                          >
                            Send request to buyer
                          </Button>
                        ) : request.status === "Advance Payment Requested" ? (
                          <div className="flex flex-col items-end gap-2 max-w-[20rem]">
                            <span className="text-xs text-gray-400 text-right leading-snug">
                              You sent the request — buyer pays from <strong className="text-gray-300">Payments</strong>.
                            </span>
                          </div>
                        ) : request.status === "Scale Dates Proposed" ? (
                          <Dialog>
                            <DialogTrigger asChild>
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-amber-300 border-amber-500/50 hover:bg-amber-500/10"
                                onClick={() => {
                                  setSelectedRequest(request);
                                  setScaleOwnerPick([]);
                                }}
                              >
                                Pick 2 scale dates
                              </Button>
                            </DialogTrigger>
                            <DialogContent className="bg-gray-900 border border-gray-800 text-white max-w-lg">
                              <DialogHeader>
                                <DialogTitle>Choose 2 scale verification slots</DialogTitle>
                              </DialogHeader>
                              <div className="space-y-4 py-2">
                                <p className="text-xs text-gray-400 leading-relaxed">
                                  The buyer proposed three <strong className="text-gray-300">date &amp; time</strong> options. Pick any two
                                  rows (or a quick pair) for the authority to lock one. Rows are numbered 1–3 even if the time text is the
                                  same; <strong className="text-gray-300">same day with different times</strong> is fine when the buyer set
                                  them that way.
                                </p>
                                {selectedRequest ? (
                                  <div className="flex flex-wrap gap-2">
                                    {(() => {
                                      const ss = [
                                        String(selectedRequest.scale_date1 ?? "").trim(),
                                        String(selectedRequest.scale_date2 ?? "").trim(),
                                        String(selectedRequest.scale_date3 ?? "").trim(),
                                      ];
                                      const pair = (i: number, j: number, label: string) => {
                                        const a = ss[i];
                                        const b = ss[j];
                                        return (
                                          <Button
                                            key={label}
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="text-[11px] h-8 border-amber-500/40 text-amber-100 hover:bg-amber-500/10"
                                            disabled={!a || !b}
                                            onClick={() => setScaleOwnerPick([i, j])}
                                          >
                                            {label}
                                          </Button>
                                        );
                                      };
                                      return (
                                        <>
                                          {pair(0, 1, "Quick: 1 & 2")}
                                          {pair(0, 2, "Quick: 1 & 3")}
                                          {pair(1, 2, "Quick: 2 & 3")}
                                        </>
                                      );
                                    })()}
                                  </div>
                                ) : null}
                                <div className="space-y-2">
                                  <Label className="text-sm text-gray-300">Tap two slots</Label>
                                  {[selectedRequest?.scale_date1, selectedRequest?.scale_date2, selectedRequest?.scale_date3].map(
                                    (date, idx) =>
                                      date ? (
                                        <button
                                          type="button"
                                          key={idx}
                                          onClick={() => toggleScaleOwnerPick(idx)}
                                          className={`w-full p-3 rounded-lg border flex items-center gap-3 text-left transition-colors ${
                                            scaleOwnerPick.includes(idx)
                                              ? "bg-amber-500/20 border-amber-500 text-amber-200"
                                              : "bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-500"
                                          }`}
                                        >
                                          <div
                                            className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                                              scaleOwnerPick.includes(idx) ? "bg-amber-500 border-amber-500" : "border-gray-500"
                                            }`}
                                          >
                                            {scaleOwnerPick.includes(idx) ? <Check className="w-3 h-3 text-black" /> : null}
                                          </div>
                                          <Calendar className="w-4 h-4 opacity-70 shrink-0" />
                                          <div className="flex flex-col min-w-0 gap-0.5">
                                            <span className="text-[10px] uppercase tracking-wide text-amber-400/90">Option {idx + 1}</span>
                                            <span className="text-sm font-medium leading-snug break-words">
                                              {formatDateDisplay(String(date))}
                                            </span>
                                          </div>
                                        </button>
                                      ) : null
                                  )}
                                </div>
                                <Button
                                  className="w-full bg-amber-600 hover:bg-amber-700"
                                  disabled={
                                    !ownerPickReady(scaleOwnerPick, [
                                      String(selectedRequest?.scale_date1 ?? "").trim(),
                                      String(selectedRequest?.scale_date2 ?? "").trim(),
                                      String(selectedRequest?.scale_date3 ?? "").trim(),
                                    ])
                                  }
                                  onClick={() => selectedRequest && handleOwnerScaleSelect(selectedRequest.req_id)}
                                >
                                  Submit 2 slots to authority
                                </Button>
                              </div>
                            </DialogContent>
                          </Dialog>
                        ) : request.status === "Registration Dates Proposed" ? (
                          <Dialog>
                            <DialogTrigger asChild>
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-sky-300 border-sky-500/50 hover:bg-sky-500/10"
                                onClick={() => {
                                  setSelectedRequest(request);
                                  setRegOwnerPick([]);
                                }}
                              >
                                Pick 2 registration dates
                              </Button>
                            </DialogTrigger>
                            <DialogContent className="bg-gray-900 border border-gray-800 text-white max-w-lg">
                              <DialogHeader>
                                <DialogTitle>Choose 2 registration slots</DialogTitle>
                              </DialogHeader>
                              <div className="space-y-4 py-2">
                                <p className="text-xs text-gray-400 leading-relaxed">
                                  Same rules as scale: three proposed <strong className="text-gray-300">date &amp; time</strong> slots. Pick
                                  any two rows for the authority to lock one — including when all three show the same time (options 1–3 are
                                  still separate choices).
                                </p>
                                {selectedRequest ? (
                                  <div className="flex flex-wrap gap-2">
                                    {(() => {
                                      const rs = [
                                        String(selectedRequest.reg_date1 ?? "").trim(),
                                        String(selectedRequest.reg_date2 ?? "").trim(),
                                        String(selectedRequest.reg_date3 ?? "").trim(),
                                      ];
                                      const pair = (i: number, j: number, label: string) => {
                                        const a = rs[i];
                                        const b = rs[j];
                                        return (
                                          <Button
                                            key={label}
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="text-[11px] h-8 border-sky-500/40 text-sky-100 hover:bg-sky-500/10"
                                            disabled={!a || !b}
                                            onClick={() => setRegOwnerPick([i, j])}
                                          >
                                            {label}
                                          </Button>
                                        );
                                      };
                                      return (
                                        <>
                                          {pair(0, 1, "Quick: 1 & 2")}
                                          {pair(0, 2, "Quick: 1 & 3")}
                                          {pair(1, 2, "Quick: 2 & 3")}
                                        </>
                                      );
                                    })()}
                                  </div>
                                ) : null}
                                <div className="space-y-2">
                                  <Label className="text-sm text-gray-300">Tap two slots</Label>
                                  {[selectedRequest?.reg_date1, selectedRequest?.reg_date2, selectedRequest?.reg_date3].map(
                                    (date, idx) =>
                                      date ? (
                                        <button
                                          type="button"
                                          key={idx}
                                          onClick={() => toggleRegOwnerPick(idx)}
                                          className={`w-full p-3 rounded-lg border flex items-center gap-3 text-left transition-colors ${
                                            regOwnerPick.includes(idx)
                                              ? "bg-sky-500/20 border-sky-500 text-sky-200"
                                              : "bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-500"
                                          }`}
                                        >
                                          <div
                                            className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                                              regOwnerPick.includes(idx) ? "bg-sky-500 border-sky-500" : "border-gray-500"
                                            }`}
                                          >
                                            {regOwnerPick.includes(idx) ? <Check className="w-3 h-3 text-black" /> : null}
                                          </div>
                                          <Calendar className="w-4 h-4 opacity-70 shrink-0" />
                                          <div className="flex flex-col min-w-0 gap-0.5">
                                            <span className="text-[10px] uppercase tracking-wide text-sky-400/90">Option {idx + 1}</span>
                                            <span className="text-sm font-medium leading-snug break-words">
                                              {formatDateDisplay(String(date))}
                                            </span>
                                          </div>
                                        </button>
                                      ) : null
                                  )}
                                </div>
                                <Button
                                  className="w-full bg-sky-600 hover:bg-sky-700"
                                  disabled={
                                    !ownerPickReady(regOwnerPick, [
                                      String(selectedRequest?.reg_date1 ?? "").trim(),
                                      String(selectedRequest?.reg_date2 ?? "").trim(),
                                      String(selectedRequest?.reg_date3 ?? "").trim(),
                                    ])
                                  }
                                  onClick={() => selectedRequest && handleOwnerRegSelect(selectedRequest.req_id)}
                                >
                                  Submit 2 slots to authority
                                </Button>
                              </div>
                            </DialogContent>
                          </Dialog>
                        ) : request.status === "Pending Registration Authority Lock" ? (
                          <span className="text-xs text-sky-400 whitespace-normal max-w-[16rem] inline-block">
                            Authority is locking the registration date. You will set the total due (or confirm the system amount) after it is
                            locked.
                          </span>
                        ) : request.status === "Total Payment Requested" ? (
                          String((request as { default_total_payment_amount?: string }).default_total_payment_amount || "").trim() ? (
                            <div className="flex flex-col items-end gap-2 max-w-[22rem] text-right">
                              <p className="text-xs text-gray-400 leading-snug">
                                Registration balance from <strong className="text-gray-300">live listing</strong> (full price − advance paid):{" "}
                                <span className="font-mono text-teal-300/90">
                                  {String((request as { default_total_payment_amount?: string }).default_total_payment_amount).trim()}
                                </span>
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                className="bg-teal-600 hover:bg-teal-700 text-white"
                                onClick={() => handleRequestTotal(request, { useListingBalance: true })}
                              >
                                Send balance to buyer (listing)
                              </Button>
                            </div>
                          ) : (
                            <Dialog>
                              <DialogTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="text-teal-300 border-teal-500/50 hover:bg-teal-500/10"
                                  onClick={() => {
                                    setSelectedRequest(request);
                                    const defBal = String(
                                      (request as { default_total_payment_amount?: string }).default_total_payment_amount || "",
                                    ).trim();
                                    const sys = String((request as { total_amount_requested?: string }).total_amount_requested || "").trim();
                                    setTotalAmount(defBal || sys || "");
                                  }}
                                >
                                  Set total due (manual)
                                </Button>
                              </DialogTrigger>
                              <DialogContent className="bg-gray-900 border border-gray-800 text-white">
                                <DialogHeader>
                                  <DialogTitle>Total payment — registration balance</DialogTitle>
                                </DialogHeader>
                                <div className="space-y-4 py-2">
                                  <p className="text-xs text-gray-400 leading-relaxed">
                                    No listing formula available — enter the remaining balance (full market minus advance paid), or add market/advance on the live
                                    listing so the system can compute it.
                                  </p>
                                  {(selectedRequest as { authority_reg_locked_date?: string })?.authority_reg_locked_date ? (
                                    <p className="text-[11px] text-gray-500">
                                      Locked slot:{" "}
                                      <span className="text-teal-200/90">
                                        {formatDateDisplay(
                                          String((selectedRequest as { authority_reg_locked_date?: string }).authority_reg_locked_date),
                                        )}
                                      </span>
                                    </p>
                                  ) : null}
                                  <div className="space-y-2">
                                    <Label className="text-sm text-gray-300">Total balance due</Label>
                                    <Input
                                      type="text"
                                      value={totalAmount}
                                      onChange={(e) => setTotalAmount(e.target.value)}
                                      placeholder="e.g. 1.2 or 120000"
                                      className="bg-gray-800 border-gray-700"
                                    />
                                  </div>
                                  <Button className="w-full bg-teal-600 hover:bg-teal-700" onClick={() => handleRequestTotal(request)}>
                                    Save typed amount for buyer
                                  </Button>
                                </div>
                              </DialogContent>
                            </Dialog>
                          )
                        ) : request.status === "Advance Payment Paid" ? (
                          <div className="flex flex-col items-end gap-2 max-w-[18rem]">
                            {(request as { advance_receipt_id?: string; advance_receipt_json?: string }).advance_receipt_id ? (
                              <div className="w-full text-left p-3 rounded-lg border border-emerald-500/35 bg-emerald-950/25 text-[11px] text-emerald-100 space-y-2">
                                <p className="font-semibold text-emerald-200">Digital receipt (buyer payment)</p>
                                <p className="font-mono text-emerald-300">
                                  {(request as { advance_receipt_id?: string }).advance_receipt_id}
                                </p>
                                {(() => {
                                  const raw = (request as { advance_receipt_json?: string }).advance_receipt_json;
                                  const o = parseAdvanceReceiptJson(raw);
                                  if (!o) return null;
                                  return (
                                    <div className="space-y-1 text-gray-300">
                                      <p>
                                        Amount: <span className="font-mono text-amber-200">{o.amount}</span>
                                        {o.tx_hash ? (
                                          <>
                                            {" "}
                                            · Tx: <span className="font-mono break-all">{o.tx_hash.slice(0, 18)}…</span>
                                          </>
                                        ) : null}
                                        {o.paid_at ? <> · {formatDateDisplay(o.paid_at)}</> : null}
                                      </p>
                                      {o.track_id ? (
                                        <p>
                                          Track: <span className="font-mono text-emerald-200/90">{o.track_id}</span> · Land:{" "}
                                          <span className="font-mono">{o.land_id || "—"}</span>
                                        </p>
                                      ) : null}
                                      {o.explorer_tx_url ? (
                                        <a
                                          href={o.explorer_tx_url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="text-sky-300 hover:underline block truncate"
                                        >
                                          View on Etherscan
                                        </a>
                                      ) : null}
                                      {o.next_step ? <p className="text-[10px] text-gray-500 leading-snug">{o.next_step}</p> : null}
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className="h-7 text-[10px] border-emerald-500/40 text-emerald-200"
                                        onClick={() =>
                                          downloadAdvanceReceiptTxt(
                                            String((request as { advance_receipt_id?: string }).advance_receipt_id || request.req_id),
                                            String(request.req_id),
                                            String((request as { advance_receipt_id?: string }).advance_receipt_id || ""),
                                            o,
                                          )
                                        }
                                      >
                                        <Download className="w-3 h-3 mr-1" />
                                        Download receipt (.txt)
                                      </Button>
                                    </div>
                                  );
                                })()}
                              </div>
                            ) : null}
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              onClick={() => handleConfirmAdvance(request.req_id)}
                            >
                              Confirm receipt & continue
                            </Button>
                          </div>
                        ) : request.status === "Total Payment Paid" ? (
                          <div className="flex flex-col items-end gap-2 max-w-[18rem]">
                            {(request as { total_receipt_id?: string }).total_receipt_id ? (
                              <div className="w-full text-left p-3 rounded-lg border border-cyan-500/35 bg-cyan-950/25 text-[11px] text-cyan-100 space-y-2">
                                <p className="font-semibold text-cyan-200">Digital receipt (total / registration)</p>
                                {(() => {
                                  const o = parseAdvanceReceiptJson((request as { total_receipt_json?: string }).total_receipt_json);
                                  if (!o) {
                                    return (
                                      <p className="font-mono text-cyan-300">
                                        {(request as { total_receipt_id?: string }).total_receipt_id}
                                      </p>
                                    );
                                  }
                                  return (
                                    <div className="space-y-2">
                                      <p className="font-mono text-cyan-300">{(request as { total_receipt_id?: string }).total_receipt_id}</p>
                                      <p className="text-gray-300">
                                        Amount <span className="font-mono text-amber-200">{o.amount}</span>
                                      </p>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className="h-7 text-[10px] border-cyan-500/40 text-cyan-200"
                                        onClick={() =>
                                          downloadTotalReceiptTxt(
                                            String((request as { total_receipt_id?: string }).total_receipt_id || request.req_id),
                                            String(request.req_id),
                                            String((request as { total_receipt_id?: string }).total_receipt_id || ""),
                                            o,
                                          )
                                        }
                                      >
                                        <Download className="w-3 h-3 mr-1" />
                                        Download total receipt (.txt)
                                      </Button>
                                    </div>
                                  );
                                })()}
                              </div>
                            ) : null}
                            <Button
                              size="sm"
                              className="bg-cyan-600 hover:bg-cyan-700 text-white"
                              onClick={() => handleConfirmTotal(request.req_id)}
                            >
                              Confirm total & continue registration
                            </Button>
                          </div>
                        ) : request.status === "Scale Verification Pending" ? (
                          <div className="flex flex-col items-end gap-2 max-w-[20rem]">
                            <span className="text-xs text-gray-400 text-right leading-snug">
                              Waiting for the buyer to propose three scale dates; then you pick two for the authority.
                            </span>
                          </div>
                        ) : (
                          <Button size="sm" variant="ghost" disabled>
                            <span className="text-blue-400">Waiting / In progress</span>
                          </Button>
                        )}
                        {reschedulePhaseForStatus(request.status) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-orange-300 border-orange-500/45 hover:bg-orange-500/10"
                            onClick={() => {
                              setRescheduleRow(request as Record<string, unknown>);
                              setRescheduleReason("");
                              setRescheduleOpen(true);
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5 mr-1" />
                            Reschedule ({reschedulePhaseForStatus(request.status)})
                          </Button>
                        ) : null}
                        </div>
                      </td>
                    </tr>
                    {expandedReqId === request.req_id ? (
                      <tr className="bg-secondary/15">
                        <td colSpan={7} className="p-0 border-t border-border">
                          {(() => {
                            const step = getTransferTimelineIndex(String(request.status));
                            const stepLines = getOwnerStepDecisionLines(request as Record<string, unknown>);
                            return (
                              <div className="p-4 md:p-6">
                                <p className="text-xs text-muted-foreground mb-4">
                                  Transfer timeline · Step {step + 1} of {TRANSFER_TIMELINE_STEPS.length} ·{" "}
                                  <span className="text-foreground font-medium">{request.status}</span>
                                </p>
                                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                                  {TRANSFER_TIMELINE_STEPS.map((s, i) => {
                                    const done = i < step;
                                    const current = i === step;
                                    const future = i > step;
                                    const updates = stepLines[i] ?? [];
                                    return (
                                      <div
                                        key={s.title}
                                        className={`flex items-start gap-2 rounded-lg border p-3 text-left text-xs transition-all duration-200 ${
                                          done
                                            ? "border-primary/40 bg-primary/5"
                                            : current
                                              ? "border-amber-500/50 bg-amber-950/20 ring-1 ring-amber-500/20"
                                              : "border-border/60 opacity-60"
                                        }`}
                                      >
                                        {done ? (
                                          <CheckCircle className="h-4 w-4 text-primary shrink-0 mt-0.5" strokeWidth={2} />
                                        ) : current ? (
                                          <Circle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" strokeWidth={2} />
                                        ) : (
                                          <Circle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" strokeWidth={2} />
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <p className={`font-medium ${current ? "text-amber-100" : "text-foreground"}`}>{s.title}</p>
                                          <p className="text-muted-foreground mt-0.5">{s.description}</p>
                                          <div className="mt-2 pt-2 border-t border-border/50 space-y-1">
                                            <p className="text-[10px] uppercase tracking-wide text-cyan-500/90">Decision / update</p>
                                            {future ? (
                                              <p className="text-[11px] text-muted-foreground/70 leading-snug">Not reached yet</p>
                                            ) : updates.length > 0 ? (
                                              updates.map((line, li) => (
                                                <p key={li} className="text-[11px] text-cyan-100/85 leading-snug break-words">
                                                  {line}
                                                </p>
                                              ))
                                            ) : (
                                              <p className="text-[11px] text-muted-foreground/80 leading-snug">No details logged yet</p>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>

          {transferredList.length > 0 ? (
            <div className="glass-card overflow-hidden mt-8 border border-emerald-500/25 bg-emerald-950/5">
              <div className="p-4 border-b border-border">
                <h2 className="text-lg font-semibold text-emerald-100">Completed — ownership transferred</h2>
                <p className="text-xs text-muted-foreground mt-1">Finished transfers (read-only).</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-secondary/20">
                      <th className="text-left text-sm font-medium text-muted-foreground p-4">Request ID</th>
                      <th className="text-left text-sm font-medium text-muted-foreground p-4">Buyer</th>
                      <th className="text-left text-sm font-medium text-muted-foreground p-4">Land ID</th>
                      <th className="text-left text-sm font-medium text-muted-foreground p-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {transferredList.map((request) => (
                      <tr key={`done-${request.req_id}`} className="hover:bg-secondary/10 transition-colors">
                        <td className="p-4 text-sm font-mono text-foreground">{request.req_id}</td>
                        <td className="p-4 text-sm text-white">{request.buyer_name}</td>
                        <td className="p-4 text-sm font-mono text-primary">{request.land_id}</td>
                        <td className="p-4">
                          <span className="text-xs font-semibold text-emerald-400 border border-emerald-500/40 rounded px-2 py-1">
                            Transferred
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </>
      )}
      <Dialog open={rescheduleOpen} onOpenChange={(o) => { setRescheduleOpen(o); if (!o) setRescheduleRow(null); }}>
        <DialogContent className="bg-gray-900 border border-gray-800 text-white max-w-md">
          <DialogHeader>
            <DialogTitle>
              Reschedule{" "}
              {rescheduleRow?.status
                ? reschedulePhaseForStatus(String(rescheduleRow.status)) === "scale"
                  ? "scale verification"
                  : "registration"
                : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <p className="text-xs text-gray-400 leading-relaxed">
              Current slots are cleared and the buyer returns to proposing three new dates. They will see your reason on{" "}
              <strong className="text-gray-300">Status Tracking</strong>.
            </p>
            <div className="space-y-1.5">
              <Label className="text-xs text-gray-400">Reason (shown to buyer)</Label>
              <Textarea
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                placeholder="e.g. Authority not available on locked day — please suggest new slots."
                className="bg-gray-800 border-gray-700 min-h-[88px] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setRescheduleOpen(false)}>
                Cancel
              </Button>
              <Button type="button" className="bg-orange-600 hover:bg-orange-700" disabled={rescheduleBusy} onClick={() => void submitReschedule()}>
                {rescheduleBusy ? "Saving…" : "Confirm reschedule"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
};

export default OwnerRequests;
