import { useState } from "react";
import { ChevronDown, ChevronRight, CheckCircle2, Circle, CircleDot } from "lucide-react";
import {
  TRANSFER_TIMELINE_STEPS,
  getOwnerStepDecisionLines,
  getTransferTimelineIndex,
} from "@/lib/transferTimeline";

const fmt = (raw?: string) => {
  const s = String(raw || "").trim();
  if (!s) return "—";
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T"));
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  }
  return s;
};

type Props = {
  row: Record<string, unknown>;
  /** Summary-only until user expands (default: true). */
  compactDefault?: boolean;
  className?: string;
};

/**
 * Authority view: ongoing transfer pipeline with date/time audit lines per step.
 * Collapsed: land + current step one-liner. Expanded: full 11-step timeline with timestamps.
 */
export function AuthorityProcessTimeline({ row, compactDefault = true, className = "" }: Props) {
  const [expanded, setExpanded] = useState(!compactDefault);

  const status = String(row.status ?? "");
  const currentIdx = getTransferTimelineIndex(status);
  const lines = getOwnerStepDecisionLines(row);
  const landId = String(row.land_id ?? "—");
  const terminalComplete = status === "Ownership Transferred";
  const currentTitle = terminalComplete
    ? "Ownership transferred"
    : TRANSFER_TIMELINE_STEPS[Math.min(currentIdx, TRANSFER_TIMELINE_STEPS.length - 1)]?.title ?? status;

  const lastTouch = (() => {
    const keys = [
      "submission_date",
      "authority_locked_at",
      "visit_done_at",
      "owner_docs_submitted_at",
      "authority_reviewed_at",
      "advance_paid_at",
      "scale_locked_at",
      "scale_done_at",
      "authority_reg_locked_at",
      "registration_done_at",
      "transfer_completed_at",
    ];
    let latest = "";
    let latestMs = 0;
    for (const k of keys) {
      const v = String(row[k] ?? "").trim();
      if (!v) continue;
      const d = new Date(v.includes("T") ? v : v.replace(" ", "T"));
      const ms = d.getTime();
      if (!Number.isNaN(ms) && ms >= latestMs) {
        latestMs = ms;
        latest = v;
      }
    }
    return latest;
  })();

  if (!expanded) {
    return (
      <div className={`rounded-lg border border-gray-700/80 bg-gray-950/40 ${className}`}>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-gray-800/50 rounded-lg transition-colors"
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs text-gray-500 uppercase tracking-wide">Ongoing process</p>
            <p className="text-sm text-gray-200 truncate">
              <span className="font-mono text-primary font-semibold">{landId}</span>
              <span className="text-gray-600 mx-1">·</span>
              <span className="text-emerald-400/90">{currentTitle}</span>
            </p>
            {lastTouch ? (
              <p className="text-[11px] text-gray-500 mt-0.5">Last update: {fmt(lastTouch)}</p>
            ) : null}
            <p className="text-[10px] text-gray-600 mt-1">Click for step-by-step dates &amp; details</p>
          </div>
          <ChevronRight className="w-5 h-5 text-gray-500 shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <div className={`rounded-lg border border-gray-700/80 bg-gray-950/50 overflow-hidden ${className}`}>
      <button
        type="button"
        onClick={() => setExpanded(false)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 border-b border-gray-800 bg-gray-900/60 hover:bg-gray-800/60 text-left"
      >
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Pipeline detail — {landId}</span>
        <ChevronDown className="w-4 h-4 text-gray-500" />
      </button>
      <ol className="p-3 space-y-0 max-h-[min(70vh,520px)] overflow-y-auto">
        {TRANSFER_TIMELINE_STEPS.map((step, i) => {
          const hasAudit = Boolean(lines[i]?.length);
          const done = i < currentIdx || hasAudit || (terminalComplete && i === currentIdx);
          const current = i === currentIdx && !terminalComplete;
          const Icon = done ? CheckCircle2 : current ? CircleDot : Circle;
          const iconClass = done
            ? "text-emerald-500"
            : current
              ? "text-amber-400"
              : "text-gray-600";

          return (
            <li key={step.title} className="flex gap-3 pb-3 last:pb-0">
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconClass}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                  <span className={`text-sm font-medium ${current ? "text-amber-200" : "text-gray-200"}`}>
                    {step.title}
                  </span>
                  {current ? (
                    <span className="text-[10px] uppercase tracking-wider text-amber-500/90 font-bold">Now</span>
                  ) : null}
                </div>
                <p className="text-[11px] text-gray-500 mt-0.5">{step.description}</p>
                {lines[i]?.length ? (
                  <ul className="mt-1.5 space-y-0.5 text-[11px] text-gray-400 font-mono leading-snug">
                    {lines[i].map((line, j) => (
                      <li key={j} className="border-l border-gray-700 pl-2">
                        {line}
                      </li>
                    ))}
                  </ul>
                ) : !done ? (
                  <p className="text-[10px] text-gray-600 mt-1 italic">Pending</p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
