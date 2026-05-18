/** Parse stored advance receipt JSON from a buy request row. */
export function parseAdvanceReceiptJson(raw?: string | null): Record<string, string> | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  try {
    const o = JSON.parse(s) as Record<string, unknown>;
    if (!o || typeof o !== "object") return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(o)) {
      if (v === null || v === undefined) continue;
      out[k] = typeof v === "string" ? v : String(v);
    }
    return out;
  } catch {
    return null;
  }
}

/** Build a downloadable text receipt for buyer / owner records. */
export function buildAdvanceReceiptText(reqId: string, receiptId: string, data: Record<string, string>): string {
  const lines = [
    "══════════════════════════════════════",
    "  SecureLandX — Advance payment receipt",
    "══════════════════════════════════════",
    "",
    `Receipt ID:     ${receiptId}`,
    `Request ID:     ${reqId}`,
    `Track ID:       ${data.track_id || "—"}`,
    `Land ID:        ${data.land_id || "—"}`,
    `Survey no:      ${data.survey_no || "—"}`,
    "",
    `Amount:         ${data.amount || "—"}`,
    `Requested amt:  ${data.advance_amount_requested || "—"}`,
    `Paid by:        ${data.paid_by || "—"}`,
    `Buyer:          ${data.buyer_name || "—"}`,
    `Owner:          ${data.owner_name || "—"}`,
    `Paid at:        ${data.paid_at || "—"}`,
    "",
    `Tx hash:        ${data.tx_hash || "—"}`,
    data.explorer_tx_url ? `Explorer:       ${data.explorer_tx_url}` : "",
    "",
    `Note:           ${data.currency_note || "—"}`,
    "",
    data.next_step ? `Next step:\n${data.next_step}\n` : "",
    "— Generated from SecureLandX digital record —",
  ];
  return lines.join("\n");
}

export function downloadAdvanceReceiptTxt(
  filenameSafe: string,
  reqId: string,
  receiptId: string,
  data: Record<string, string>,
): void {
  const text = buildAdvanceReceiptText(reqId, receiptId, data);
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `SecureLandX-receipt-${filenameSafe.replace(/[^a-zA-Z0-9-_]/g, "_")}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Text receipt for total payment at registration (uses total_receipt_json fields). */
export function buildTotalReceiptText(reqId: string, receiptId: string, data: Record<string, string>): string {
  const lines = [
    "══════════════════════════════════════",
    "  SecureLandX — Total payment (registration)",
    "══════════════════════════════════════",
    "",
    `Receipt ID:     ${receiptId}`,
    `Request ID:     ${reqId}`,
    `Track ID:       ${data.track_id || "—"}`,
    `Land ID:        ${data.land_id || "—"}`,
    `Survey no:      ${data.survey_no || "—"}`,
    "",
    `Amount paid:    ${data.amount || "—"}`,
    `Amount due:     ${data.total_amount_requested || "—"}`,
    `Reg. date:      ${data.registration_locked_date || "—"}`,
    `Paid by:        ${data.paid_by || "—"}`,
    `Buyer:          ${data.buyer_name || "—"}`,
    `Owner:          ${data.owner_name || "—"}`,
    `Paid at:        ${data.paid_at || "—"}`,
    "",
    `Tx hash:        ${data.tx_hash || "—"}`,
    data.explorer_tx_url ? `Explorer:       ${data.explorer_tx_url}` : "",
    "",
    data.next_step ? `Next step:\n${data.next_step}\n` : "",
    "— Generated from SecureLandX digital record —",
  ];
  return lines.join("\n");
}

export function downloadTotalReceiptTxt(
  filenameSafe: string,
  reqId: string,
  receiptId: string,
  data: Record<string, string>,
): void {
  const text = buildTotalReceiptText(reqId, receiptId, data);
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `SecureLandX-total-${filenameSafe.replace(/[^a-zA-Z0-9-_]/g, "_")}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}
