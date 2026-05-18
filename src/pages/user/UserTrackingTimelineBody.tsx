import { Link } from "react-router-dom";
import { CheckCircle, Circle, Clock, Wallet, Download, RotateCcw, AlertTriangle } from "lucide-react";
import { MeetingLocationInline, trimLoc } from "@/lib/meetingLocationDisplay";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import BuyerTransferActions from "./BuyerTransferActions";
import { downloadAdvanceReceiptTxt, downloadTotalReceiptTxt, parseAdvanceReceiptJson } from "@/lib/advanceReceipt";
import type { ComponentType, Dispatch, SetStateAction } from "react";

const trackingTemplate = [
  { title: "Request Submitted", description: "Your buy request is sent to the land owner" },
  { title: "Owner Selected 2 Dates", description: "Owner proposes visit slots; authority will narrow them down" },
  { title: "Authority Locked 1 Date", description: "Authority locks the final site visit date" },
  { title: "Visit Completed", description: "Visit is done; owner uploads documents for verification" },
  { title: "Documents Submitted", description: "Patta, EC & Chitta uploaded — waiting for authority" },
  {
    title: "Documents Verified",
    description:
      "Authority approves or rejects. Reject pauses until resubmit; approve opens buyer review (direct path → advance next; scale path → scale verification before advance)",
  },
  {
    title: "Scale verification",
    description:
      "Scale path: owner approves → you propose 3 dates → owner picks 2 → authority locks 1 and completes the visit. Advance payment opens only after authority marks scale verification done. Skipped if you chose direct registration.",
  },
  { title: "Advance Payment", description: "Buyer pays advance after scale is done on the scale path; digital receipt to owner" },
  {
    title: "Registration scheduling",
    description: "Buyer proposes 3 registration slots → Owner picks 2 → Authority locks the registration date",
  },
  {
    title: "Total payment (registration)",
    description:
      "After the registration date is fixed: pay the balance (same flow as advance — MetaMask / receipt) → owner confirms → authority completes registration",
  },
  { title: "Ownership Transferred", description: "Certificate (pathiram) issued digitally to buyer; ownership transfer complete" },
];

type Props = {
  req: any;
  currentStep: number;
  API: string;
  buyerName: string;
  buyerAckBusy: string | null;
  buyerRejectReason: Record<string, string>;
  setBuyerRejectReason: Dispatch<SetStateAction<Record<string, string>>>;
  onBuyerAck: (req: any, decision: "approve" | "reject", path?: "direct" | "scale") => void | Promise<void>;
  refreshTrackingData: () => void | Promise<void>;
  formatDateDisplay: (value?: string) => string;
  LandRecordFull: ComponentType<{ record: Record<string, string> | null | undefined }>;
};

function parseReschedule(req: any): { at?: string; by?: string; phase?: string; reason?: string }[] {
  try {
    const raw = req.reschedule_log_json;
    if (!raw) return [];
    const log = JSON.parse(raw);
    return Array.isArray(log) ? log : [];
  } catch {
    return [];
  }
}

function isScalePhase(phase: string | undefined) {
  const p = String(phase || "").toLowerCase();
  return p.includes("scale") || (!p.includes("reg") && !p.includes("registration"));
}

function isRegPhase(phase: string | undefined) {
  const p = String(phase || "").toLowerCase();
  return p.includes("reg") || p.includes("registration");
}

