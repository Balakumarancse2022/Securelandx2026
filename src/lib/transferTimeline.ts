/** Shared transfer pipeline steps (aligned with buyer Status Tracking). */
export const TRANSFER_TIMELINE_STEPS = [
  { title: "Request submitted", description: "Buy request sent to you" },
  { title: "Owner selected 2 dates", description: "You proposed visit slots" },
  { title: "Authority locked 1 date", description: "Final site visit date" },
  { title: "Visit completed", description: "Site visit done" },
  { title: "Documents submitted", description: "Patta, EC, Chitta with authority" },
  { title: "Documents verified", description: "Authority decision" },
  {
    title: "Scale verification",
    description:
      "If buyer chose scale: you approve → 3→2→1 dates and authority visit first; advance payment opens only after scale verification is done. Skipped on direct path",
  },
  { title: "Advance payment", description: "Buyer pays advance (after scale verification on the scale path; from listing when set)" },
  { title: "Registration scheduling", description: "Registration slots" },
  { title: "Total payment (registration)", description: "Balance before registration" },
  { title: "Ownership transferred", description: "Transfer complete" },
] as const;

/**
 * Human-readable audit lines per transfer step (0–10), from one buy-request row.
 * Used on the owner Sell requests expanded timeline.
 */
export function getOwnerStepDecisionLines(row: Record<string, unknown>): string[][] {
  const lines: string[][] = Array.from({ length: 11 }, () => []);
  const S = (k: string) => String(row[k] ?? "").trim();
  const add = (step: number, text: string) => {
    const t = text.trim();
    if (t) lines[step].push(t);
  };
  const pair = (label: string, key: string) => {
    const v = S(key);
    return v ? `${label}: ${v}` : "";
  };

  add(0, pair("Submitted", "submission_date"));

  add(1, pair("Slots recorded", "owner_selected_at"));
  add(1, pair("By", "owner_selected_by"));
  add(1, S("owner_selected_date1") ? `Proposed date 1: ${S("owner_selected_date1")}` : "");
  add(1, S("owner_selected_date2") ? `Proposed date 2: ${S("owner_selected_date2")}` : "");
  {
    const l1 = S("owner_visit_location1");
    const l2 = S("owner_visit_location2");
    if (l1 && l2 && l1 !== l2) {
      add(1, `Meeting place: ${l1}`);
      add(1, `Also noted: ${l2}`);
    } else if (l1 || l2) {
      add(1, `Meeting place: ${l1 || l2}`);
    }
  }
  if (S("visit_authority_direct") === "1") add(1, "Visit lock: authority chose 1 date from buyer proposals (direct)");

  add(2, pair("Locked at", "authority_locked_at"));
  add(2, S("authority_locked_date") ? `Visit date: ${S("authority_locked_date")}` : "");
  add(2, pair("By", "authority_locked_by"));

  add(3, pair("Visit completed", "visit_done_at"));
  add(3, pair("By", "visit_done_by"));
  add(3, pair("Also recorded", "visit_completed_at"));

  add(4, pair("Documents uploaded", "owner_docs_submitted_at"));
  add(4, pair("Package logged", "docs_submitted_at"));
  add(4, pair("By", "docs_submitted_by"));

  add(5, pair("Authority reviewed", "authority_reviewed_at"));
  add(5, S("docs_review_decision") ? `Decision: ${S("docs_review_decision")}` : "");
  add(5, pair("Reviewer", "docs_reviewed_by"));
  if (S("authority_rejection_reason")) add(5, `Authority note: ${S("authority_rejection_reason")}`);
  add(5, pair("Buyer acknowledged", "buyer_ack_docs_at"));
  if (S("buyer_ack_docs_decision")) add(5, `Buyer: ${S("buyer_ack_docs_decision")}`);
  if (S("buyer_ack_docs_reason")) add(5, `Buyer note: ${S("buyer_ack_docs_reason")}`);
  if (S("buyer_docs_path")) add(5, `Path: ${S("buyer_docs_path") === "direct" ? "registration scheduling after advance (no scale)" : "scale verification first, then advance after authority marks scale done"}`);
  if (S("owner_scale_path_decision")) add(5, `Owner scale path: ${S("owner_scale_path_decision")}`);
  if (S("owner_scale_path_reason")) add(5, `Owner note: ${S("owner_scale_path_reason")}`);

  add(6, pair("Scale locked", "scale_locked_at"));
  if (S("authority_scale_locked_date")) add(6, `Locked date: ${S("authority_scale_locked_date")}`);
  add(6, pair("Scale visit done", "scale_done_at"));
  if (S("scale_decision")) add(6, `Decision: ${S("scale_decision")}`);
  if (S("scale_rejection_reason")) add(6, `Reason: ${S("scale_rejection_reason")}`);

  add(7, pair("Advance requested", "advance_requested_at"));
  if (S("advance_amount_requested")) add(7, `Amount requested: ${S("advance_amount_requested")}`);
  add(7, pair("Paid", "advance_paid_at"));
  if (S("advance_paid_amount")) add(7, `Paid amount: ${S("advance_paid_amount")}`);
  add(7, pair("Confirmed by owner", "advance_confirmed_at"));

  add(8, pair("Registration locked", "reg_locked_at"));
  if (S("authority_reg_locked_date")) add(8, `Locked date: ${S("authority_reg_locked_date")}`);
  if (S("registration_decision")) add(8, `Decision: ${S("registration_decision")}`);
  if (S("registration_rejection_reason")) add(8, `Reason: ${S("registration_rejection_reason")}`);

  add(9, pair("Balance requested", "total_requested_at"));
  add(9, pair("Balance paid", "total_paid_at"));
  add(9, pair("Balance confirmed", "total_confirmed_at"));
  if (S("total_paid_amount")) add(9, `Amount: ${S("total_paid_amount")}`);
  add(9, pair("Registration completed", "registration_done_at"));

  add(10, pair("Transfer completed", "transfer_completed_at"));
  add(10, pair("Digital signature", "digital_sign_ack_at"));
  if (S("certificate_number")) add(10, `Certificate no.: ${S("certificate_number")}`);

  const raw = S("reschedule_log_json");
  if (raw) {
    try {
      const arr = JSON.parse(raw) as unknown;
      if (Array.isArray(arr)) {
        for (const ent of arr) {
          if (!ent || typeof ent !== "object") continue;
          const o = ent as Record<string, unknown>;
          const phase = String(o.phase ?? "").toLowerCase();
          const at = String(o.at ?? o.timestamp ?? "").trim();
          const reason = String(o.reason ?? "").trim();
          const by = String(o.by ?? "").trim();
          const bits = [at && `At ${at}`, by && `By ${by}`, reason].filter(Boolean);
          const msg = bits.length ? `Reschedule (${phase || "schedule"}): ${bits.join(" · ")}` : "";
          if (phase.includes("reg") || phase.includes("registration")) add(8, msg);
          else if (phase.includes("scale")) add(6, msg);
          else {
            add(7, msg);
          }
        }
      }
    } catch {
      /* ignore bad JSON */
    }
  }

  return lines;
}

