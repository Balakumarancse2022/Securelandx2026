import { useEffect, useMemo, useState } from "react";

/** Mirrors backend `blockchain_service._SENSITIVE_KEY_PARTS` for consistent UI masking. */
const SENSITIVE_KEY_PARTS: readonly string[] = [
  "email",
  "password",
  "mobile",
  "phone",
  "full_name",
  "firstname",
  "lastname",
  "address",
  "street",
  "city",
  "zip",
  "postal",
  "aadhaar",
  "aadhar",
  "pan",
  "survey",
  "person",
  "buyer",
  "owner",
  "authorized",
  "credential",
  "token",
  "secret",
  "password_hash",
  "doc_url",
  "document",
  "patta",
  "chitta",
  "ec_doc",
  "image",
  "identity",
  "summary",
  "title",
  "reason",
  "owner_name",
  "buyer_name",
  "ipfs",
  "cid",
  "anchor",
  "wallet",
  "private",
];

function isSensitiveKey(key: string): boolean {
  const kl = key.toLowerCase();
  return SENSITIVE_KEY_PARTS.some((part) => kl.includes(part));
}

/** Python `json.dumps(..., sort_keys=True, default=str, separators=(',',':'))` shape for sealing. */
function jsonDumpPythonLike(val: unknown): string {
  if (val === null) return "null";
  const t = typeof val;
  if (t === "string") return JSON.stringify(val);
  if (t === "number" || t === "boolean") return JSON.stringify(val);
  if (t === "bigint") return JSON.stringify(String(val));
  if (t !== "object") return JSON.stringify(String(val));
  if (Array.isArray(val)) {
    return "[" + val.map((x) => jsonDumpPythonLike(x)).join(",") + "]";
  }
  const o = val as Record<string, unknown>;
  const keys = Object.keys(o).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + jsonDumpPythonLike(o[k])).join(",") + "}";
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sealValue(val: unknown): Promise<string> {
  const canon =
    val !== null && typeof val === "object" ? jsonDumpPythonLike(val) : String(val);
  const h = await sha256Hex(canon);
  return "sealed:" + h.slice(0, 48);
}

async function redactJsonObject(obj: unknown): Promise<unknown> {
  if (obj !== null && typeof obj === "object" && !Array.isArray(obj)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (isSensitiveKey(k)) {
        if (typeof v === "string" && v.startsWith("sealed:")) {
          out[k] = v;
        } else {
          out[k] = await sealValue(v);
        }
      } else if (v !== null && typeof v === "object") {
        out[k] = await redactJsonObject(v);
      } else {
        out[k] = v;
      }
    }
    return out;
  }
  if (Array.isArray(obj)) {
    return Promise.all(obj.map((x) => redactJsonObject(x)));
  }
  return obj;
}

export async function redactExplorerPayloadJson(raw: string): Promise<string> {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "{}";
  try {
    const parsed: unknown = JSON.parse(trimmed);
    const red = await redactJsonObject(parsed);
    return JSON.stringify(red, null, 2);
  } catch {
    const blob = await sealValue(trimmed);
    return JSON.stringify({ _sealed_blob: blob, _note: "opaque payload" }, null, 2);
  }
}

export function tryParseRecord(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw) as unknown;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

/** Human-readable title from tx_type (no API summary — avoids leaking PII from summaries). */
export function explorerRecordTitle(txType: string): string {
  const s = (txType || "").trim();
  if (!s) return "On-chain record";
  return s
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function useExplorerRedactedPayload(raw: string): {
  ready: boolean;
  displayJson: string;
  parsed: Record<string, unknown> | null;
} {
  const [displayJson, setDisplayJson] = useState<string>("{}");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    void redactExplorerPayloadJson(raw).then((s) => {
      if (!cancelled) {
        setDisplayJson(s);
        setReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [raw]);

  const parsed = useMemo(() => tryParseRecord(displayJson), [displayJson]);
  return { ready, displayJson, parsed };
}