export function UserTrackingTimelineBody({
  req,
  currentStep,
  API,
  buyerName,
  buyerAckBusy,
  buyerRejectReason,
  setBuyerRejectReason,
  onBuyerAck,
  refreshTrackingData,
  formatDateDisplay,
  LandRecordFull,
}: Props) {
  const rescheduleLog = parseReschedule(req);
  const scaleReschedules = rescheduleLog.filter((e) => isScalePhase(e.phase));
  const regReschedules = rescheduleLog.filter((e) => isRegPhase(e.phase));
  const needsRescheduleAction = ["Scale Verification Pending", "Registration Scheduling Pending"].includes(req.status);

  /** Buyer chose "direct" at doc review — scale step is skipped once registration phase is active. */
  /** Direct path skips scale (step index 6) once registration phase is active. */
  const scaleStepSkippedByChoice =
    String(req.buyer_docs_path || "").toLowerCase() === "direct" && currentStep >= 8;

  const panelClass = (idx: number) => {
    const isFuture = idx > currentStep;
    const isCurrent = idx === currentStep;
    if (isFuture) return "mt-2 rounded-lg border border-gray-800/90 bg-gray-950/25 p-3 text-gray-500";
    if (isCurrent) return "mt-2 rounded-lg border border-primary/30 bg-primary/5 p-3";
    return "mt-2 rounded-lg border border-gray-700/80 bg-gray-950/50 p-3";
  };

  const renderStepInner = (index: number) => {
    const isFuture = index > currentStep;

    switch (index) {
      case 0:
        return (
          <>
            <p className="text-[11px] font-medium text-gray-500 mb-2">Land record &amp; submission</p>
            <LandRecordFull record={req.land_record} />
            <p className="text-gray-400 mt-2">
              Submitted: <span className="text-gray-200 font-mono">{formatDateDisplay(req.submission_date)}</span>
            </p>
          </>
        );
      case 1:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return req.owner_selected_at ? (
          <div className="space-y-1 text-gray-300">
            <p>
              <span className="text-gray-500">Recorded:</span> {formatDateDisplay(req.owner_selected_at)}
            </p>
            {req.owner_selected_by ? (
              <p>
                <span className="text-gray-500">By:</span> {req.owner_selected_by}
              </p>
            ) : null}
            {(req.owner_selected_date1 || req.owner_selected_date2) && (
              <div className="text-[11px] text-gray-500 space-y-1">
                <p>
                  Slots proposed: {req.owner_selected_date1 || "—"} · {req.owner_selected_date2 || "—"}
                </p>
                {(() => {
                  const loc1 = trimLoc(req.owner_visit_location1);
                  const loc2 = trimLoc(req.owner_visit_location2);
                  if (!loc1 && !loc2) return null;
                  /** One line when only one field is filled or both match */
                  const same = !loc2 || !loc1 || loc1 === loc2;
                  const primary = loc1 || loc2;
                  return (
                    <div className="space-y-1">
                      <p className="text-gray-400">
                        <span className="text-gray-500">Meeting place:</span>{" "}
                        <MeetingLocationInline value={primary} />
                      </p>
                      {!same ? (
                        <p className="text-gray-400">
                          <span className="text-gray-500">Also noted:</span>{" "}
                          <MeetingLocationInline value={loc2} />
                        </p>
                      ) : null}
                    </div>
                  );
                })()}
                {String(req.visit_authority_direct || "").trim() === "1" ? (
                  <p className="text-[10px] text-cyan-400/90 pt-1">
                    This request: authority chose one visit date from the buyer&apos;s three proposals (no owner shortlist).
                  </p>
                ) : null}
              </div>
            )}
          </div>
        ) : (
          <p className="text-gray-500">Waiting for owner to propose visit slots.</p>
        );
      case 2:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return req.authority_locked_at || req.authority_locked_date ? (
          <div className="space-y-1 text-gray-300">
            <p className="flex items-center gap-2 text-green-400/95">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              Visit date locked: {formatDateDisplay(req.authority_locked_date)}
            </p>
            {req.authority_locked_by ? (
              <p className="text-[11px]">
                <span className="text-gray-500">Locked by:</span> {req.authority_locked_by} · {formatDateDisplay(req.authority_locked_at)}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-gray-500">Waiting for authority to lock the visit date.</p>
        );
      case 3:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return req.visit_completed_at || req.visit_done_at ? (
          <div className="rounded-md bg-gray-900/80 border border-gray-700 p-2 text-gray-300">
            <p className="font-medium text-gray-200">Visit completed</p>
            <p className="text-[11px] mt-1">
              Marked by: <b>{req.visit_done_by || "Authority"}</b> · {formatDateDisplay(req.visit_done_at || req.visit_completed_at)}
            </p>
          </div>
        ) : (
          <p className="text-gray-500">After the site visit, the owner uploads documents (next step).</p>
        );
      case 4:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return (
          <div className="space-y-2">
            <p className="text-[11px] text-gray-500 leading-snug">
              <strong className="text-gray-400">Site visit — document proof</strong> (Patta, EC, Chitta). Only for authority verification of the visit. Scale
              and registration use separate steps below.
            </p>
            <div className="space-y-1.5 text-gray-300">
              {(["patta_doc_url", "ec_doc_url", "chitta_doc_url"] as const).map((k, i) => {
                const label = ["Patta", "EC", "Chitta"][i];
                const fname = req[k];
                return (
                  <div key={k} className="flex items-center justify-between gap-2">
                    <span>{label}</span>
                    {fname ? (
                      <a className="text-primary hover:underline shrink-0" href={`${API}/uploads/${fname}`} target="_blank" rel="noreferrer">
                        Download
                      </a>
                    ) : (
                      <span className="text-gray-600">—</span>
                    )}
                  </div>
                );
              })}
            </div>
            {req.status === "Documents Submitted" && !req.docs_review_decision && (
              <p className="text-amber-400/95 pt-1 text-[11px] font-medium">
                Waiting for authority: documents must be explicitly <strong>approved</strong> or <strong>rejected</strong>.
              </p>
            )}
          </div>
        );
      case 5: {
        const dec = req.docs_review_decision as string | undefined;
        const hasAuth = dec || req.docs_reviewed_by;
        if (isFuture && !hasAuth) return <p className="text-gray-600">Not reached yet.</p>;
        return (
          <div className="space-y-3">
            {hasAuth ? (
              <div
                className={`rounded-lg border p-3 ${
                  dec === "rejected" ? "border-red-500/45 bg-red-950/30" : req.status === "Buyer Review Pending" ? "border-amber-500/40 bg-amber-950/25" : "border-emerald-500/40 bg-emerald-950/20"
                }`}
              >
                <div className="flex items-center gap-2 mb-2">
                  {dec === "rejected" ? (
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" strokeWidth={2} />
                  ) : (
                    <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={2} />
                  )}
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-300">Authority document verification</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  {dec ? (
                    <span
                      className={`text-xs font-bold uppercase px-2 py-0.5 rounded border ${
                        dec === "rejected" ? "border-red-400/60 text-red-200 bg-red-500/15" : "border-emerald-400/60 text-emerald-200 bg-emerald-500/15"
                      }`}
                    >
                      {dec === "rejected" ? "Rejected" : "Approved"}
                    </span>
                  ) : null}
                  {req.authority_reviewed_at ? (
                    <span className="text-[11px] text-gray-500">{formatDateDisplay(req.authority_reviewed_at)}</span>
                  ) : null}
                  {req.docs_reviewed_by ? (
                    <span className="text-[11px] text-gray-400">
                      Reviewer: <span className="text-gray-200">{req.docs_reviewed_by}</span>
                    </span>
                  ) : null}
                </div>
                {dec === "rejected" && req.authority_rejection_reason ? (
                  <div className="rounded-md bg-red-950/50 border border-red-500/30 p-2 mt-2">
                    <p className="text-[11px] font-medium text-red-200/90 mb-1">Rejection reason</p>
                    <p className="text-sm text-red-50/95 whitespace-pre-wrap leading-relaxed">{req.authority_rejection_reason}</p>
                  </div>
                ) : null}
                {dec === "approved" && req.status === "Buyer Review Pending" ? (
                  <p className="text-[11px] text-amber-100/95 mt-2 flex items-start gap-2 leading-relaxed">
                    <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-amber-500/25 text-amber-200 text-[10px] font-bold shrink-0">
                      !
                    </span>
                    <span>
                      <strong className="text-amber-50">Your turn:</strong> choose direct registration (advance next), request scale verification (owner approves → scale visit first; advance only after authority marks scale done), or reject.
                    </span>
                  </p>
                ) : null}
                {req.buyer_ack_docs_decision === "approved" ? (
                  <p className="text-[11px] text-emerald-200/90 mt-2 border-t border-emerald-500/20 pt-2">
                    <strong className="text-emerald-100">Your response:</strong>{" "}
                    {String(req.buyer_docs_path || "").toLowerCase() === "scale"
                      ? "Approved — scale path: owner approves, then scale verification (3→2→1), then advance payment; then registration."
                      : "Approved — proceed toward registration (no scale step first)"}
                    {req.buyer_ack_docs_at ? <span className="text-gray-500"> · {formatDateDisplay(req.buyer_ack_docs_at)}</span> : null}
                  </p>
                ) : null}
                {req.buyer_ack_docs_decision === "rejected" ? (
                  <p className="text-[11px] text-rose-300/95 mt-2 border-t border-rose-500/20 pt-2">
                    <strong>Your response:</strong> Stopped after verification
                    {req.buyer_ack_docs_reason ? (
                      <span className="block mt-1 text-rose-200/90 whitespace-pre-wrap">{req.buyer_ack_docs_reason}</span>
                    ) : null}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-gray-500 text-[11px]">Authority has not recorded a decision yet.</p>
            )}

            {req.status === "Buyer Review Pending" && (
              <div className="rounded-lg border border-amber-500/45 bg-amber-950/30 p-3 space-y-2">
                <p className="text-xs font-semibold text-amber-100">Your decision after verification</p>
                <p className="text-[11px] text-gray-400 leading-relaxed">
                  <strong className="text-gray-300">Approve &amp; proceed:</strong> advance uses live / new-patta defaults, then registration scheduling (no scale).{" "}
                  <strong className="text-gray-300">Request scale verification:</strong> owner must approve the path first; then scale verification runs (3 → 2 → 1; authority completes the visit). Advance payment (same defaults) opens only after scale verification is done; then registration scheduling.{" "}
                  <strong className="text-gray-300">Reject:</strong> ends the request.
                </p>
                <p className="text-[11px] text-gray-300">
                  Default from listing:{" "}
                  <span className="font-mono text-amber-200">{String(req.default_advance_amount || "").trim() || "—"}</span>
                  {!String(req.default_advance_amount || "").trim() ? (
                    <span className="text-gray-500 ml-1">(owner sets after you approve)</span>
                  ) : null}
                </p>
                <Textarea
                  placeholder="Reason if you reject (required)"
                  value={buyerRejectReason[req.req_id] || ""}
                  onChange={(e) => setBuyerRejectReason((prev) => ({ ...prev, [req.req_id]: e.target.value }))}
                  className="bg-gray-900 border-gray-700 text-sm min-h-[64px]"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="bg-emerald-600 hover:bg-emerald-700"
                    size="sm"
                    disabled={buyerAckBusy === req.req_id}
                    onClick={() => void onBuyerAck(req, "approve", "direct")}
                  >
                    {buyerAckBusy === req.req_id ? "Working…" : "Approve & proceed"}
                  </Button>
                  <Button
                    className="bg-sky-700 hover:bg-sky-800 text-white"
                    size="sm"
                    variant="secondary"
                    disabled={buyerAckBusy === req.req_id}
                    onClick={() => void onBuyerAck(req, "approve", "scale")}
                  >
                    Request scale verification
                  </Button>
                  <Button size="sm" variant="destructive" disabled={buyerAckBusy === req.req_id} onClick={() => void onBuyerAck(req, "reject")}>
                    Reject
                  </Button>
                </div>
              </div>
            )}

            {req.status === "Owner Scale Approval Pending" && (
              <div className="rounded-lg border border-sky-500/40 bg-sky-950/25 p-3 text-xs text-sky-100">
                You chose scale verification. The <strong className="text-sky-50">land owner</strong> must approve first; then you schedule the scale visit (3→2→1).
                Advance payment opens only after the authority completes scale verification; then registration scheduling follows.
              </div>
            )}

            {req.status === "Owner Declined Scale Path" && (
              <div className="rounded-lg border border-red-500/40 bg-red-950/25 p-3 text-xs text-red-100">
                The owner did not approve the scale verification path. This request is stopped.
                {(req as { owner_scale_path_reason?: string }).owner_scale_path_reason ? (
                  <p className="text-[11px] text-red-200/90 mt-1">Reason: {(req as { owner_scale_path_reason?: string }).owner_scale_path_reason}</p>
                ) : null}
              </div>
            )}

            {req.status === "Buyer Declined After Verification" && (
              <div className="rounded-lg border border-red-500/40 bg-red-950/25 p-3 text-xs text-red-100">
                You declined after authority verification. This request is stopped.
                {req.buyer_ack_docs_reason ? <p className="text-[11px] text-red-200/90 mt-1">Reason: {req.buyer_ack_docs_reason}</p> : null}
              </div>
            )}
          </div>
        );
      }
      case 6:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        if (scaleStepSkippedByChoice) {
          return (
            <p className="text-[11px] text-gray-500 leading-relaxed">
              Skipped — you chose <strong className="text-gray-400">Approve &amp; proceed</strong> at document review (advance → registration scheduling without a
              separate scale visit).
            </p>
          );
        }
        return (
          <div className="space-y-3">
            {scaleReschedules.length > 0 ? (
              <div
                className={`rounded-lg border p-3 space-y-1 ${
                  needsRescheduleAction && req.status === "Scale Verification Pending"
                    ? "border-orange-500/50 bg-orange-950/35"
                    : "border-orange-500/25 bg-orange-950/15"
                }`}
              >
                <p className="text-xs font-semibold text-orange-200 flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  Owner reschedule (scale)
                </p>
                <ul className="text-[11px] text-gray-400 space-y-2 list-disc pl-4">
                  {scaleReschedules.map((e, i) => (
                    <li key={i}>
                      {e.at ? formatDateDisplay(e.at) : "—"} · {e.by || "Owner"} — {e.reason || "—"}
                    </li>
                  ))}
                </ul>
                {needsRescheduleAction && req.status === "Scale Verification Pending" ? (
                  <p className="text-[11px] text-orange-200/90">Propose three new dates below.</p>
                ) : null}
              </div>
            ) : null}
            {req.scale_locked_at || req.scale_done_at ? (
              <div className="text-[11px] text-gray-400 space-y-1">
                {req.scale_locked_at ? (
                  <p>
                    Scale locked · {formatDateDisplay(req.scale_locked_at)} {req.scale_locked_by ? <>· {req.scale_locked_by}</> : null}
                  </p>
                ) : null}
                {req.scale_done_at ? (
                  <p>
                    Scale done · {formatDateDisplay(req.scale_done_at)} {req.scale_decision ? <>· {String(req.scale_decision).toUpperCase()}</> : null}
                  </p>
                ) : null}
              </div>
            ) : null}
            {req.status === "Scale Verification Pending" ? (
              <BuyerTransferActions req={{ req_id: req.req_id, status: req.status }} buyerName={buyerName} apiBase={API} onUpdated={refreshTrackingData} />
            ) : null}
          </div>
        );
      case 7:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return (
          <div className="space-y-3">
            {req.status === "Advance Payment Pending" && !String(req.advance_amount_requested || "").trim() && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-2 text-[11px] text-gray-300">
                <p className="font-medium text-amber-100">Waiting for owner — advance amount</p>
                <p className="text-gray-500 mt-1 leading-relaxed">
                  No default advance on the live listing. The owner will send the payment request; <strong className="text-amber-200/90">Pay advance</strong>{" "}
                  appears here once set.
                </p>
              </div>
            )}
            {(req.status === "Advance Payment Requested" ||
              (req.status === "Advance Payment Pending" && String(req.advance_amount_requested || "").trim())) && (
              <div className="rounded-lg border border-violet-500/40 bg-violet-950/30 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-violet-200">Pay advance (Sepolia)</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Amount: <span className="text-amber-300 font-mono">{req.advance_amount_requested || "—"}</span>
                  </p>
                </div>
                <Button asChild size="sm" className="bg-violet-600 hover:bg-violet-700 shrink-0">
                  <Link to={`/user/advance-payment?req=${encodeURIComponent(req.req_id)}`}>
                    <Wallet className="w-3.5 h-3.5 mr-1.5" /> Pay advance
                  </Link>
                </Button>
              </div>
            )}
            {req.advance_receipt_id ? (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3 space-y-2">
                <p className="text-xs font-semibold text-emerald-200">Digital receipt — advance</p>
                {(() => {
                  const o = parseAdvanceReceiptJson(req.advance_receipt_json);
                  if (!o) {
                    return <p className="text-[11px] font-mono text-emerald-300">{req.advance_receipt_id}</p>;
                  }
                  return (
                    <div className="text-[11px] text-gray-300 space-y-1.5">
                      <p className="font-mono text-emerald-300">{req.advance_receipt_id}</p>
                      <p>
                        Amount <span className="font-mono text-amber-200">{o.amount}</span>
                        {o.paid_at ? <> · Paid {formatDateDisplay(o.paid_at)}</> : null}
                      </p>
                      {o.explorer_tx_url ? (
                        <a href={o.explorer_tx_url} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline block truncate">
                          View transaction
                        </a>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-emerald-500/40 text-emerald-200 h-8"
                        onClick={() =>
                          downloadAdvanceReceiptTxt(String(req.advance_receipt_id || req.req_id), String(req.req_id), String(req.advance_receipt_id || ""), o)
                        }
                      >
                        <Download className="w-3 h-3 mr-1.5" />
                        Download receipt
                      </Button>
                    </div>
                  );
                })()}
              </div>
            ) : null}
            <div className="text-[10px] text-gray-500 space-y-0.5 border-t border-gray-800 pt-2">
              {req.advance_requested_at ? (
                <p>
                  Advance requested · {formatDateDisplay(req.advance_requested_at)}
                  {req.advance_requested_by ? <> · {req.advance_requested_by}</> : null}
                </p>
              ) : null}
              {req.advance_paid_at ? (
                <p>
                  Advance paid · {formatDateDisplay(req.advance_paid_at)}
                  {req.advance_paid_by ? <> · {req.advance_paid_by}</> : null}
                </p>
              ) : null}
              {req.advance_confirmed_at ? (
                <p>
                  Confirmed by owner · {formatDateDisplay(req.advance_confirmed_at)}
                  {req.advance_confirmed_by ? <> · {req.advance_confirmed_by}</> : null}
                </p>
              ) : null}
            </div>
          </div>
        );
      case 8:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return (
          <div className="space-y-3">
            {regReschedules.length > 0 ? (
              <div
                className={`rounded-lg border p-3 space-y-1 ${
                  needsRescheduleAction && req.status === "Registration Scheduling Pending"
                    ? "border-orange-500/50 bg-orange-950/35"
                    : "border-orange-500/25 bg-orange-950/15"
                }`}
              >
                <p className="text-xs font-semibold text-orange-200 flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  Owner reschedule (registration)
                </p>
                <ul className="text-[11px] text-gray-400 space-y-2 list-disc pl-4">
                  {regReschedules.map((e, i) => (
                    <li key={i}>
                      {e.at ? formatDateDisplay(e.at) : "—"} · {e.by || "Owner"} — {e.reason || "—"}
                    </li>
                  ))}
                </ul>
                {needsRescheduleAction && req.status === "Registration Scheduling Pending" ? (
                  <p className="text-[11px] text-orange-200/90">Propose three new registration slots below.</p>
                ) : null}
              </div>
            ) : null}
            {req.reg_locked_at ? (
              <p className="text-[11px] text-gray-400">
                Registration locked · {formatDateDisplay(req.reg_locked_at)} {req.reg_locked_by ? <>· {req.reg_locked_by}</> : null}
              </p>
            ) : null}
            {req.status === "Registration Scheduling Pending" ? (
              <BuyerTransferActions req={{ req_id: req.req_id, status: req.status }} buyerName={buyerName} apiBase={API} onUpdated={refreshTrackingData} />
            ) : null}
          </div>
        );
      case 9:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return (
          <div className="space-y-3">
            {req.status === "Total Payment Requested" && String(req.total_amount_requested || "").trim() && (
              <div className="rounded-lg border border-teal-500/45 bg-teal-950/30 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-teal-200">Registration balance</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Due: <span className="text-amber-300 font-mono">{req.total_amount_requested}</span>
                  </p>
                  {req.authority_reg_locked_date ? (
                    <p className="text-[10px] text-gray-500 mt-1">Locked slot: {formatDateDisplay(req.authority_reg_locked_date)}</p>
                  ) : null}
                </div>
                <Button asChild size="sm" className="bg-teal-600 hover:bg-teal-700 shrink-0">
                  <Link to={`/user/total-payment?req=${encodeURIComponent(req.req_id)}`}>
                    <Wallet className="w-3.5 h-3.5 mr-1.5" /> Pay total
                  </Link>
                </Button>
              </div>
            )}
            {req.total_receipt_id ? (
              <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/25 p-3 space-y-2">
                <p className="text-xs font-semibold text-cyan-200">Digital receipt — total payment</p>
                {(() => {
                  const o = parseAdvanceReceiptJson(req.total_receipt_json);
                  if (!o) {
                    return <p className="text-[11px] font-mono text-cyan-300">{req.total_receipt_id}</p>;
                  }
                  return (
                    <div className="text-[11px] text-gray-300 space-y-1.5">
                      <p className="font-mono text-cyan-300">{req.total_receipt_id}</p>
                      <p>
                        Amount <span className="font-mono text-amber-200">{o.amount}</span>
                        {o.paid_at ? <> · Paid {formatDateDisplay(o.paid_at)}</> : null}
                      </p>
                      {o.explorer_tx_url ? (
                        <a href={o.explorer_tx_url} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline block truncate">
                          View transaction
                        </a>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-cyan-500/40 text-cyan-200 h-8"
                        onClick={() =>
                          downloadTotalReceiptTxt(String(req.total_receipt_id || req.req_id), String(req.req_id), String(req.total_receipt_id || ""), o)
                        }
                      >
                        <Download className="w-3 h-3 mr-1.5" />
                        Download total receipt
                      </Button>
                    </div>
                  );
                })()}
              </div>
            ) : null}
            <div className="text-[10px] text-gray-500 space-y-0.5 border-t border-gray-800 pt-2">
              {req.total_requested_at ? (
                <p>
                  Balance requested · {formatDateDisplay(req.total_requested_at)}
                  {req.total_requested_by ? <> · {req.total_requested_by}</> : null}
                  {req.total_amount_requested ? <> · {req.total_amount_requested}</> : null}
                </p>
              ) : null}
              {req.total_paid_at ? (
                <p>
                  Total paid · {formatDateDisplay(req.total_paid_at)} {req.total_paid_by ? <>· {req.total_paid_by}</> : null}
                </p>
              ) : null}
              {req.total_confirmed_at ? (
                <p>
                  Balance confirmed · {formatDateDisplay(req.total_confirmed_at)} {req.total_confirmed_by ? <>· {req.total_confirmed_by}</> : null}
                </p>
              ) : null}
              {req.registration_done_at ? (
                <p>
                  Registration completed · {formatDateDisplay(req.registration_done_at)} {req.registration_decision ? <>· {req.registration_decision}</> : null}
                </p>
              ) : null}
            </div>
          </div>
        );
      case 10:
        if (isFuture) return <p className="text-gray-600">Not reached yet.</p>;
        return (
          <div className="space-y-2">
            {req.certificate_url ? (
              <div className="rounded-lg border border-emerald-800/50 bg-gray-900/80 p-3">
                <p className="text-xs font-semibold text-emerald-100 mb-1">Digital certificate (registration)</p>
                <p className="text-[10px] text-gray-500 mb-2">Not the same as site-visit Patta / EC / Chitta.</p>
                <a className="text-primary hover:underline text-sm" href={`${API}/uploads/${req.certificate_url}`} target="_blank" rel="noreferrer">
                  Download certificate
                </a>
              </div>
            ) : (
              <p className="text-gray-500 text-[11px]">Certificate appears here after registration is completed.</p>
            )}
            {req.transfer_completed_at ? (
              <p className="text-[11px] text-gray-400">
                Transfer completed · {formatDateDisplay(req.transfer_completed_at)}
              </p>
            ) : null}
            {req.digital_sign_ack_at ? (
              <p className="text-[11px] text-gray-400">Digital signature · {formatDateDisplay(req.digital_sign_ack_at)}</p>
            ) : null}
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <>
      <div className="mb-5">
        <div className="flex justify-between text-xs text-muted-foreground mb-2">
          <span>Progress</span>
          <span>
            Step {currentStep + 1} of {trackingTemplate.length}
          </span>
        </div>
        <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-500"
            style={{ width: `${((currentStep + 1) / trackingTemplate.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="relative">
        {trackingTemplate.map((step, index) => {
          const skippedScale = index === 6 && scaleStepSkippedByChoice;
          const isCompleted = index < currentStep && !skippedScale;
          const isCurrent = index === currentStep;
          return (
            <div key={index} className="flex gap-3 pb-6 last:pb-0">
              <div className="flex flex-col items-center shrink-0">
                <div
                  className={`h-8 w-8 rounded-full flex items-center justify-center border-2 transition-colors text-[10px] font-semibold ${
                    skippedScale
                      ? "border-dashed border-gray-600 bg-gray-900 text-gray-500"
                      : isCompleted
                        ? "bg-primary border-primary text-black"
                        : isCurrent
                          ? "bg-gray-900 border-primary text-primary"
                          : "bg-gray-900 border-gray-700 text-gray-500"
                  }`}
                >
                  {skippedScale ? "—" : isCompleted ? <CheckCircle className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
                </div>
                {index < trackingTemplate.length - 1 && (
                  <div className={`w-0.5 flex-1 min-h-[12px] mt-2 ${isCompleted || skippedScale ? "bg-primary/50" : "bg-gray-700"}`} />
                )}
              </div>
              <div className="flex-1 min-w-0 pb-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3
                    className={`font-medium text-sm md:text-base ${
                      skippedScale ? "text-gray-500" : isCurrent ? "text-primary" : isCompleted ? "text-white" : "text-gray-500"
                    }`}
                  >
                    {step.title}
                  </h3>
                  <div className="text-[11px] text-gray-500 shrink-0 space-x-2">
                    {index === 0 && req.submission_date ? <span>{formatDateDisplay(req.submission_date)}</span> : null}
                    {index === 2 && req.status === "Visit Locked" && req.authority_locked_date ? (
                      <span className="text-green-500/95">Locked: {formatDateDisplay(req.authority_locked_date)}</span>
                    ) : null}
                  </div>
                </div>
                <p
                  className={`text-xs md:text-sm mt-0.5 mb-0 ${
                    isCurrent ? "text-gray-300" : isCompleted ? "text-gray-500" : "text-gray-600"
                  }`}
                >
                  {step.description}
                </p>
                <div className={panelClass(index)}>{renderStepInner(index)}</div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