/**
 * Same index for buyer Status Tracking, owner Sell requests, and authority process timeline (0–10).
 * "Documents Rejected" is step 5 (authority decision recorded), not 4 — so the UI does not look stuck
 * on "Documents submitted" after a rejection.
 */
export function getTransferTimelineIndex(status: string): number {
  if (status === "Pending Owner Review") return 0;
  if (status === "Pending Authority Lock") return 1;
  if (status === "Visit Locked") return 2;
  if (status === "Documents Pending") return 3;
  if (status === "Documents Submitted") return 4;
  if (status === "Documents Rejected") return 5;
  if (status === "Buyer Review Pending") return 5;
  if (status === "Buyer Declined After Verification") return 5;
  if (status === "Owner Scale Approval Pending") return 5;
  if (status === "Owner Declined Scale Path") return 5;
  if (status === "Scale Verification Pending") return 6;
  if (status === "Scale Dates Proposed") return 6;
  if (status === "Pending Scale Authority Lock") return 6;
  if (status === "Scale Visit Locked") return 6;
  if (status === "Scale Rejected") return 6;
  if (status === "Advance Payment Pending") return 7;
  if (status === "Advance Payment Requested") return 7;
  if (status === "Advance Payment Paid") return 7;
  if (status === "Advance Payment Confirmed") return 7;
  if (status === "Registration Scheduling Pending") return 8;
  if (status === "Registration Dates Proposed") return 8;
  if (status === "Pending Registration Authority Lock") return 8;
  if (status === "Total Payment Requested") return 9;
  if (status === "Total Payment Paid") return 9;
  if (status === "Registration Locked") return 9;
  if (status === "Registration Rejected") return 9;
  if (status === "Ownership Transferred") return 10;
  return 4;
}
