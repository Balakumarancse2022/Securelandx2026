import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import {
  AlertTriangle,
  Camera,
  CheckCircle,
  Copy,
  QrCode,
  Search,
  Shield,
  Sparkles,
} from "lucide-react";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ScanPayload =
  | { kind: "json"; raw: string; value: Record<string, unknown> }
  | { kind: "text"; raw: string; value: string };

const API = getApiBase();

/** Status in QR: Active/Live or SecureLandX phrases (incl. common typo verfied). */
function getLandRecordStatus(obj: Record<string, unknown> | null | undefined) {
  if (!obj || typeof obj !== "object") {
    return { raw: "", isActiveLabel: false, headline: "Unknown" as string };
  }
  const raw = String(
    (obj as Record<string, unknown>).Status ??
      (obj as Record<string, unknown>).status ??
      (obj as Record<string, unknown>).LAND_STATUS ??
      "",
  ).trim();
  const norm = raw.toLowerCase();
  const isSlxPhrase =
    norm.includes("securelandx") || (norm.includes("verfied") && norm.includes("secureland"));
  const isActiveLabel = norm === "active" || norm === "live" || isSlxPhrase;
  let headline = raw || "—";
  if (isSlxPhrase) headline = "SecureLandX";
  else if (norm === "active" || norm === "live") headline = "Active";
  return { raw, isActiveLabel, headline };
}

type LandDetailsApi = {
  land_id?: string;
  survey_no?: string;
  patta_no?: string;
  owner_name?: string;
  village?: string;
  taluk?: string;
  district?: string;
  area_acres?: string;
  land_type?: string;
  market_price?: string;
  description?: string;
  date_added?: string;
  image_url?: string;
  source_request_id?: string;
};

type LedgerApi = {
  status?: string;
  match?: boolean;
  ledger_verified?: boolean;
  securelandx_verified?: boolean;
  mismatch_fields?: string[];
  message?: string;
  blockchain_anchor?: string | null;
  chain_block_hash?: string | null;
  canonical_integrity_hash?: string;
  land_details?: LandDetailsApi | null;
};

