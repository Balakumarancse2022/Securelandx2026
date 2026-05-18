import { useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import {
  Database,
  Shield,
  Box,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Activity,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  Layers,
  Menu,
  X,
  Lock,
  Users,
  UserPlus,
  Gavel,
  Eye,
  Radio,
  Home,
  LayoutDashboard,
  Clock,
  Copy,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import BackButton from "@/components/BackButton";
import { toast } from "sonner";
import { AreaChart, Area, ResponsiveContainer } from "recharts";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";

function tryParseRecord(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw) as unknown;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

function prettyJson(raw: string): string {
  const rec = tryParseRecord(raw);
  if (rec) return JSON.stringify(rec, null, 2);
  try {
    const v = JSON.parse(raw) as unknown;
    return JSON.stringify(v, null, 2);
  } catch {
    return raw;
  }
}

function payloadDetailRows(parsed: Record<string, unknown> | null): { label: string; value: string }[] {
  if (!parsed) return [];
  const preferred = [
    "tx_type",
    "portal",
    "summary",
    "track_id",
    "node_id",
    "email",
    "full_name",
    "authorized_person_name",
    "mobile",
    "surveyNo",
    "authority_number",
    "ipfs_anchor_cid",
    "sealed_at",
    "req_id",
    "land_id",
  ];
  const keys = Object.keys(parsed);
  const rest = keys.filter((k) => !preferred.includes(k));
  const ordered = [...preferred.filter((k) => keys.includes(k)), ...rest.sort()];
  return ordered.map((k) => {
    const val = parsed[k];
    let value: string;
    if (val === null || val === undefined) value = "—";
    else if (typeof val === "object") value = JSON.stringify(val);
    else value = String(val);
    return { label: k.replace(/_/g, " "), value };
  });
}

function JsonLine({ line }: { line: string }) {
  const m = /^(\s*)("[^"]+")(\s*:\s*)(.*)$/.exec(line);
  if (m) {
    const rest = m[4];
    const trimmed = rest.trim();
    let valueNode: ReactNode = <span className="text-gray-300">{rest}</span>;
    if (trimmed === "true" || trimmed === "false") {
      valueNode = <span className="text-amber-400">{rest}</span>;
    } else if (trimmed === "null") {
      valueNode = <span className="text-gray-600">{rest}</span>;
    } else if (/^-?\d+\.?\d*$/.test(trimmed)) {
      valueNode = <span className="text-cyan-300">{rest}</span>;
    } else if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      valueNode = <span className="text-emerald-400/90">{rest}</span>;
    }
    return (
      <>
        {m[1]}
        <span className="text-cyan-400/90">{m[2]}</span>
        <span className="text-gray-600">{m[3]}</span>
        {valueNode}
      </>
    );
  }
  if (/^\s*[\[\]{}]\s*,?\s*$/.test(line)) {
    return <span className="text-gray-500">{line}</span>;
  }
  return <span className="text-gray-400">{line}</span>;
}

function ExplorerJsonPanel({
  raw,
  maxHeightClass = "max-h-64",
}: {
  raw: string;
  maxHeightClass?: string;
}) {
  const pretty = prettyJson(raw);
  return (
    <div
      className={`rounded-xl border border-white/10 bg-[#060608] overflow-hidden ${maxHeightClass} overflow-y-auto custom-scrollbar`}
    >
      <pre className="text-[11px] font-mono leading-relaxed p-4 m-0 whitespace-pre-wrap break-all">
        {pretty.split("\n").map((line, i) => (
          <span key={i} className="block hover:bg-white/[0.03] px-1 -mx-1 rounded">
            <JsonLine line={line} />
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  );
}

function CopyJsonButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      /* ignore */
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-gray-500 hover:text-cyan-400 transition-colors"
      aria-label="Copy JSON"
    >
      {done ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
      {done ? "Copied" : "Copy JSON"}
    </button>
  );
}

function OnChainActivityCard({
  tx,
  expanded,
  onToggle,
  sealedView = false,
}: {
  tx: ChainTx;
  expanded: boolean;
  onToggle: () => void;
  sealedView?: boolean;
}) {
  const parsed = tryParseRecord(tx.payload_json);
  const rows = payloadDetailRows(parsed);
  const pretty = prettyJson(tx.payload_json);

  return (
    <div className="border border-white/10 rounded-2xl bg-[#0c0c10] overflow-hidden">
      {sealedView && (
        <div className="px-4 py-2.5 border-b border-amber-500/20 bg-amber-500/5 text-[10px] text-amber-200/90 leading-relaxed">
          <span className="font-black uppercase tracking-widest text-amber-400">Sealed replica — </span>
          PII and sensitive fields are replaced with <span className="font-mono text-amber-300">sealed:&lt;SHA-256…&gt;</span> digests.
          Full plaintext is visible only to the network admin in this explorer.
        </div>
      )}
      <div className="p-4 border-b border-white/5 bg-black/30">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-cyan-400 px-2 py-1 rounded-md bg-cyan-500/10 border border-cyan-500/20">
              {tx.tx_type}
            </span>
            <span className="text-[10px] text-gray-600 font-mono">Block #{tx.block_index}</span>
          </div>
          <span className="text-[10px] text-gray-500 font-mono">{tx.created_at}</span>
        </div>
        <p className="text-sm text-white font-semibold mt-2">{tx.summary}</p>
      </div>

      {rows.length > 0 && (
        <div className="p-4 border-b border-white/5">
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-3">Transaction details</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
            {rows.slice(0, expanded ? undefined : 10).map((row) => (
              <div key={row.label} className="flex flex-col sm:flex-row sm:gap-3 min-w-0 border-b border-white/[0.04] sm:border-0 pb-2 sm:pb-0">
                <span className="text-[10px] uppercase tracking-wide text-gray-500 shrink-0 sm:w-36">{row.label}</span>
                <span className="text-xs font-mono text-gray-200 break-all">{row.value}</span>
              </div>
            ))}
          </div>
          {!expanded && rows.length > 10 && (
            <p className="text-[10px] text-gray-600 mt-2">+{rows.length - 10} more fields in full JSON</p>
          )}
        </div>
      )}

      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">Payload (JSON)</p>
          <div className="flex items-center gap-3">
            <CopyJsonButton text={pretty} />
            <button
              type="button"
              onClick={onToggle}
              className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-cyan-500/80 hover:text-cyan-400"
            >
              {expanded ? (
                <>
                  Collapse <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Expand <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
        {expanded ? (
          <ExplorerJsonPanel raw={tx.payload_json} maxHeightClass="max-h-[min(420px,50vh)]" />
        ) : (
          <ExplorerJsonPanel raw={tx.payload_json} maxHeightClass="max-h-24" />
        )}
      </div>
    </div>
  );
}

const TOKEN_KEY = "slx_node_session_token";
const EXPLORER_ROLE_KEY = "slx_explorer_role";

type BlockRow = {
  index: number;
  timestamp: string;
  data: string;
  nonce: number;
  previous_hash: string;
  hash: string;
};

type ChainTx = {
  tx_type: string;
  summary: string;
  payload_json: string;
  block_index: number;
  created_at: string;
};

type TrackStep = {
  label: string;
  status: string;
  terminal?: boolean;
  variant?: string;
};

export default function CentralExplorer() {
  const API = useMemo(() => getApiBase(), []);

  const [authView, setAuthView] = useState<"login" | "register">("login");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userRole, setUserRole] = useState<"node" | "guest">("guest");
  const [loginCreds, setLoginCreds] = useState({ email: "", password: "" });
  const [registerForm, setRegisterForm] = useState({
    portal_access: "User" as "User" | "Land Owner" | "Authority",
    authorized_person_name: "",
    email: "",
    mobile: "",
    password: "",
  });
  const [assignedNodeId, setAssignedNodeId] = useState<string | null>(null);

  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(TOKEN_KEY) || null);
  const [explorerRole, setExplorerRole] = useState<"admin" | "node" | null>(() => {
    const r = sessionStorage.getItem(EXPLORER_ROLE_KEY);
    if (r === "admin" || r === "node") return r;
    return null;
  });

  const [blocks, setBlocks] = useState<BlockRow[]>([]);
  const [chainTx, setChainTx] = useState<ChainTx[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState<
    "dashboard" | "node" | "nodeLedger" | "blocks" | "crypto" | "approvals" | "central"
  >("dashboard");
  const [selectedBlock, setSelectedBlock] = useState<BlockRow | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [syncProgress, setSyncProgress] = useState(0);
  const [syncMode, setSyncMode] = useState(false);

  const [nodeSession, setNodeSession] = useState<{
    node_id: string;
    sync_enabled: boolean;
    workflow_status: string;
    authorized_person_name: string;
  } | null>(null);

  const [nodeSubView, setNodeSubView] = useState<"menu" | "request" | "track">("menu");
  const [trackIdInput, setTrackIdInput] = useState("");
  const [trackData, setTrackData] = useState<{
    track_id: string;
    workflow_status: string;
    steps: TrackStep[];
    rejected: boolean;
    approved: boolean;
    sync_enabled: boolean;
  } | null>(null);

  const [btcSeries, setBtcSeries] = useState<{ t: number; price: number }[]>([]);
  const [ethSeries, setEthSeries] = useState<{ t: number; price: number }[]>([]);
  const [btcSpot, setBtcSpot] = useState({ price: 0, chg: 0 });
  const [ethSpot, setEthSpot] = useState({ price: 0, chg: 0 });

  const [pendingApprovals, setPendingApprovals] = useState<Record<string, unknown>[]>([]);
  const [ipfsGateway, setIpfsGateway] = useState("https://ipfs.io/ipfs/");
  const [replicaLedgerSummary, setReplicaLedgerSummary] = useState<string | null>(null);
  const [expandedPayloadKey, setExpandedPayloadKey] = useState<string | null>(null);
  const [chainPayloadMode, setChainPayloadMode] = useState<"admin_plain" | "node_sealed" | "public_sealed" | "node_pending">(
    "public_sealed"
  );

  const refreshSession = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!token) return;
      try {
        const res = await axios.get(`${API}/api/blockchain/node/session`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.data?.status === "success" && res.data.data) {
          const d = res.data.data;
          const er = d.explorer_role === "admin" ? "admin" : "node";
          setExplorerRole(er);
          sessionStorage.setItem(EXPLORER_ROLE_KEY, er);
          setNodeSession({
            node_id: d.node_id,
            sync_enabled: !!d.sync_enabled,
            workflow_status: d.workflow_status || "",
            authorized_person_name: d.authorized_person_name || "",
          });
          if (!opts?.silent) toast.success("Node session refreshed.");
        }
      } catch {
        if (!opts?.silent) toast.error("Could not refresh session.");
      }
    },
    [API, token]
  );

  const fetchBlockchainConfig = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/api/blockchain/config`);
      const g = res.data?.data?.ipfs_gateway;
      if (typeof g === "string" && g.startsWith("http")) setIpfsGateway(g.endsWith("/") ? g : `${g}/`);
    } catch {
      /* keep default */
    }
  }, [API]);

  const fetchPublicChain = useCallback(
    async (bearerOverride?: string | null) => {
      const bearer = bearerOverride ?? token;
      const headers = bearer ? { Authorization: `Bearer ${bearer}` } : undefined;
      try {
        const [bRes, tRes] = await Promise.all([
          axios.get(`${API}/api/blockchain/explorer/blocks`, { params: { limit: 200 }, headers }),
          axios.get(`${API}/api/blockchain/explorer/transactions`, { params: { limit: 80 }, headers }),
        ]);
        const pm = (bRes.data?.payload_mode || tRes.data?.payload_mode || "public_sealed") as typeof chainPayloadMode;
        if (pm === "admin_plain" || pm === "node_sealed" || pm === "public_sealed" || pm === "node_pending") {
          setChainPayloadMode(pm);
        }
        if (bRes.data?.status === "success" && Array.isArray(bRes.data.data)) {
          setBlocks(bRes.data.data);
        }
        if (tRes.data?.status === "success" && Array.isArray(tRes.data.data)) {
          setChainTx(tRes.data.data);
        }
      } catch (err: unknown) {
        const code = axios.isAxiosError(err) ? err.response?.status : 0;
        const mode = axios.isAxiosError(err) ? err.response?.data?.payload_mode : undefined;
        if (mode === "node_pending") setChainPayloadMode("node_pending");
        if (code === 403) {
          setBlocks([]);
          setChainTx([]);
        } else {
          toast.error("Could not load ledger data from the server.");
        }
      } finally {
        setLoading(false);
      }
    },
    [API, token]
  );

  /** Restore session from token (page refresh). */
  useEffect(() => {
    const t = sessionStorage.getItem(TOKEN_KEY);
    if (!t) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`${API}/api/blockchain/node/session`, {
          headers: { Authorization: `Bearer ${t}` },
        });
        if (cancelled || res.data?.status !== "success" || !res.data.data) return;
        const d = res.data.data;
        const er = d.explorer_role === "admin" ? "admin" : "node";
        setToken(t);
        setExplorerRole(er);
        sessionStorage.setItem(EXPLORER_ROLE_KEY, er);
        setIsAuthenticated(true);
        setNodeSession({
          node_id: d.node_id,
          sync_enabled: !!d.sync_enabled,
          workflow_status: d.workflow_status || "",
          authorized_person_name: d.authorized_person_name || "",
        });
        setSyncMode(!!d.sync_enabled);
        setActiveView(er === "admin" ? "dashboard" : "node");
        setNodeSubView("menu");
        if (er === "admin") {
          await fetchBlockchainConfig();
          await fetchPublicChain(t);
        } else {
          if (d.sync_enabled) {
            setLoading(true);
            await fetchBlockchainConfig();
            await fetchPublicChain(t);
          } else {
            setLoading(false);
          }
        }
      } catch {
        sessionStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(EXPLORER_ROLE_KEY);
        setToken(null);
        setExplorerRole(null);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Intentionally run once on mount to restore session from sessionStorage token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [API]);

  useEffect(() => {
    if (!nodeSession?.sync_enabled) {
      setSyncProgress(0);
      setSyncMode(false);
      return;
    }
    setSyncMode(true);
    setSyncProgress(0);
    const durationMs = 2000;
    const start = Date.now();
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const elapsed = Date.now() - start;
      const pct = Math.min(100, Math.round((elapsed / durationMs) * 100));
      setSyncProgress(pct);
      if (pct < 100) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return () => {
      cancelled = true;
    };
  }, [nodeSession?.sync_enabled]);

  const fetchCrypto = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/api/blockchain/crypto/prices`);
      const d = res.data;
      const btc = d?.bitcoin?.usd ?? 0;
      const eth = d?.ethereum?.usd ?? 0;
      const btc24 = d?.bitcoin?.usd_24h_change ?? 0;
      const eth24 = d?.ethereum?.usd_24h_change ?? 0;
      setBtcSpot({ price: btc, chg: btc24 });
      setEthSpot({ price: eth, chg: eth24 });
      const now = Date.now();
      setBtcSeries((prev) => {
        const next = [...prev, { t: now, price: btc }];
        return next.slice(-40);
      });
      setEthSeries((prev) => {
        const next = [...prev, { t: now, price: eth }];
        return next.slice(-40);
      });
    } catch {
      toast.error("Live crypto feed unavailable.");
    }
  }, [API]);

  useEffect(() => {
    if (activeView !== "crypto") return;
    fetchCrypto();
    const iv = setInterval(fetchCrypto, 15000);
    return () => clearInterval(iv);
  }, [activeView, fetchCrypto]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await axios.post(`${API}/api/blockchain/node/login`, {
        email: loginCreds.email.trim(),
        password: loginCreds.password,
      });
      if (res.data?.status === "success" && res.data.data?.token) {
        const d = res.data.data;
        const er = d.explorer_role === "admin" ? "admin" : "node";
        sessionStorage.setItem(TOKEN_KEY, d.token);
        sessionStorage.setItem(EXPLORER_ROLE_KEY, er);
        setToken(d.token);
        setExplorerRole(er);
        setIsAuthenticated(true);
        setUserRole("node");
        setNodeSession({
          node_id: d.node_id,
          sync_enabled: !!d.sync_enabled,
          workflow_status: d.workflow_status || "",
          authorized_person_name: d.authorized_person_name || "",
        });
        setSyncMode(!!d.sync_enabled);
        toast.success(
          er === "admin"
            ? "Administrator session — full explorer access."
            : "Node session established. Use Request for Access and Track Status."
        );
        if (er === "admin") {
          setActiveView("dashboard");
          setNodeSubView("menu");
          setLoading(true);
          await fetchBlockchainConfig();
          await fetchPublicChain(d.token);
        } else {
          setActiveView("node");
          setNodeSubView("menu");
          if (d.sync_enabled) {
            setLoading(true);
            await fetchBlockchainConfig();
            await fetchPublicChain(d.token);
          } else {
            setLoading(false);
          }
        }
      }
    } catch {
      toast.error("Invalid credentials.");
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await axios.post(`${API}/api/blockchain/node/register`, {
        portal_access: registerForm.portal_access,
        authorized_person_name: registerForm.authorized_person_name.trim(),
        email: registerForm.email.trim(),
        mobile: registerForm.mobile.trim(),
        password: registerForm.password,
      });
      if (res.data?.status === "success" && res.data.data?.node_id) {
        setAssignedNodeId(res.data.data.node_id);
        toast.success(
          `Node registered. Node ID ${res.data.data.node_id}. You can sign in with your email and cryptographic key.`
        );
        setAuthView("login");
        setLoginCreds({ email: registerForm.email.trim(), password: "" });
      }
    } catch (err: unknown) {
      const msg = axios.isAxiosError(err) && err.response?.data?.message
        ? String(err.response.data.message)
        : "Registration failed.";
      toast.error(msg);
    }
  };

  const requestAccess = async () => {
    if (!token) return;
    try {
      const res = await axios.post(
        `${API}/api/blockchain/node/access-request`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.data?.status === "success" && res.data.data?.track_id) {
        const tid = res.data.data.track_id as string;
        setTrackIdInput(tid);
        toast.success(`Track ID ${tid} — submitted. Network admin can approve in Request Approval.`);
        setNodeSubView("track");
        const stRes = await axios.get(`${API}/api/blockchain/node/track/${encodeURIComponent(tid)}`);
        if (stRes.data?.status === "success") setTrackData(stRes.data.data);
        await refreshSession({ silent: true });
      }
    } catch {
      toast.error("Could not submit access request.");
    }
    if (explorerRole === "admin") await fetchPublicChain();
  };

  const loadPendingApprovals = async () => {
    if (!token) return;
    try {
      const res = await axios.post(
        `${API}/api/blockchain/admin/pending-requests`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.data?.status === "success" && Array.isArray(res.data.data)) {
        setPendingApprovals(res.data.data);
        toast.success("Pending queue refreshed.");
      }
    } catch {
      toast.error("Explorer admin session required to load the queue.");
    }
  };

  const approveTrack = async (tid: string) => {
    if (!token) return;
    try {
      const res = await axios.post(
        `${API}/api/blockchain/admin/approve-node`,
        { track_id: tid },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.data?.status === "success") {
        toast.success("Approved — replica sync enabled for this node.");
        loadPendingApprovals();
        fetchPublicChain();
      }
    } catch {
      toast.error("Approve failed.");
    }
  };

  const rejectTrack = async (tid: string) => {
    if (!token) return;
    try {
      const res = await axios.post(
        `${API}/api/blockchain/admin/reject-node`,
        { track_id: tid },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.data?.status === "success") {
        toast.success("Request rejected.");
        loadPendingApprovals();
        fetchPublicChain();
      }
    } catch {
      toast.error("Reject failed.");
    }
  };

  const loadTrack = async () => {
    if (!trackIdInput.trim()) {
      toast.error("Enter a Track ID.");
      return;
    }
    try {
      const stRes = await axios.get(
        `${API}/api/blockchain/node/track/${encodeURIComponent(trackIdInput.trim())}`
      );
      if (stRes.data?.status === "success") {
        const d = stRes.data.data;
        setTrackData(d);
        if (d?.approved && d?.sync_enabled) {
          await refreshSession({ silent: true });
          if (token) await fetchPublicChain(token);
        }
      } else toast.error("not found");
    } catch {
      toast.error("Track ID not found.");
    }
  };

  /** After admin approves, session may be stale until refreshed — poll track + session on this screen. */
  useEffect(() => {
    if (explorerRole !== "node" || nodeSubView !== "track" || !trackIdInput.trim()) return;
    const tid = trackIdInput.trim();
    const iv = setInterval(async () => {
      try {
        const stRes = await axios.get(`${API}/api/blockchain/node/track/${encodeURIComponent(tid)}`);
        if (stRes.data?.status !== "success") return;
        const d = stRes.data.data;
        setTrackData(d);
        if (d?.approved && d?.sync_enabled) {
          await refreshSession({ silent: true });
          if (token) await fetchPublicChain(token);
        }
      } catch {
        /* ignore */
      }
    }, 5000);
    return () => clearInterval(iv);
  }, [explorerRole, nodeSubView, trackIdInput, API, refreshSession, token, fetchPublicChain]);

  /** Confirms server-side replica flag can read the same chain tip (ledger is reachable). */
  useEffect(() => {
    if (!token || !nodeSession?.sync_enabled || explorerRole !== "node") {
      setReplicaLedgerSummary(null);
      return;
    }
    let cancel = false;
    (async () => {
      try {
        const res = await axios.get(`${API}/api/blockchain/node/replica-status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const d = res.data?.data;
        if (cancel || !d?.replica_active) return;
        const idx = d.chain_tip_index;
        const h = String(d.chain_tip_hash || "");
        if (idx != null && h) {
          setReplicaLedgerSummary(`Ledger tip: block #${idx} · ${h.slice(0, 18)}…`);
        } else {
          setReplicaLedgerSummary("Ledger replica active");
        }
      } catch {
        if (!cancel) setReplicaLedgerSummary(null);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [token, nodeSession?.sync_enabled, explorerRole, API]);

  const logout = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EXPLORER_ROLE_KEY);
    setToken(null);
    setExplorerRole(null);
    setIsAuthenticated(false);
    setUserRole("guest");
    setNodeSession(null);
    setAuthView("login");
    setActiveView("dashboard");
    setSyncMode(false);
    setSyncProgress(0);
    setReplicaLedgerSummary(null);
    setChainPayloadMode("public_sealed");
  };

  const isExplorerAdmin = explorerRole === "admin";
  const ledgerIsSealed = chainPayloadMode !== "admin_plain";

  useEffect(() => {
    if (activeView === "nodeLedger" && !nodeSession?.sync_enabled) {
      setActiveView("node");
    }
  }, [activeView, nodeSession?.sync_enabled]);

  useEffect(() => {
    if (activeView !== "nodeLedger" || !token) return;
    fetchPublicChain(token);
  }, [activeView, token, fetchPublicChain]);

  // -------------------------------------------------------------
  // LANDING — Node Authentication
  // -------------------------------------------------------------
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#050507] text-white flex flex-col font-sans selection:bg-cyan-500/30">
        <header className="p-6 border-b border-white/10 flex items-center justify-between bg-[#08080a] sticky top-0 z-50">
          <div className="flex items-center gap-4">
            <div className="h-10 w-10 bg-cyan-500 rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(6,182,212,0.4)]">
              <Shield className="text-black h-6 w-6" />
            </div>
            <h2 className="font-black text-xl italic tracking-tighter uppercase">
              Secure<span className="text-cyan-400">Ledger</span> Explorer
            </h2>
          </div>
          <BackButton to="/" />
        </header>

        <main className="flex-1 max-w-7xl mx-auto w-full p-8 grid grid-cols-1 lg:grid-cols-2 gap-16 items-center flex-grow flex items-center justify-center">
          <div className="space-y-8 animate-in fade-in slide-in-from-left-10 duration-700">
            <div className="inline-flex items-center gap-2 bg-cyan-500/10 text-cyan-400 px-4 py-2 rounded-full text-xs font-black uppercase tracking-widest border border-cyan-500/20">
              <Lock className="w-4 h-4" /> Permissioned Network
            </div>
            <h1 className="text-[20px] lg:text-[25px] font-black uppercase tracking-[0.1em] leading-tight">
              Immutable <span className="text-cyan-500">Truth</span> Architecture
            </h1>
            <p className="text-gray-400 text-lg leading-relaxed">
              SecureLandX Blockchain Explorer — private, permissioned ledger for land registry activity, node access,
              and SHA-256 sealed records.
            </p>
          </div>

          <div className="bg-[#08080a] border border-white/10 rounded-[32px] p-10 shadow-2xl relative overflow-hidden animate-in fade-in slide-in-from-right-10 duration-700">
            <div className="absolute top-0 right-0 p-8 opacity-5">
              <Shield className="w-48 h-48" />
            </div>

            {authView === "login" && (
              <div className="relative z-10">
                <h2 className="text-2xl font-black uppercase tracking-widest mb-6 border-b border-white/10 pb-4 text-cyan-400">
                  Node Authentication
                </h2>
                <div className="mb-6 rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-4 py-3 text-xs text-gray-300 leading-relaxed">
                  <span className="font-black uppercase tracking-widest text-cyan-400">Default demo login — </span>
                  Email <span className="font-mono text-white">admin@securelandx.local</span>
                  {" · "}
                  Password <span className="font-mono text-white">admin123</span>
                  <span className="block text-gray-500 mt-1.5">
                    This account is created automatically on the server. Change it in production (env{" "}
                    <span className="font-mono">SLX_EXPLORER_ADMIN_EMAIL</span>,{" "}
                    <span className="font-mono">SLX_EXPLORER_ADMIN_PASSWORD</span>).
                  </span>
                </div>
                <form onSubmit={handleLogin} className="space-y-6">
                  <div>
                    <label className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2 block">Email</label>
                    <Input
                      value={loginCreds.email}
                      onChange={(e) => setLoginCreds({ ...loginCreds, email: e.target.value })}
                      placeholder="admin@securelandx.local"
                      className="bg-white/5 border-white/10 h-14 rounded-xl focus:border-cyan-500 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2 block">
                      Cryptographic Key (password)
                    </label>
                    <Input
                      type="password"
                      value={loginCreds.password}
                      onChange={(e) => setLoginCreds({ ...loginCreds, password: e.target.value })}
                      placeholder="••••••••"
                      className="bg-white/5 border-white/10 h-14 rounded-xl focus:border-cyan-500 transition-colors"
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full h-14 bg-cyan-600 hover:bg-cyan-500 text-white font-black uppercase tracking-widest rounded-xl transition-all shadow-[0_0_20px_rgba(6,182,212,0.3)]"
                  >
                    Secure Login
                  </Button>
                  <div className="text-center pt-6 border-t border-white/10 mt-6">
                    <span className="text-xs text-gray-500 uppercase tracking-widest">Need Node Access? </span>
                    <button
                      type="button"
                      onClick={() => setAuthView("register")}
                      className="text-xs text-cyan-400 hover:text-cyan-300 font-bold uppercase tracking-widest ml-1 transition-colors"
                    >
                      Register Here
                    </button>
                  </div>
                </form>
              </div>
            )}

            {authView === "register" && (
              <div className="relative z-10">
                <h2 className="text-2xl font-black uppercase tracking-widest mb-6 border-b border-white/10 pb-4 text-amber-500">
                  Register New Node
                </h2>
                <form onSubmit={handleRegister} className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 block">
                        Assigned Node ID
                      </label>
                      <div className="bg-white/5 border border-white/10 h-12 rounded-xl flex items-center px-4 font-mono text-amber-500 text-sm">
                        {assignedNodeId || "— issued on submit —"}
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 block">
                        Portal Access
                      </label>
                      <select
                        required
                        value={registerForm.portal_access}
                        onChange={(e) =>
                          setRegisterForm({
                            ...registerForm,
                            portal_access: e.target.value as "User" | "Land Owner" | "Authority",
                          })
                        }
                        className="w-full bg-white/5 border border-white/10 h-12 rounded-xl focus:border-amber-500 transition-colors px-3 text-sm text-white appearance-none outline-none"
                      >
                        <option value="User" className="bg-black">
                          User
                        </option>
                        <option value="Land Owner" className="bg-black">
                          Land Owner
                        </option>
                        <option value="Authority" className="bg-black">
                          Authority
                        </option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 block">
                        Authorized Person Name
                      </label>
                      <Input
                        value={registerForm.authorized_person_name}
                        onChange={(e) =>
                          setRegisterForm({ ...registerForm, authorized_person_name: e.target.value })
                        }
                        placeholder="e.g. User 1 or full name"
                        className="bg-white/5 border-white/10 h-12 text-sm rounded-xl focus:border-amber-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 block">
                        Mobile Number
                      </label>
                      <Input
                        required
                        value={registerForm.mobile}
                        onChange={(e) => setRegisterForm({ ...registerForm, mobile: e.target.value })}
                        placeholder="+91..."
                        type="tel"
                        className="bg-white/5 border-white/10 h-12 text-sm rounded-xl focus:border-amber-500 transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 block">
                      Email Address
                    </label>
                    <Input
                      required
                      value={registerForm.email}
                      onChange={(e) => setRegisterForm({ ...registerForm, email: e.target.value })}
                      type="email"
                      className="bg-white/5 border-white/10 h-12 text-sm rounded-xl focus:border-amber-500 transition-colors"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 block">
                      Cryptographic Key
                    </label>
                    <Input
                      required
                      value={registerForm.password}
                      onChange={(e) => setRegisterForm({ ...registerForm, password: e.target.value })}
                      type="password"
                      className="bg-white/5 border-white/10 h-12 text-sm rounded-xl focus:border-amber-500 transition-colors"
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full h-14 mt-4 bg-amber-600 hover:bg-amber-500 text-white font-black uppercase tracking-widest rounded-xl transition-all shadow-[0_0_20px_rgba(245,158,11,0.3)]"
                  >
                    Submit Registration
                  </Button>

                  <div className="text-center pt-6 border-t border-white/10 mt-6">
                    <span className="text-xs text-gray-500 uppercase tracking-widest">Already authorized? </span>
                    <button
                      type="button"
                      onClick={() => setAuthView("login")}
                      className="text-xs text-amber-400 hover:text-amber-300 font-bold uppercase tracking-widest ml-1 transition-colors"
                    >
                      Login Here
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  const NavItem = ({
    icon: Icon,
    label,
    id,
  }: {
    icon: React.ElementType;
    label: string;
    id: typeof activeView;
  }) => (
    <button
      onClick={() => setActiveView(id)}
      className={`w-full flex items-center gap-4 px-6 py-4 transition-all duration-300 group ${
        activeView === id ? "bg-cyan-500/10 border-r-4 border-cyan-500 text-cyan-400" : "text-gray-500 hover:text-white hover:bg-white/5"
      }`}
    >
      <Icon className={`h-5 w-5 ${activeView === id ? "text-cyan-400" : "group-hover:text-white"}`} />
      <span className="font-bold text-sm uppercase tracking-widest">{label}</span>
    </button>
  );

  return (
    <div className="min-h-screen bg-[#050507] text-white flex font-sans selection:bg-cyan-500/30 overflow-hidden relative">
      {loading && isAuthenticated && (isExplorerAdmin || activeView === "nodeLedger") && (
        <div className="absolute inset-0 z-[100] bg-[#050507]/80 flex flex-col items-center justify-center">
          <Shield className="w-16 h-16 text-cyan-500 mx-auto animate-pulse" />
          <p className="text-xs text-gray-500 mt-4 font-mono">Loading ledger…</p>
        </div>
      )}

      <aside
        className={`fixed lg:relative z-50 h-screen bg-[#08080a] border-r border-white/5 transition-all duration-500 ${
          sidebarOpen ? "w-72" : "w-0 lg:w-20 overflow-hidden flex flex-col"
        }`}
      >
        <div className="p-8 mb-4 flex items-center gap-4">
          <div className="h-10 w-10 bg-cyan-500 rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(6,182,212,0.4)] min-w-[40px]">
            <Shield className="text-black h-6 w-6" />
          </div>
          {sidebarOpen && (
            <h2 className="font-black text-xl italic tracking-tighter uppercase whitespace-nowrap">
              Secure<span className="text-cyan-400">Net</span>
            </h2>
          )}
        </div>

        <nav className="space-y-1 flex-1">
          {isExplorerAdmin ? (
            <>
              <NavItem icon={LayoutDashboard} label="Overview" id="dashboard" />
              <NavItem icon={Layers} label="Block Explorer" id="blocks" />
              <NavItem icon={TrendingUp} label="Crypto Dashboard" id="crypto" />
              <NavItem icon={Gavel} label="Request Approval" id="approvals" />
              <NavItem icon={Eye} label="Central Ledger (read-only)" id="central" />
            </>
          ) : (
            <>
              <NavItem icon={Home} label="Node access" id="node" />
              {nodeSession?.sync_enabled && (
                <NavItem icon={Database} label="Sealed ledger" id="nodeLedger" />
              )}
            </>
          )}
        </nav>

        <div className="p-6">
          <button
            onClick={logout}
            className="w-full flex items-center gap-4 px-6 py-4 text-rose-500 hover:bg-rose-500/10 border border-rose-500/20 rounded-xl transition-all group"
          >
            <X className="w-5 h-5" />
            {sidebarOpen && <span className="font-bold text-xs uppercase tracking-widest whitespace-nowrap">Disconnect</span>}
          </button>
        </div>
      </aside>

      <main className="flex-1 h-screen overflow-y-auto custom-scrollbar relative bg-gradient-to-b from-[#08080a] to-[#050507]">
        <header className="sticky top-0 z-40 bg-[#050507]/80 backdrop-blur-xl border-b border-white/5 px-10 py-6 flex flex-col gap-4">
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-6 flex-1">
              <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-2 hover:bg-white/5 rounded-lg">
                <Menu className="h-6 w-6 text-gray-400" />
              </button>
              <div className="flex flex-wrap items-center gap-3 bg-white/5 px-4 py-2 rounded-lg border border-white/10">
                <Users className="w-4 h-4 text-cyan-500" />
                <span className="text-[10px] font-black tracking-widest uppercase">
                  {isExplorerAdmin ? "Network admin" : "Registered node"} ·{" "}
                  <span className="text-white bg-cyan-500/20 px-2 py-0.5 rounded font-mono">
                    {nodeSession?.node_id || "—"}
                  </span>
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="border-white/10" onClick={() => refreshSession()}>
                Refresh session
              </Button>
              {(isExplorerAdmin || (explorerRole === "node" && nodeSession?.sync_enabled)) && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/10"
                  onClick={() => fetchPublicChain(token ?? undefined)}
                >
                  Refresh chain
                </Button>
              )}
            </div>
          </div>
          {syncMode && explorerRole === "node" && (
            <div className="w-full flex flex-col md:flex-row md:items-center gap-3 bg-cyan-500/10 border border-cyan-500/30 rounded-xl px-4 py-3">
              <Radio className="w-5 h-5 text-cyan-400 shrink-0 animate-pulse" />
              <p className="text-xs text-gray-200 flex-1">
                <span className="font-black text-cyan-300 uppercase tracking-widest">Replica sync active — </span>
                Connected to the private permissioned network after explorer admin approval.
              </p>
              <div className="h-2 w-full md:w-48 bg-white/10 rounded-full overflow-hidden shrink-0">
                <div className="h-full bg-cyan-500 transition-[width] duration-150 ease-out" style={{ width: `${syncProgress}%` }} />
              </div>
              {replicaLedgerSummary && (
                <p className="text-[10px] text-gray-500 font-mono w-full md:text-right">{replicaLedgerSummary}</p>
              )}
            </div>
          )}
        </header>

        <div className="p-10 pb-32 max-w-7xl mx-auto">
          {explorerRole === "node" && (
            <div className="space-y-10 animate-in fade-in duration-500">
              {nodeSubView === "menu" && (
                <>
                  <h2 className="text-3xl font-black uppercase italic tracking-tighter">Node operations</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <button
                      onClick={() => setNodeSubView("request")}
                      className="bg-[#08080a] border border-cyan-500/30 rounded-[32px] p-10 text-left hover:border-cyan-500 transition-all group"
                    >
                      <UserPlus className="w-10 h-10 text-cyan-400 mb-4" />
                      <h3 className="text-xl font-black uppercase mb-2">Request for Access</h3>
                      <p className="text-gray-500 text-sm">
                        Submit a direct access request; network admin approves in Request Approval (User / Owner / Authority
                        portals register on their own sites — not here).
                      </p>
                      <ChevronRight className="mt-6 w-6 h-6 text-cyan-500 group-hover:translate-x-1 transition-transform" />
                    </button>
                    <button
                      onClick={() => setNodeSubView("track")}
                      className="bg-[#08080a] border border-amber-500/30 rounded-[32px] p-10 text-left hover:border-amber-500 transition-all group"
                    >
                      <Activity className="w-10 h-10 text-amber-400 mb-4" />
                      <h3 className="text-xl font-black uppercase mb-2">Track Status</h3>
                      <p className="text-gray-500 text-sm">Follow Submitted → Review → Approved Success using your Track ID.</p>
                      <ChevronRight className="mt-6 w-6 h-6 text-amber-500 group-hover:translate-x-1 transition-transform" />
                    </button>
                  </div>
                </>
              )}

              {nodeSubView === "request" && (
                <div className="max-w-xl bg-[#08080a] border border-white/10 rounded-[32px] p-10 space-y-6">
                  <Button variant="ghost" className="text-gray-400" onClick={() => setNodeSubView("menu")}>
                    ← Back
                  </Button>
                  <AlertCircle className="w-12 h-12 text-amber-500" />
                  <p className="text-gray-300 leading-relaxed">
                    Submit a request to join replica sync. You receive a Track ID; after network admin approval, sync turns on.
                  </p>
                  <Button onClick={requestAccess} className="w-full h-12 bg-cyan-600 hover:bg-cyan-500 font-black uppercase tracking-widest">
                    Request Access
                  </Button>
                </div>
              )}

              {nodeSubView === "track" && (
                <div className="max-w-2xl space-y-8">
                  <Button variant="ghost" className="text-gray-400" onClick={() => setNodeSubView("menu")}>
                    ← Back
                  </Button>
                  <div className="flex gap-4">
                    <Input
                      value={trackIdInput}
                      onChange={(e) => setTrackIdInput(e.target.value)}
                      placeholder="TRK-SLX-..."
                      className="bg-white/5 border-white/10 h-12 font-mono"
                    />
                    <Button onClick={loadTrack} className="h-12 px-8">
                      Check status
                    </Button>
                  </div>
                  {trackData && (
                    <div className="bg-[#08080a] border border-white/10 rounded-3xl p-8 space-y-6">
                      <div className="flex flex-wrap gap-4">
                        {trackData.steps?.map((s, i) => (
                          <div
                            key={i}
                            className={`flex-1 min-w-[120px] rounded-2xl border p-4 text-center ${
                              s.status === "complete"
                                ? s.variant === "rejected"
                                  ? "border-rose-500/40 bg-rose-500/10"
                                  : "border-emerald-500/40 bg-emerald-500/10"
                                : s.status === "current"
                                  ? "border-amber-500/50 bg-amber-500/10"
                                  : "border-white/10 bg-black/40 opacity-60"
                            }`}
                          >
                            <p className="text-[10px] font-black uppercase text-gray-500 mb-1">{s.label}</p>
                            <p className="text-xs font-bold">
                              {s.status === "complete" ? (
                                <CheckCircle2 className="w-5 h-5 mx-auto text-emerald-400" />
                              ) : s.status === "current" ? (
                                <Clock className="w-5 h-5 mx-auto text-amber-400" />
                              ) : (
                                "—"
                              )}
                            </p>
                          </div>
                        ))}
                      </div>
                      {trackData.rejected && (
                        <p className="text-rose-400 text-sm font-semibold">Process stopped — access rejected.</p>
                      )}
                      {trackData.approved && trackData.sync_enabled && (
                        <div className="space-y-1">
                          <p className="text-emerald-400 text-sm font-semibold flex items-center gap-2">
                            <Radio className="w-4 h-4" /> Replica sync enabled — connected to permissioned network.
                          </p>
                          {replicaLedgerSummary && (
                            <p className="text-[10px] text-gray-500 font-mono pl-6">{replicaLedgerSummary}</p>
                          )}
                          <p className="text-[10px] text-gray-600 pl-6">
                            Open <span className="text-cyan-400 font-semibold">Sealed ledger</span> in the sidebar for the same
                            on-chain feed as the admin — with sensitive values shown only as SHA-256 digests. Refresh session if
                            status just changed.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {isExplorerAdmin && activeView === "dashboard" && (
            <div className="animate-in fade-in duration-700 slide-in-from-bottom-5 space-y-10">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 mb-12">
                <div className="lg:col-span-2 bg-[#08080a] p-10 rounded-[40px] border border-white/5 relative overflow-hidden group/hero shadow-2xl">
                  <div className="absolute top-0 right-0 p-20 opacity-5 group-hover/hero:opacity-10 transition-opacity">
                    <Database className="h-64 w-64 text-cyan-500" />
                  </div>
                  <div className="flex items-center gap-6 mb-10 relative z-10">
                    <div className="h-20 w-20 rounded-[28px] bg-cyan-500 flex items-center justify-center shadow-[0_0_40px_rgba(6,182,212,0.3)]">
                      <Database className="h-10 w-10 text-black" />
                    </div>
                    <div>
                      <h2 className="text-4xl font-black tracking-tighter uppercase italic">
                        Ledger <span className="text-cyan-400 not-italic">Core</span>
                      </h2>
                      <p className="text-gray-500 font-mono text-xs uppercase tracking-[0.4em] mt-2">
                        SHA-256 sealed blocks — portal activity mirrored on-chain
                      </p>
                    </div>
                  </div>
                  <p className="text-gray-400 text-sm relative z-10 max-w-xl">
                    Blocks are created when portals register users, when ownership transfers complete, and when node access is
                    requested or decided. No third-party chain libraries — hashing is performed in-project with SHA-256.
                  </p>
                </div>
                <div className="bg-[#08080a] p-8 rounded-[32px] border border-white/5 flex flex-col justify-between">
                  <p className="text-[10px] text-gray-600 font-black uppercase mb-4">Session</p>
                  <p className="text-sm text-gray-400 mb-4">
                    Authorized person: <span className="text-white">{nodeSession?.authorized_person_name || "—"}</span>
                  </p>
                  <Button onClick={() => setActiveView("approvals")} className="w-full bg-cyan-600">
                    Open Request Approval
                  </Button>
                </div>
              </div>

              {blocks.length > 0 && (
                <div className="mb-10">
                  <h3 className="text-[10px] font-black uppercase tracking-[0.35em] text-gray-500 mb-4">Latest blocks</h3>
                  <div className="relative flex gap-2 overflow-x-auto pb-2 custom-scrollbar items-end pt-1">
                    <div className="pointer-events-none absolute top-[22px] left-4 right-4 h-px bg-gradient-to-r from-cyan-500/25 via-cyan-500/10 to-transparent hidden sm:block" aria-hidden />
                    {blocks.slice(0, 14).map((b, idx) => (
                      <button
                        key={b.hash}
                        type="button"
                        onClick={() => {
                          setSelectedBlock(b);
                          setActiveView("blocks");
                        }}
                        className="group relative flex flex-col items-center min-w-[68px] shrink-0 z-10 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/50 rounded-lg"
                      >
                        <div
                          className={`w-[52px] h-[52px] rounded-xl border-2 bg-gradient-to-b from-cyan-500/45 to-cyan-950/40 border-cyan-500/50 group-hover:border-cyan-400 group-hover:from-cyan-400/55 transition-all shadow-[0_0_18px_rgba(6,182,212,0.2)] ${idx === 0 ? "ring-2 ring-cyan-400/70" : ""}`}
                        />
                        <span className="text-[10px] font-mono text-gray-500 mt-2 group-hover:text-cyan-400">#{b.index}</span>
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-gray-600 mt-2">Newest on the left — click a block to open the full payload.</p>
                </div>
              )}

              <div>
                <h3 className="text-xl font-black uppercase italic tracking-tighter mb-2 flex items-center gap-3">
                  Recent on-chain activity
                </h3>
                {!ledgerIsSealed && (
                  <p className="text-[10px] text-emerald-400/85 font-semibold uppercase tracking-widest mb-4">
                    Network admin — exact plaintext payloads (approved nodes receive sealed digests only).
                  </p>
                )}
                <div className="rounded-3xl overflow-hidden border border-white/5 bg-[#08080a]">
                  <div className="p-6 space-y-5 max-h-[min(720px,70vh)] overflow-y-auto custom-scrollbar">
                    {chainTx.length === 0 ? (
                      <p className="text-gray-600 text-sm">No transactions yet — use the portals or node flows to create records.</p>
                    ) : (
                      chainTx.slice(0, 24).map((tx, i) => {
                        const rowKey = `dash-${tx.block_index}-${tx.created_at}-${i}`;
                        return (
                          <OnChainActivityCard
                            key={rowKey}
                            tx={tx}
                            expanded={expandedPayloadKey === rowKey}
                            onToggle={() => setExpandedPayloadKey((k) => (k === rowKey ? null : rowKey))}
                            sealedView={ledgerIsSealed}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {explorerRole === "node" && activeView === "nodeLedger" && nodeSession?.sync_enabled && (
            <div className="animate-in fade-in duration-700 slide-in-from-bottom-5 space-y-10 p-1">
              <div>
                <h2 className="text-3xl font-black uppercase italic tracking-tighter mb-2">Sealed ledger replica</h2>
                <p className="text-sm text-gray-500 max-w-3xl leading-relaxed mb-6">
                  Same chain as the admin portal, but sensitive fields are not exposed — values appear as{" "}
                  <span className="font-mono text-amber-400/90">sealed:&lt;SHA-256…&gt;</span> only. Structural fields (e.g.{" "}
                  <span className="font-mono text-gray-400">tx_type</span>, <span className="font-mono text-gray-400">portal</span>, block
                  height) stay visible for verification.
                </p>
              </div>
              {chainPayloadMode === "node_pending" && (
                <p className="text-rose-400 text-sm border border-rose-500/30 rounded-xl p-4">Replica not active — wait for admin approval.</p>
              )}
              {blocks.length > 0 && (
                <div className="mb-6">
                  <h3 className="text-[10px] font-black uppercase tracking-[0.35em] text-gray-500 mb-4">Latest blocks</h3>
                  <div className="relative flex gap-2 overflow-x-auto pb-2 custom-scrollbar items-end pt-1">
                    <div className="pointer-events-none absolute top-[22px] left-4 right-4 h-px bg-gradient-to-r from-cyan-500/25 via-cyan-500/10 to-transparent hidden sm:block" aria-hidden />
                    {blocks.slice(0, 14).map((b, idx) => (
                      <button
                        key={b.hash}
                        type="button"
                        onClick={() => setSelectedBlock(b)}
                        className="group relative flex flex-col items-center min-w-[68px] shrink-0 z-10 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/50 rounded-lg"
                      >
                        <div
                          className={`w-[52px] h-[52px] rounded-xl border-2 bg-gradient-to-b from-cyan-500/45 to-cyan-950/40 border-cyan-500/50 group-hover:border-cyan-400 transition-all shadow-[0_0_18px_rgba(6,182,212,0.2)] ${idx === 0 ? "ring-2 ring-cyan-400/70" : ""}`}
                        />
                        <span className="text-[10px] font-mono text-gray-500 mt-2 group-hover:text-cyan-400">#{b.index}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <h3 className="text-xl font-black uppercase italic tracking-tighter mb-4">On-chain activity (sealed)</h3>
                <div className="rounded-3xl overflow-hidden border border-white/5 bg-[#08080a]">
                  <div className="p-6 space-y-5 max-h-[min(720px,70vh)] overflow-y-auto custom-scrollbar">
                    {chainTx.length === 0 ? (
                      <p className="text-gray-600 text-sm">No transactions loaded — use Refresh chain.</p>
                    ) : (
                      chainTx.slice(0, 40).map((tx, i) => {
                        const rowKey = `node-${tx.block_index}-${tx.created_at}-${i}`;
                        return (
                          <OnChainActivityCard
                            key={rowKey}
                            tx={tx}
                            expanded={expandedPayloadKey === rowKey}
                            onToggle={() => setExpandedPayloadKey((k) => (k === rowKey ? null : rowKey))}
                            sealedView
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {isExplorerAdmin && activeView === "blocks" && (
            <div className="animate-in fade-in slide-in-from-right-10 duration-500">
              <div className="flex items-center justify-between mb-12">
                <div>
                  <h2 className="text-3xl font-black uppercase italic tracking-tighter flex items-center gap-4">
                    <Layers className="h-8 w-8 text-cyan-500" /> Block <span className="text-cyan-400">Explorer</span>
                  </h2>
                  <p className="text-gray-500 font-mono text-xs uppercase tracking-[0.3em] mt-2">
                    Read-only — records cannot be edited from this interface
                  </p>
                </div>
              </div>
              <div className="space-y-4">
                {blocks.map((block, i) => (
                  <div key={block.hash} className="relative">
                    {i !== blocks.length - 1 && (
                      <div className="absolute left-12 -bottom-4 w-1 h-12 bg-gradient-to-b from-cyan-500/50 to-cyan-500/10 z-0" />
                    )}
                    <div
                      onClick={() => setSelectedBlock(block)}
                      className="group bg-[#08080a] border border-white/10 p-6 rounded-[24px] hover:border-cyan-500/50 transition-all hover:bg-cyan-500/5 cursor-pointer flex gap-8 items-center relative z-10 shadow-lg"
                    >
                      <div className="h-16 w-16 rounded-2xl bg-black border border-cyan-500/30 flex items-center justify-center shrink-0">
                        <Box className="h-8 w-8 text-cyan-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-center mb-2 gap-4">
                          <h3 className="text-xl font-black">Block #{block.index}</h3>
                          <span className="text-xs font-mono text-gray-500 shrink-0">
                            {new Date(block.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[10px] font-mono text-gray-400">
                          <div className="min-w-0">
                            <span className="uppercase text-gray-600 block mb-1 font-bold">Block Hash (SHA-256)</span>
                            <span className="text-cyan-400 break-all">{block.hash}</span>
                          </div>
                          <div className="min-w-0">
                            <span className="uppercase text-gray-600 block mb-1 font-bold">Previous Hash</span>
                            <span className="break-all">{block.previous_hash}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isExplorerAdmin && activeView === "crypto" && (
            <div className="animate-in fade-in slide-in-from-right-10 duration-500">
              <h2 className="text-3xl font-black uppercase italic tracking-tighter flex items-center gap-4 mb-8">
                <TrendingUp className="h-8 w-8 text-cyan-500" /> Live <span className="text-cyan-400">Market Data</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
                <div className="bg-[#08080a] p-8 rounded-3xl border border-white/5 shadow-xl">
                  <div className="flex items-center justify-between mb-8">
                    <div>
                      <h3 className="text-2xl font-black text-amber-500">BTC / USD</h3>
                      <p className="text-[10px] font-black uppercase text-gray-500 tracking-widest">CoinGecko feed</p>
                    </div>
                    <div className="text-right">
                      <p className="text-3xl font-mono font-black text-white">
                        ${btcSpot.price ? btcSpot.price.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}
                      </p>
                      <p className={`text-xs font-bold flex items-center justify-end gap-1 ${btcSpot.chg >= 0 ? "text-green-500" : "text-rose-400"}`}>
                        {btcSpot.chg ? `${btcSpot.chg.toFixed(2)}% 24h` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={btcSeries}>
                        <defs>
                          <linearGradient id="colorBtc2" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <Area type="monotone" dataKey="price" stroke="#f59e0b" fillOpacity={1} fill="url(#colorBtc2)" strokeWidth={2} isAnimationActive={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="bg-[#08080a] p-8 rounded-3xl border border-white/5 shadow-xl">
                  <div className="flex items-center justify-between mb-8">
                    <div>
                      <h3 className="text-2xl font-black text-[#627eea]">ETH / USD</h3>
                      <p className="text-[10px] font-black uppercase text-gray-500 tracking-widest">CoinGecko feed</p>
                    </div>
                    <div className="text-right">
                      <p className="text-3xl font-mono font-black text-white">
                        ${ethSpot.price ? ethSpot.price.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}
                      </p>
                      <p className={`text-xs font-bold flex items-center justify-end gap-1 ${ethSpot.chg >= 0 ? "text-green-500" : "text-rose-400"}`}>
                        {ethSpot.chg ? `${ethSpot.chg.toFixed(2)}% 24h` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={ethSeries}>
                        <defs>
                          <linearGradient id="colorEth2" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#627eea" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#627eea" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <Area type="monotone" dataKey="price" stroke="#627eea" fillOpacity={1} fill="url(#colorEth2)" strokeWidth={2} isAnimationActive={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {isExplorerAdmin && activeView === "approvals" && (
            <div className="animate-in fade-in space-y-8">
              <h2 className="text-3xl font-black uppercase italic tracking-tighter flex items-center gap-4">
                <Gavel className="h-8 w-8 text-amber-500" /> Request <span className="text-cyan-400">Approval</span>
              </h2>
              <p className="text-gray-500 text-sm max-w-3xl leading-relaxed">
                Portal users (Land Owner, User, Authority) register through the existing web portals — not through this explorer.
                Nodes that request replica access appear here as a direct queue: use{" "}
                <span className="text-white font-semibold">Load pending requests</span>, then{" "}
                <span className="text-emerald-400 font-semibold">Approve</span> or <span className="text-rose-400 font-semibold">Reject</span>
                . Approving enables full replica sync for that node; registration payloads and document IPFS references are already sealed in the chain.
              </p>
              <Button onClick={loadPendingApprovals} className="bg-amber-600 hover:bg-amber-500">
                Load pending requests
              </Button>

              <div className="bg-[#08080a] border border-white/10 rounded-2xl p-6 max-w-3xl space-y-2">
                <p className="text-[10px] font-black uppercase text-gray-500 tracking-widest">View IPFS files (read-only)</p>
                <p className="text-sm text-gray-400">
                  Each anchored file has a <span className="text-cyan-400 font-mono">CID</span>. Open in a browser:{" "}
                  <span className="text-white font-mono break-all">{ipfsGateway}</span>
                  <span className="text-cyan-300 font-mono">&lt;CID&gt;</span>
                </p>
                <p className="text-xs text-gray-600">
                  Replace <span className="font-mono">&lt;CID&gt;</span> with the value from the block payload (e.g. VISIT_DOCS_SUBMITTED or document fields).
                  Production: pin the same CID on your IPFS / Pinata gateway so the URL resolves.
                </p>
              </div>

              <div className="space-y-4">
                {pendingApprovals.length === 0 ? (
                  <p className="text-gray-600 text-sm">No pending rows — load the queue or wait for a node access request.</p>
                ) : (
                  pendingApprovals.map((row) => (
                    <div
                      key={String(row.track_id)}
                      className="bg-[#08080a] border border-white/10 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div>
                        <p className="font-mono text-cyan-400 text-sm">{String(row.track_id)}</p>
                        <p className="text-white font-semibold mt-1">{String(row.authorized_person_name)}</p>
                        <p className="text-gray-500 text-xs mt-1">
                          {String(row.portal_access)} · {String(row.email)} · {String(row.mobile)}
                        </p>
                        <p className="text-[10px] text-gray-600 mt-2 uppercase">Status: {String(row.workflow_status)}</p>
                      </div>
                      <div className="flex gap-3 shrink-0">
                        <Button size="sm" className="bg-emerald-600" onClick={() => approveTrack(String(row.track_id))}>
                          Approve
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => rejectTrack(String(row.track_id))}>
                          Reject
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {isExplorerAdmin && activeView === "central" && (
            <div className="animate-in fade-in space-y-8">
              <h2 className="text-3xl font-black uppercase italic tracking-tighter flex items-center gap-4">
                <Eye className="h-8 w-8 text-cyan-500" /> Central <span className="text-cyan-400">Explorer</span>
              </h2>
              <p className="text-gray-500 text-sm border border-rose-500/20 bg-rose-500/5 rounded-xl p-4">
                Read-only view. Blockchain records are sealed with SHA-256; this interface cannot alter stored history. Portal
                registrations include an <span className="font-mono text-cyan-400">ipfs_anchor_cid</span> in the payload; open{" "}
                <span className="font-mono text-gray-300">{ipfsGateway}</span>
                <span className="font-mono text-cyan-400">&lt;CID&gt;</span> to inspect pinned content when available.
              </p>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                <div className="bg-[#08080a] border border-white/5 rounded-3xl p-6 max-h-[480px] overflow-y-auto custom-scrollbar">
                  <h3 className="text-lg font-black uppercase mb-4 text-cyan-400">All blocks</h3>
                  {blocks.map((b) => (
                    <pre
                      key={b.hash}
                      className="text-[10px] font-mono text-gray-400 border-b border-white/5 py-3 whitespace-pre-wrap break-all"
                    >
                      #{b.index} {b.hash}
                    </pre>
                  ))}
                </div>
                <div className="bg-[#08080a] border border-white/5 rounded-3xl p-6 max-h-[min(720px,75vh)] overflow-y-auto custom-scrollbar space-y-5">
                  <h3 className="text-lg font-black uppercase mb-2 text-amber-400 sticky top-0 bg-[#08080a] pb-2 z-10">
                    Transaction payloads
                  </h3>
                  {chainTx.map((tx, i) => {
                    const rowKey = `cen-${tx.block_index}-${tx.created_at}-${i}`;
                    return (
                      <OnChainActivityCard
                        key={rowKey}
                        tx={tx}
                        expanded={expandedPayloadKey === rowKey}
                        onToggle={() => setExpandedPayloadKey((k) => (k === rowKey ? null : rowKey))}
                        sealedView={ledgerIsSealed}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {selectedBlock && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6 lg:p-20 bg-[#050507]/90 backdrop-blur-md animate-in fade-in duration-300">
            <div className="w-full max-w-5xl h-[80vh] bg-[#08080a] border border-cyan-500/20 rounded-[40px] overflow-hidden flex flex-col shadow-[0_0_50px_rgba(6,182,212,0.1)]">
              <div className="p-8 border-b border-white/10 flex justify-between items-center bg-black/40">
                <div className="flex items-center gap-4">
                  <Box className="w-8 h-8 text-cyan-500" />
                  <div>
                    <h2 className="text-3xl font-black uppercase tracking-tighter">Block #{selectedBlock.index}</h2>
                    <p className="text-xs text-gray-500 font-mono italic">SHA-256 — read-only</p>
                  </div>
                </div>
                <button onClick={() => setSelectedBlock(null)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                  <X className="w-6 h-6 text-gray-400 hover:text-white" />
                </button>
              </div>
              <div className="flex-1 p-8 overflow-y-auto space-y-6 custom-scrollbar">
                {ledgerIsSealed && (
                  <div className="flex gap-3 items-start rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-sm text-amber-100/90">
                    <Lock className="w-5 h-5 shrink-0 text-amber-400 mt-0.5" />
                    <p>
                      Sealed view: sensitive JSON values appear as <span className="font-mono text-amber-300">sealed:…</span>{" "}
                      digests only. Sign in as network admin for exact plaintext.
                    </p>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-white/10 bg-black/40 p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Block height</p>
                    <p className="text-lg font-mono text-white">#{selectedBlock.index}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/40 p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Sealed at</p>
                    <p className="text-sm font-mono text-gray-300">{selectedBlock.timestamp}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/40 p-4 sm:col-span-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Block hash</p>
                    <p className="text-xs font-mono text-cyan-400 break-all">{selectedBlock.hash}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/40 p-4 sm:col-span-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Previous hash</p>
                    <p className="text-xs font-mono text-gray-400 break-all">{selectedBlock.previous_hash}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/40 p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">Nonce</p>
                    <p className="text-sm font-mono text-gray-300">{selectedBlock.nonce}</p>
                  </div>
                </div>
                {(() => {
                  const parsed = tryParseRecord(selectedBlock.data);
                  const rows = payloadDetailRows(parsed);
                  return rows.length > 0 ? (
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-3">Decoded payload</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 rounded-xl border border-white/10 bg-[#060608] p-4">
                        {rows.map((row) => (
                          <div key={row.label} className="flex flex-col sm:flex-row sm:gap-3 min-w-0">
                            <span className="text-[10px] uppercase tracking-wide text-gray-500 shrink-0 sm:w-36">{row.label}</span>
                            <span className="text-xs font-mono text-gray-200 break-all">{row.value}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null;
                })()}
              </div>
            </div>
          </div>
        )}
      </main>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: rgba(0, 0, 0, 0.2); }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(6, 182, 212, 0.2); border-radius: 20px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(6, 182, 212, 0.4); }
      `}</style>
    </div>
  );
}