function QRVerify() {
  const [searchParams] = useSearchParams();
  const [landId, setLandId] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [scanEnabled, setScanEnabled] = useState(false);
  const [scanError, setScanError] = useState<string>("");
  const [payload, setPayload] = useState<ScanPayload | null>(null);
  const [listingLookup, setListingLookup] = useState<LandDetailsApi | null>(null);
  const [listingLookupLoading, setListingLookupLoading] = useState(false);
  const [listingLookupError, setListingLookupError] = useState<string | null>(null);
  const [buyerAccount, setBuyerAccount] = useState<{
    email: string;
    verified: boolean;
    verifiedAt?: string;
    snapshotStr?: string;
  } | null>(null);
  const [qrLinkPwd, setQrLinkPwd] = useState("");
  const [qrLinkBusy, setQrLinkBusy] = useState(false);
  const [qrLinkMsg, setQrLinkMsg] = useState<string | null>(null);
  const [ledgerInfo, setLedgerInfo] = useState<LedgerApi | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const scannerRef = useRef<any>(null);
  const regionId = "securelandx-qr-reader";

  const resolveInputToResult = useCallback(
    async (rawInput: string) => {
      const raw = rawInput.trim();
      if (!raw) return;

      if (/^LND-[A-Z0-9]+$/i.test(raw)) {
        const lid = raw.toUpperCase();
        setLedgerInfo(null);
        setListingLookup(null);
        setListingLookupError(null);
        setPayload({ kind: "text", raw: lid, value: lid });
        setListingLookupLoading(true);
        try {
          const res = await axios.get<{ status?: string; data?: LandDetailsApi; message?: string }>(
            `${API}/buyer/public-live-land/${encodeURIComponent(lid)}`,
          );
          if (res.data?.status === "success" && res.data.data) {
            setListingLookup(res.data.data);
          } else {
            setListingLookup(null);
            setListingLookupError(res.data?.message || "Listing not found");
          }
        } catch (e: unknown) {
          setListingLookup(null);
          const ax = e as { response?: { data?: { message?: string } }; message?: string };
          setListingLookupError(ax?.response?.data?.message || ax?.message || "Could not load listing");
        } finally {
          setListingLookupLoading(false);
        }
        return;
      }

      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          setListingLookup(null);
          setListingLookupError(null);
          setPayload({ kind: "json", raw, value: parsed as Record<string, unknown> });
          return;
        }
      } catch {
        // not JSON
      }
      setListingLookup(null);
      setListingLookupError(null);
      setPayload({ kind: "text", raw, value: raw });
    },
    [API],
  );

  const handleVerify = async () => {
    const raw = landId.trim();
    if (!raw) return;
    setVerifying(true);
    setScanError("");
    try {
      await resolveInputToResult(raw);
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    const l = searchParams.get("land")?.trim();
    if (l && /^LND-[A-Z0-9]+$/i.test(l)) {
      setLandId(l.toUpperCase());
    }
  }, [searchParams]);

  const payloadTitle = useMemo(() => {
    if (!payload) return "";
    if (payload.kind === "text" && /^LND-[A-Z0-9]+$/i.test(payload.raw)) {
      return `Land ID • ${payload.raw}`;
    }
    if (payload.kind === "json") {
      const obj = payload.value || {};
      const landIdLike = String((obj as { LandID?: string }).LandID || (obj as { land_id?: string }).land_id || "").trim();
      return landIdLike ? `Owner QR • ${landIdLike}` : "Owner QR • JSON";
    }
    return "Pasted text";
  }, [payload]);

  const landStatus = useMemo(() => {
    if (!payload || payload.kind !== "json") return null;
    return getLandRecordStatus(payload.value as Record<string, unknown>);
  }, [payload]);

  useEffect(() => {
    if (!payload || payload.kind !== "json") {
      setLedgerInfo(null);
      return;
    }
    const v = payload.value as Record<string, unknown>;
    const landId = String(v.LandID ?? v.land_id ?? "").trim();
    if (!landId) {
      setLedgerInfo(null);
      return;
    }
    let cancelled = false;
    setLedgerLoading(true);
    setLedgerInfo(null);
    axios
      .post<LedgerApi>(`${API}/verify-land-qr-ledger`, v)
      .then((res) => {
        if (!cancelled) setLedgerInfo(res.data || null);
      })
      .catch(() => {
        if (!cancelled) setLedgerInfo({ status: "error", ledger_verified: false, match: false, message: "Could not reach ledger service." });
      })
      .finally(() => {
        if (!cancelled) setLedgerLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [payload]);

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      try {
        setScanError("");
        const mod = await import("html5-qrcode");
        if (cancelled) return;

        const { Html5Qrcode } = mod;
        const qr = new Html5Qrcode(regionId, { verbose: false });
        scannerRef.current = qr;

        await qr.start(
          { facingMode: "environment" },
          {
            fps: 12,
            qrbox: { width: 260, height: 260 },
            aspectRatio: 1.0,
            disableFlip: true,
          },
          (decodedText: string) => {
            const raw = String(decodedText || "").trim();
            if (!raw) return;

            try {
              qr.stop().catch(() => {});
            } catch {
              // ignore
            }
            setScanEnabled(false);
            setLandId(raw.length < 400 ? raw : raw.slice(0, 400));
            void resolveInputToResult(raw);
          },
          () => {
            // ignore per-frame decode errors (common)
          }
        );
      } catch (e: any) {
        const msg =
          e?.message ||
          "Camera start failed. Please allow camera permission or use manual paste.";
        setScanError(msg);
        setScanEnabled(false);
      }
    };

    const stop = async () => {
      try {
        const qr = scannerRef.current;
        if (qr) {
          scannerRef.current = null;
          await qr.stop();
          await qr.clear();
        }
      } catch {
        // ignore
      }
    };

    if (scanEnabled) start();
    else stop();

    return () => {
      cancelled = true;
      stop();
    };
  }, [scanEnabled, resolveInputToResult]);

  useEffect(() => {
    const email = localStorage.getItem("userEmail");
    if (email) {
      setBuyerAccount({
        email,
        verified: localStorage.getItem("userQrVerified") === "1",
        verifiedAt: localStorage.getItem("userQrVerifiedAt") || undefined,
        snapshotStr: localStorage.getItem("userQrSnapshot") || undefined,
      });
    } else {
      setBuyerAccount(null);
    }
  }, []);

  const storedSnapPreview = useMemo(() => {
    const s = buyerAccount?.snapshotStr;
    if (!s?.trim()) return null;
    try {
      const o = JSON.parse(s) as { verified_at?: string; raw?: string; kind?: string };
      return {
        at: o.verified_at || buyerAccount?.verifiedAt || "",
        raw: o.raw || "",
        kind: o.kind || "",
      };
    } catch {
      return { at: buyerAccount?.verifiedAt || "", raw: s, kind: "text" };
    }
  }, [buyerAccount?.snapshotStr, buyerAccount?.verifiedAt]);

  const linkQrToAccount = async () => {
    if (!buyerAccount?.email) return;
    setQrLinkMsg(null);
    setQrLinkBusy(true);
    try {
      const body: Record<string, string> = {
        email: buyerAccount.email,
        password: qrLinkPwd,
      };
      if (payload) {
        body.qrRaw = payload.raw;
        body.qrKind = payload.kind;
      }
      const res = await axios.post(`${API}/userorg/set-qr-verified`, body);
      if (res.data?.status === "success") {
        const at = String(res.data.qr_verified_at || "");
        const snap = String(res.data.qr_verified_snapshot || "");
        localStorage.setItem("userQrVerified", "1");
        localStorage.setItem("userQrVerifiedAt", at);
        localStorage.setItem("userQrSnapshot", snap);
        setBuyerAccount({
          email: buyerAccount.email,
          verified: true,
          verifiedAt: at,
          snapshotStr: snap,
        });
        setQrLinkPwd("");
        setQrLinkMsg(
          payload
            ? "Saved: verified + scanned QR data stored on your account."
            : "Account marked QR verified. Scan/paste a QR next time to attach payload.",
        );
      } else {
        setQrLinkMsg(res.data?.message || "Could not update.");
      }
    } catch (e: any) {
      setQrLinkMsg(e?.response?.data?.message || e?.message || "Request failed.");
    } finally {
      setQrLinkBusy(false);
    }
  };

  const pageInner = (
    <>
      <div className="text-center mb-10">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-semibold tracking-wide">
          <Sparkles className="h-4 w-4" />
          SecureLandX • Live QR Verification
        </div>

        <div className="mt-5 flex items-center justify-center">
          <div className="h-20 w-20 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
            <QrCode className="h-10 w-10 text-primary" />
          </div>
        </div>

        <h1 className="mt-6 text-4xl md:text-5xl font-extrabold text-foreground tracking-tight">Scan & View Land QR Details</h1>
        <p className="mt-3 text-muted-foreground max-w-2xl mx-auto leading-relaxed">
          Camera scan panna data instant-aa indha page-la show aagum. Illa na QR payload / Land ID paste panni verify pannalaam.
        </p>
      </div>

          {/* Search Input */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-8">
            <div className="lg:col-span-3 glass-card p-6 border border-border/60 bg-card/70 backdrop-blur-md">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <Shield className="h-5 w-5 text-primary" />
                  <h2 className="font-semibold text-foreground tracking-tight">Paste & Verify</h2>
                </div>
                <Button
                  variant={scanEnabled ? "secondary" : "default"}
                  className={scanEnabled ? "" : "bg-primary hover:bg-primary/90 text-black font-bold"}
                  onClick={() => {
                    setScanError("");
                    setScanEnabled((v) => !v);
                  }}
                >
                  <Camera className="h-4 w-4 mr-2" />
                  {scanEnabled ? "Stop Camera" : "Start Camera Scan"}
                </Button>
              </div>

              <div className="flex gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <Input
                    placeholder={'Land ID (LND-…) or paste owner’s full QR JSON'}
                    value={landId}
                    onChange={(e) => setLandId(e.target.value)}
                    className="pl-10 bg-secondary h-12 border-border/60"
                  />
                </div>
                <Button size="lg" onClick={handleVerify} disabled={verifying || !landId.trim()}>
                  {verifying ? "Verifying..." : "Verify"}
                </Button>
              </div>

              {scanError && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200 animate-in fade-in-0 slide-in-from-bottom-2">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-red-300" />
                  <div className="leading-relaxed">
                    <div className="font-semibold">Camera error</div>
                    <div className="text-red-200/90">{scanError}</div>
                  </div>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                <span className="flex items-center gap-2">
                  <QrCode className="h-4 w-4" />
                  Camera scan recommended (mobile best). Desktop: allow camera permission.
                </span>
                <Link to="/" className="hover:text-primary transition-colors">
                  Back to Home
                </Link>
              </div>
            </div>

            <div className="lg:col-span-2 glass-card p-6 border border-border/60 bg-card/70 backdrop-blur-md">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-primary" />
                  <h2 className="font-semibold text-foreground tracking-tight">Live Camera</h2>
                </div>
                <div
                  className={`text-[10px] font-bold tracking-wider px-2 py-1 rounded-full border ${
                    scanEnabled
                      ? "bg-green-500/10 text-green-300 border-green-500/30"
                      : "bg-secondary/40 text-muted-foreground border-border/60"
                  }`}
                >
                  {scanEnabled ? "SCANNING" : "IDLE"}
                </div>
              </div>

              <div className="relative rounded-xl border border-border/60 overflow-hidden bg-black/40">
                <div
                  id={regionId}
                  className="w-full min-h-[320px] flex items-center justify-center"
                />
                {!scanEnabled && (
                  <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                    <div className="space-y-3">
                      <div className="mx-auto h-12 w-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                        <Camera className="h-6 w-6 text-primary" />
                      </div>
                      <div className="text-sm font-semibold text-foreground">Ready to scan</div>
                      <div className="text-xs text-muted-foreground leading-relaxed">
                        Tap <b className="text-primary">Start Camera Scan</b> and point to the land owner QR.
                      </div>
                    </div>
                  </div>
                )}

                {scanEnabled && (
                  <div className="pointer-events-none absolute inset-0">
                    <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/40" />
                    <div className="absolute inset-6 rounded-2xl border border-primary/30 shadow-[0_0_40px_hsl(var(--primary)/0.15)]" />
                  </div>
                )}
              </div>

              <div className="mt-4 text-xs text-muted-foreground">
                Tip: QR brightness increase panni, camera focus steady-a veinga.
              </div>
            </div>
          </div>

          {buyerAccount ? (
            <div className="mb-8 rounded-xl border border-emerald-500/25 bg-emerald-950/25 p-4">
              <div className="text-xs font-semibold tracking-wide text-emerald-200/90 mb-2">
                Your buyer account — QR scan status
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                <span className="font-mono text-xs opacity-90">{buyerAccount.email}</span>
                <span className="text-muted-foreground">·</span>
                {buyerAccount.verified ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                    <CheckCircle className="h-4 w-4" /> Verified
                  </span>
                ) : (
                  <span className="text-amber-400 font-medium">Unverified</span>
                )}
              </div>
              {!buyerAccount.verified ? (
                <div className="mt-3 space-y-2">
                  {!payload ? (
                    <p className="text-[10px] text-amber-200/80 leading-snug">
                      Tip: Paste or scan a QR above first — that payload will be saved with your verification.
                    </p>
                  ) : (
                    <p className="text-[10px] text-emerald-200/80">
                      Current decode will be stored (raw payload) when you confirm below.
                    </p>
                  )}
                  <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <label className="text-[10px] text-muted-foreground block mb-1">Password (confirm identity)</label>
                      <Input
                        type="password"
                        value={qrLinkPwd}
                        onChange={(e) => setQrLinkPwd(e.target.value)}
                        placeholder="Your login password"
                        className="h-10 bg-secondary/80"
                      />
                    </div>
                    <Button
                      type="button"
                      className="bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
                      disabled={qrLinkBusy || !qrLinkPwd.trim()}
                      onClick={() => void linkQrToAccount()}
                    >
                      {qrLinkBusy ? "Saving…" : "Mark account as QR verified"}
                    </Button>
                  </div>
                </div>
              ) : null}
              {buyerAccount.verified && storedSnapPreview?.raw ? (
                <details className="mt-3 rounded-lg border border-emerald-500/20 bg-black/20 px-3 py-2 text-left">
                  <summary className="text-xs text-emerald-300/95 cursor-pointer">Stored QR data (server)</summary>
                  {storedSnapPreview.at ? (
                    <p className="text-[10px] text-muted-foreground mt-2">Saved at: {storedSnapPreview.at}</p>
                  ) : null}
                  <p className="text-[10px] text-muted-foreground mt-1">Kind: {storedSnapPreview.kind || "—"}</p>
                  <pre className="text-[10px] mt-2 font-mono text-gray-300 whitespace-pre-wrap break-all max-h-36 overflow-auto p-2 rounded bg-black/30 border border-gray-800">
                    {storedSnapPreview.raw}
                  </pre>
                </details>
              ) : null}
              {qrLinkMsg ? <p className="mt-2 text-xs text-emerald-300/95">{qrLinkMsg}</p> : null}
            </div>
          ) : null}

          {/* Verification Result */}
          {payload ? (
            <div className="animate-in fade-in-0 slide-in-from-bottom-4 duration-500">
              <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card/60 to-card/70 backdrop-blur-md p-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="h-12 w-12 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center">
                      <CheckCircle className="h-6 w-6 text-primary" />
                    </div>
                    <div>
                      <div className="text-sm text-muted-foreground flex items-center gap-2 flex-wrap">
                        <Shield className="h-4 w-4 text-primary" />
                        Decoded successfully
                        {ledgerLoading ? (
                          <span className="text-[11px] text-cyan-300/90">Checking live ledger + chain…</span>
                        ) : null}
                        {landStatus ? (
                          <span
                            className={`ml-1 inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                              ledgerInfo?.ledger_verified
                                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
                                : landStatus.isActiveLabel
                                  ? "border-cyan-400/35 bg-cyan-500/10 text-cyan-200"
                                  : "border-amber-400/40 bg-amber-500/10 text-amber-200"
                            }`}
                          >
                            Status (QR text): {landStatus.raw || "—"}
                            {landStatus.isActiveLabel ? (
                              <span className="ml-1 font-normal normal-case text-emerald-200/80">(Active)</span>
                            ) : null}
                          </span>
                        ) : null}
                      </div>
                      <h2 className="text-2xl font-extrabold tracking-tight text-foreground">{payloadTitle}</h2>
                      {ledgerInfo?.ledger_verified ? (
                        <div className="mt-3 space-y-3">
                          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3">
                            <CheckCircle className="h-6 w-6 shrink-0 text-emerald-400" />
                            <div>
                              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-200/90">
                                SecureLandX Verified — live ledger + blockchain anchor
                              </div>
                              <div className="text-lg font-extrabold text-emerald-300">All QR fields match · Status Active</div>
                              <div className="text-[11px] text-emerald-200/75 leading-snug">
                                Payload matches SecureLandX <code className="text-emerald-100/90">live_lands</code>. Any change to
                                LandID / Survey / Patta / Owner / District / Village / Status breaks verification.
                              </div>
                            </div>
                          </div>
                          {(ledgerInfo.blockchain_anchor || ledgerInfo.chain_block_hash) && (
                            <div className="rounded-xl border border-violet-500/30 bg-violet-950/30 px-4 py-3 text-left">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-violet-200/90">
                                Blockchain-style integrity (append-only ledger)
                              </div>
                              {ledgerInfo.blockchain_anchor ? (
                                <p className="mt-1.5 font-mono text-[10px] break-all text-violet-100/90">
                                  Anchor: {ledgerInfo.blockchain_anchor}
                                </p>
                              ) : null}
                              {ledgerInfo.chain_block_hash ? (
                                <p className="mt-1 font-mono text-[10px] break-all text-violet-200/80">
                                  Block: {ledgerInfo.chain_block_hash}
                                </p>
                              ) : null}
                              {ledgerInfo.canonical_integrity_hash ? (
                                <p className="mt-1 text-[10px] text-muted-foreground">
                                  Payload hash: <span className="font-mono text-foreground/80">{ledgerInfo.canonical_integrity_hash}</span>
                                </p>
                              ) : null}
                            </div>
                          )}
                          {ledgerInfo.land_details ? (
                            <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/25 px-4 py-4 text-left">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-200/95 mb-3">
                                Verified listing details
                              </div>
                              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                                {(
                                  [
                                    ["Land ID", ledgerInfo.land_details.land_id],
                                    ["Survey No", ledgerInfo.land_details.survey_no],
                                    ["Patta No", ledgerInfo.land_details.patta_no],
                                    ["Owner", ledgerInfo.land_details.owner_name],
                                    ["District", ledgerInfo.land_details.district],
                                    ["Village", ledgerInfo.land_details.village],
                                    ["Taluk", ledgerInfo.land_details.taluk],
                                    ["Area (Acres)", ledgerInfo.land_details.area_acres],
                                    ["Land type", ledgerInfo.land_details.land_type],
                                    ["Market price (INR)", ledgerInfo.land_details.market_price],
                                    ["Listed on", ledgerInfo.land_details.date_added],
                                    ["Source request", ledgerInfo.land_details.source_request_id],
                                    ["Description", ledgerInfo.land_details.description],
                                  ] as const
                                ).map(([label, val]) =>
                                  val ? (
                                    <div key={label} className="flex flex-col border-b border-cyan-500/10 pb-1 sm:border-0">
                                      <dt className="text-muted-foreground shrink-0">{label}</dt>
                                      <dd className="font-mono text-cyan-50/95 break-all">{val}</dd>
                                    </div>
                                  ) : null,
                                )}
                              </dl>
                              {ledgerInfo.land_details.image_url ? (
                                <div className="mt-3">
                                  <p className="text-[10px] text-muted-foreground mb-1">Listing image</p>
                                  <img
                                    src={ledgerInfo.land_details.image_url}
                                    alt="Land"
                                    className="max-h-40 rounded-lg border border-border object-cover"
                                  />
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ) : payload?.kind === "text" && /^LND-[A-Z0-9]+$/i.test(payload.raw) ? (
                        <div className="mt-3 space-y-3">
                          {listingLookupLoading ? (
                            <p className="text-sm text-cyan-300/95">Loading live listing…</p>
                          ) : null}
                          {listingLookupError ? (
                            <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-100/95">
                              {listingLookupError}
                            </div>
                          ) : null}
                          {listingLookup ? (
                            <>
                              <div className="rounded-xl border border-blue-500/30 bg-blue-950/25 px-4 py-3 text-left">
                                <div className="text-xs font-semibold text-blue-200/95">Listing snapshot (Land ID only)</div>
                                <p className="text-[11px] text-blue-100/85 mt-1 leading-snug">
                                  SecureLandX seal: scan or paste the owner&apos;s full QR from My Lands (all fields).
                                </p>
                              </div>
                              <div className="rounded-xl border border-cyan-500/20 bg-cyan-950/20 px-4 py-4 text-left">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-200/95 mb-3">
                                  Listing details
                                </div>
                                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                                  {(
                                    [
                                      ["Land ID", listingLookup.land_id],
                                      ["Survey No", listingLookup.survey_no],
                                      ["Patta No", listingLookup.patta_no],
                                      ["Owner", listingLookup.owner_name],
                                      ["District", listingLookup.district],
                                      ["Village", listingLookup.village],
                                      ["Taluk", listingLookup.taluk],
                                      ["Area (Acres)", listingLookup.area_acres],
                                      ["Land type", listingLookup.land_type],
                                      ["Market price (INR)", listingLookup.market_price],
                                      ["Listed on", listingLookup.date_added],
                                      ["Source request", listingLookup.source_request_id],
                                      ["Description", listingLookup.description],
                                    ] as const
                                  ).map(([label, val]) =>
                                    val ? (
                                      <div key={label} className="flex flex-col border-b border-cyan-500/10 pb-1 sm:border-0">
                                        <dt className="text-muted-foreground shrink-0">{label}</dt>
                                        <dd className="font-mono text-cyan-50/95 break-all">{val}</dd>
                                      </div>
                                    ) : null,
                                  )}
                                </dl>
                                {listingLookup.image_url ? (
                                  <div className="mt-3">
                                    <p className="text-[10px] text-muted-foreground mb-1">Listing image</p>
                                    <img
                                      src={listingLookup.image_url}
                                      alt="Land"
                                      className="max-h-40 rounded-lg border border-border object-cover"
                                    />
                                  </div>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </div>
                      ) : !ledgerLoading && ledgerInfo && payload.kind === "json" ? (
                        <div className="mt-3 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-100/95">
                          <div className="font-semibold">Not verified against ledger</div>
                          <p className="mt-1 text-xs leading-relaxed opacity-95">{ledgerInfo.message}</p>
                          {Array.isArray(ledgerInfo.mismatch_fields) && ledgerInfo.mismatch_fields.length > 0 ? (
                            <p className="mt-2 text-[11px] font-mono text-red-200/90">
                              Mismatch: {ledgerInfo.mismatch_fields.join(", ")}
                            </p>
                          ) : null}
                        </div>
                      ) : landStatus && !landStatus.isActiveLabel && landStatus.raw ? (
                        <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-2 text-sm text-amber-100/90">
                          QR <code className="text-amber-50">Status</code> must be <strong>Active</strong> (only then eligible
                          for ledger verification).
                        </div>
                      ) : null}
                      <div className="mt-1 text-xs text-muted-foreground">
                        {payload.kind === "json"
                          ? "Full JSON below — same fields as the owner QR."
                          : payload.kind === "text" && /^LND-[A-Z0-9]+$/i.test(payload.raw)
                            ? "Land ID loads listing snapshot. Paste owner’s full QR JSON for SecureLandX verification."
                            : "Content below."}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        navigator.clipboard.writeText(payload.raw);
                      }}
                    >
                      <Copy className="h-4 w-4 mr-2" />
                      Copy payload
                    </Button>
                    <Button
                      className="bg-primary hover:bg-primary/90 text-black font-bold"
                      onClick={() => {
                        setPayload(null);
                        setLedgerInfo(null);
                        setListingLookup(null);
                        setListingLookupError(null);
                        setListingLookupLoading(false);
                        setLandId("");
                        setScanError("");
                        setScanEnabled(false);
                      }}
                    >
                      <Camera className="h-4 w-4 mr-2" />
                      Clear &amp; new scan
                    </Button>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="rounded-xl border border-border/60 bg-secondary/30 p-4">
                    <div className="text-xs font-semibold tracking-wide text-muted-foreground mb-2">
                      Raw payload
                    </div>
                    <pre className="text-xs leading-relaxed overflow-auto max-h-[320px] whitespace-pre-wrap break-words font-mono text-foreground/90">
                      {payload.raw}
                    </pre>
                  </div>

                  <div className="rounded-xl border border-border/60 bg-secondary/30 p-4">
                    <div className="text-xs font-semibold tracking-wide text-muted-foreground mb-2">
                      Parsed view
                    </div>
                    {payload.kind === "json" ? (
                      <div className="space-y-2 max-h-[320px] overflow-auto pr-1">
                        {Object.entries(payload.value).map(([k, v]) => {
                          const isStatusKey = /^status$/i.test(k);
                          const strVal = typeof v === "string" ? v : JSON.stringify(v);
                          const rowStatus = isStatusKey ? getLandRecordStatus({ Status: v } as Record<string, unknown>) : null;
                          const statusChainOk = Boolean(isStatusKey && rowStatus?.isActiveLabel && ledgerInfo?.ledger_verified);
                          return (
                            <div
                              key={k}
                              className="flex items-start justify-between gap-3 border-b border-border/40 pb-2"
                            >
                              <div className="text-xs text-muted-foreground shrink-0">{k}</div>
                              <div className="text-xs text-right break-all">
                                {statusChainOk ? (
                                  <span className="inline-flex flex-col items-end gap-0.5">
                                    <span className="font-mono font-semibold text-emerald-400">{strVal}</span>
                                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                                      → Ledger + chain verified
                                    </span>
                                  </span>
                                ) : isStatusKey && rowStatus?.isActiveLabel && !ledgerInfo?.ledger_verified ? (
                                  <span className="inline-flex flex-col items-end gap-0.5">
                                    <span className="font-mono font-semibold text-cyan-300/90">{strVal}</span>
                                    <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] text-cyan-200/90">
                                      Active (ledger check…)
                                    </span>
                                  </span>
                                ) : (
                                  <span className="font-mono text-foreground">{strVal}</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-sm text-foreground/90 leading-relaxed">
                        {payload.value}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-2 text-center text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                No payload yet. Paste data or scan a QR to see details here.
              </span>
            </div>
          )}
    </>
  );

  return (
    <div className="min-h-screen bg-background flex flex-col relative overflow-hidden">
      <Header />
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-32 -left-40 h-[520px] w-[520px] rounded-full bg-primary/20 blur-3xl animate-pulse" />
        <div className="absolute -bottom-40 -right-40 h-[560px] w-[560px] rounded-full bg-blue-500/15 blur-3xl animate-pulse" />
        <div className="absolute inset-0 opacity-[0.12] bg-[radial-gradient(circle_at_1px_1px,hsl(var(--primary))_1px,transparent_1px)] [background-size:24px_24px]" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/50" />
      </div>
      <main className="flex-1 pt-20 pb-12 px-4 relative">
        <div className="max-w-5xl mx-auto">{pageInner}</div>
      </main>
      <Footer />
    </div>
  );
}

export default QRVerify;
