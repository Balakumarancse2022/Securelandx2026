import { useState, useEffect, useMemo } from "react";
import { useSearchParams, Link, useLocation } from "react-router-dom";
import { Wallet, ExternalLink, FlaskConical, Download, Banknote } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import axios from "axios";
import {
  getEthereum,
  hasMetaMask,
  connectWallet,
  getAccounts,
  getChainId,
  ensureSepolia,
  sendSepoliaMarkerTx,
  waitForTransactionReceipt,
  refreshSepoliaNetworkInWallet,
  shortAddr,
  SEPOLIA_CHAIN_ID_HEX,
  SEPOLIA_CHAIN_DECIMAL,
} from "@/lib/sepoliaWallet";
import { getExpectedWalletFromEnv, walletsMatch } from "@/lib/expectedWallet";
import { getApiBase } from "@/lib/apiBase";
import { downloadAdvanceReceiptTxt, downloadTotalReceiptTxt, parseAdvanceReceiptJson } from "@/lib/advanceReceipt";
import { userNavItems } from "./userNav";

function isLikelyRpcError(e: unknown): boolean {
  const msg = String((e as { message?: string })?.message || (e as { data?: { message?: string } })?.data?.message || e || "").toLowerCase();
  return (
    msg.includes("rpc") ||
    msg.includes("endpoint") ||
    msg.includes("unavailable") ||
    msg.includes("network") ||
    msg.includes("-32603")
  );
}

const navItems = userNavItems;

/** Sepolia testnet metadata (explorer URLs, chain id display). */
export const SEPOLIA_NETWORK = {
  name: "Ethereum Sepolia",
  chainId: 11155111,
  symbol: "ETH",
  explorerTx: (txHash: string) => `https://sepolia.etherscan.io/tx/${txHash}`,
};

/** Placeholder hash when no wallet is used — not broadcast on-chain (Etherscan will not find it). */
function generatePlaceholderTxHash(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
    }
  } catch {
    /* fallback below */
  }
  const pad = (n: string) => n.slice(0, 64).padEnd(64, "0");
  return `0x${pad(`${Date.now().toString(16)}${Math.random().toString(16).replace("0.", "")}`)}`;
}

export default function UserAdvancePayment() {
  const location = useLocation();
  /** Separate page: same wallet + same MetaMask flow; only total-pay UI (no advance mixed in). */
  const isTotalPage = location.pathname === "/user/total-payment";
  const [searchParams] = useSearchParams();
  const highlightReq = (searchParams.get("req") || "").trim();
  const highlightTotal = searchParams.get("total") === "1" || isTotalPage;
  const buyerName = localStorage.getItem("userName") || "Buyer";
  const API = getApiBase();

  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [quickAmount, setQuickAmount] = useState("0.01");
  const [quickBusy, setQuickBusy] = useState(false);
  const [pickReqId, setPickReqId] = useState("");
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [chainIdHex, setChainIdHex] = useState<string | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);
  const [lastTxInfo, setLastTxInfo] = useState<{ hash: string; network: string; explorerUrl: string } | null>(null);

  const refreshWallet = async () => {
    const eth = getEthereum();
    if (!eth) {
      setWalletAddress(null);
      setChainIdHex(null);
      return;
    }
    try {
      const [accounts, chain] = await Promise.all([getAccounts(eth), getChainId(eth)]);
      setWalletAddress(accounts[0] || null);
      setChainIdHex(chain);
    } catch {
      setWalletAddress(null);
      setChainIdHex(null);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await axios.post(`${API}/buyer/my-requests`, {
        buyerName,
        buyerEmail: localStorage.getItem("userEmail") || "",
      });
      if (res.data.status === "success") {
        setRequests(res.data.data || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [buyerName]);

  useEffect(() => {
    refreshWallet();
    const eth = getEthereum();
    if (!eth?.on) return;
    const onAccounts = () => {
      void refreshWallet();
    };
    const onChain = () => {
      void refreshWallet();
    };
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      try {
        eth.removeListener("accountsChanged", onAccounts);
        eth.removeListener("chainChanged", onChain);
      } catch {
        /* ignore */
      }
    };
  }, []);

  /** Pay when owner requested amount (Requested) or Pending but amount already set (document-verified + amount). */
  const pendingPay = useMemo(
    () =>
      requests.filter((r) => {
        const amt = String(r.advance_amount_requested || "").trim();
        if (r.status === "Advance Payment Requested") return true;
        if (r.status === "Advance Payment Pending" && amt) return true;
        return false;
      }),
    [requests]
  );
  const paidAwaitOwner = useMemo(
    () => requests.filter((r) => r.status === "Advance Payment Paid"),
    [requests]
  );
  const pendingTotalPay = useMemo(
    () =>
      requests.filter((r) => {
        const amt = String(r.total_amount_requested || "").trim();
        return r.status === "Total Payment Requested" && Boolean(amt);
      }),
    [requests]
  );
  const paidTotalAwaitOwner = useMemo(
    () => requests.filter((r) => r.status === "Total Payment Paid"),
    [requests]
  );
  /** Pending with no advance amount yet — owner must request (dev: optional Quick setup). */
  const waitingOwnerAdvance = useMemo(
    () =>
      requests.filter(
        (r) => r.status === "Advance Payment Pending" && !String(r.advance_amount_requested || "").trim()
      ),
    [requests]
  );

  useEffect(() => {
    if (!waitingOwnerAdvance.length) {
      setPickReqId("");
      return;
    }
    setPickReqId((prev) => {
      if (prev && waitingOwnerAdvance.some((r) => String(r.req_id) === prev)) return prev;
      const hl = highlightReq
        ? waitingOwnerAdvance.find(
            (r) => String(r.req_id).trim().toUpperCase() === highlightReq.toUpperCase()
          )
        : null;
      return String((hl || waitingOwnerAdvance[0]).req_id);
    });
  }, [waitingOwnerAdvance, highlightReq]);

  const handlePrepareAdvanceThenPay = async (thenPay: boolean) => {
    if (!import.meta.env.DEV) return;
    const req = waitingOwnerAdvance.find((r) => String(r.req_id) === pickReqId) || waitingOwnerAdvance[0];
    if (!req?.req_id) {
      alert("No request in \"Advance Payment Pending\". Finish document approval in the workflow first.");
      return;
    }
    const rid = String(req.req_id).trim();
    const amt = quickAmount.trim() || "0.01";
    setQuickBusy(true);
    try {
      const ready = await axios.post(`${API}/buyer/prepare-advance`, {
        req_id: rid,
        buyerName,
        amount: amt,
      });
      if (ready.data.status !== "success") {
        alert(ready.data.message || "Could not prepare advance.");
        return;
      }
      if (thenPay) {
        const txHash = generatePlaceholderTxHash();
        const pay = await axios.post(`${API}/buyer/pay-advance`, {
          req_id: rid,
          amount: amt,
          tx_hash: txHash,
          actor: buyerName,
        });
        if (pay.data.status === "success") {
          const m =
            typeof pay.data.message === "string" && pay.data.message.trim()
              ? pay.data.message.trim()
              : "Payment recorded.";
          alert(`${m}\n\nRecorded reference (not on-chain):\n${txHash}`);
        } else {
          alert(pay.data.message || "Pay step failed.");
        }
      } else {
        alert(ready.data.message || "Amount set. Use Pay below.");
      }
      await load();
    } catch (e: any) {
      alert(e?.response?.data?.message || e?.message || "Could not prepare advance.");
    } finally {
      setQuickBusy(false);
    }
  };

  const handleRecordWithoutWallet = async (req: any) => {
    const amount = String(req.advance_amount_requested || "").trim();
    if (!amount) {
      alert(
        import.meta.env.DEV
          ? 'Advance amount is not set. Use "Quick setup" above if status is Advance Payment Pending, or ask the owner to request an advance.'
          : "Advance amount is not set. Ask the land owner to request an advance (after authority verifies your documents)."
      );
      return;
    }
    const rid = String(req.req_id || "").trim();
    if (!rid) {
      alert("Invalid request id. Refresh the page.");
      return;
    }
    setPayingId(rid);
    try {
      const txHash = generatePlaceholderTxHash();
      const res = await axios.post(
        `${API}/buyer/pay-advance`,
        {
          req_id: rid,
          amount,
          tx_hash: txHash,
          actor: buyerName,
        },
        { headers: { "Content-Type": "application/json" } }
      );
      if (res.data.status === "success") {
        const m =
          typeof res.data.message === "string" && res.data.message.trim()
            ? res.data.message.trim()
            : "Payment recorded.";
        alert(`${m}\n\nRecorded reference (not on-chain):\n${txHash}`);
        await load();
      } else {
        alert(res.data.message || "Payment failed.");
      }
    } catch (e: any) {
      const msg = e?.response?.data?.message;
      const net = e?.code === "ECONNREFUSED" || e?.message?.includes("Network Error");
      alert(
        typeof msg === "string" && msg
          ? msg
          : net
            ? "Cannot reach the API. Start the backend (Flask on port 5000) and try again."
            : e?.message || "Could not record payment."
      );
    } finally {
      setPayingId(null);
    }
  };

  const handleConnectMetaMask = async () => {
    const eth = getEthereum();
    if (!eth) {
      alert("No wallet found. Install MetaMask (or another EIP-1193 wallet) and refresh.");
      return;
    }
    setWalletBusy(true);
    try {
      await connectWallet(eth);
      await refreshWallet();
    } catch (e: any) {
      alert(e?.message || "Could not connect wallet.");
    } finally {
      setWalletBusy(false);
    }
  };

  const handleSwitchSepolia = async () => {
    const eth = getEthereum();
    if (!eth) return;
    setWalletBusy(true);
    try {
      await ensureSepolia(eth);
      await refreshWallet();
    } catch (e: any) {
      if (isLikelyRpcError(e)) {
        try {
          await refreshSepoliaNetworkInWallet(eth);
          await ensureSepolia(eth);
          await refreshWallet();
          return;
        } catch {
          /* fall through */
        }
      }
      alert(
        e?.message ||
          "Could not switch to Sepolia. In MetaMask: Settings → Networks → Sepolia → set RPC to https://ethereum-sepolia-rpc.publicnode.com"
      );
    } finally {
      setWalletBusy(false);
    }
  };

  /** Real Sepolia tx hash from MetaMask, then record same advance amount in SecureLandX. */
  const handleWalletPay = async (req: any) => {
    const amount = String(req.advance_amount_requested || "").trim();
    if (!amount) {
      alert("Advance amount is not set yet.");
      return;
    }
    const eth = getEthereum();
    if (!eth) {
      alert("Connect MetaMask first.");
      return;
    }
    const rid = String(req.req_id || "").trim();
    setPayingId(rid);
    setWalletBusy(true);
    try {
      let from = walletAddress;
      if (!from) {
        from = await connectWallet(eth);
        setWalletAddress(from);
      }
      await ensureSepolia(eth);
      await refreshWallet();
      const expected = getExpectedWalletFromEnv();
      if (import.meta.env.DEV && expected && !walletsMatch(from, expected)) {
        const ok = window.confirm(
          `MetaMask account does not match VITE_EXPECT_WALLET_ADDRESS.\n\nContinue anyway?`
        );
        if (!ok) return;
      }
      let txHash: string;
      try {
        txHash = await sendSepoliaMarkerTx(eth, from);
      } catch (sendErr: unknown) {
        if (isLikelyRpcError(sendErr)) {
          const retry = window.confirm(
            "MetaMask could not reach Sepolia (bad RPC URL stored in the wallet).\n\n" +
              "OK = remove Sepolia from MetaMask and add it again with a working RPC (you may see extra prompts).\n" +
              "Then we retry the payment.\n\n" +
              "Cancel = stop — use the purple “Copy RPC” box on the page and paste into MetaMask manually."
          );
          if (retry) {
            await refreshSepoliaNetworkInWallet(eth);
            await ensureSepolia(eth);
            txHash = await sendSepoliaMarkerTx(eth, from);
          } else {
            throw sendErr;
          }
        } else {
          throw sendErr;
        }
      }
      const actor = `${buyerName} (${from})`;
      const res = await axios.post(`${API}/buyer/pay-advance`, {
        req_id: rid,
        amount,
        tx_hash: txHash,
        actor,
      });
      if (res.data.status !== "success") {
        alert(res.data.message || "Server could not record payment.");
        return;
      }
      const explorerUrl = SEPOLIA_NETWORK.explorerTx(txHash);
      setLastTxInfo({
        hash: txHash,
        network: `Ethereum Sepolia (chain ${SEPOLIA_CHAIN_DECIMAL})`,
        explorerUrl,
      });
      await load();
      const serverMsg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : "Payment recorded.";
      alert(
        `${serverMsg}\n\n` +
          `Etherscan (may show pending until confirmed): ${explorerUrl}\n` +
          `Amount recorded: ${amount}.`
      );
      void (async () => {
        const receipt = await waitForTransactionReceipt(eth, txHash, { timeoutMs: 240_000, pollMs: 2500 });
        if (receipt.failed) {
          alert(
            "On-chain transaction may have reverted (check Etherscan). Your payment was already saved in SecureLandX with this hash — contact the owner if something looks wrong."
          );
        }
      })();
    } catch (e: any) {
      const msg = e?.message || e?.reason || String(e);
      alert(
        isLikelyRpcError(e)
          ? `${msg}\n\nIf this persists: MetaMask → Settings → Networks → Sepolia → RPC URL → https://ethereum-sepolia-rpc.publicnode.com`
          : msg || "Wallet transaction failed or was rejected."
      );
    } finally {
      setPayingId(null);
      setWalletBusy(false);
    }
  };

  const handleRecordWithoutWalletTotal = async (req: any) => {
    const amount = String(req.total_amount_requested || "").trim();
    if (!amount) {
      alert("Total amount is not set. Wait for the authority to lock the registration date, or ask the owner.");
      return;
    }
    const rid = String(req.req_id || "").trim();
    if (!rid) {
      alert("Invalid request id.");
      return;
    }
    setPayingId(rid);
    try {
      const txHash = generatePlaceholderTxHash();
      const res = await axios.post(`${API}/buyer/pay-total`, {
        req_id: rid,
        amount,
        tx_hash: txHash,
        actor: buyerName,
      });
      if (res.data.status === "success") {
        alert(`${res.data.message}\n\nRecorded reference:\n${txHash}`);
        await load();
      } else {
        alert(res.data.message || "Payment failed.");
      }
    } catch (e: any) {
      alert(e?.response?.data?.message || e?.message || "Could not record total payment.");
    } finally {
      setPayingId(null);
    }
  };

  const handleWalletPayTotal = async (req: any) => {
    const amount = String(req.total_amount_requested || "").trim();
    if (!amount) {
      alert("Total amount is not set.");
      return;
    }
    const eth = getEthereum();
    if (!eth) {
      alert("Connect MetaMask first.");
      return;
    }
    const rid = String(req.req_id || "").trim();
    setPayingId(rid);
    setWalletBusy(true);
    try {
      let from = walletAddress;
      if (!from) {
        from = await connectWallet(eth);
        setWalletAddress(from);
      }
      await ensureSepolia(eth);
      await refreshWallet();
      let txHash: string;
      try {
        txHash = await sendSepoliaMarkerTx(eth, from);
      } catch (sendErr: unknown) {
        if (isLikelyRpcError(sendErr)) {
          const retry = window.confirm("Sepolia RPC issue. Retry after refreshing network?");
          if (retry) {
            await refreshSepoliaNetworkInWallet(eth);
            await ensureSepolia(eth);
            txHash = await sendSepoliaMarkerTx(eth, from);
          } else {
            throw sendErr;
          }
        } else {
          throw sendErr;
        }
      }
      const actor = `${buyerName} (${from})`;
      const res = await axios.post(`${API}/buyer/pay-total`, {
        req_id: rid,
        amount,
        tx_hash: txHash,
        actor,
      });
      if (res.data.status !== "success") {
        alert(res.data.message || "Server could not record total payment.");
        return;
      }
      setLastTxInfo({
        hash: txHash,
        network: `Ethereum Sepolia (chain ${SEPOLIA_CHAIN_DECIMAL})`,
        explorerUrl: SEPOLIA_NETWORK.explorerTx(txHash),
      });
      await load();
      alert(`Total payment recorded. Owner confirms on Sell Requests — then authority completes registration.\n\nAmount: ${amount}`);
    } catch (e: any) {
      alert(e?.message || "Wallet transaction failed.");
    } finally {
      setPayingId(null);
      setWalletBusy(false);
    }
  };

  const onSepolia = chainIdHex?.toLowerCase() === SEPOLIA_CHAIN_ID_HEX;

  const expectedAddr = getExpectedWalletFromEnv();
  const walletOkForDev = !expectedAddr || (walletAddress ? walletsMatch(walletAddress, expectedAddr) : false);

  return (
    <DashboardLayout
      title={isTotalPage ? "Total payment — registration balance (Sepolia)" : "Advance payment (Sepolia testnet)"}
      subtitle={
        isTotalPage
          ? "Registration balance — same MetaMask / “record without wallet” steps as advance."
          : "Advance — MetaMask on Sepolia or record without wallet. Switch to total payment below when due."
      }
      navItems={navItems}
      role="user"
    >
      <BackButton to="/user/dashboard" />

      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm border-b border-gray-800 pb-4">
        <span className="text-gray-500">Payments</span>
        <Link
          to="/user/advance-payment"
          className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
            !isTotalPage ? "bg-violet-600 text-white" : "text-gray-400 hover:text-white hover:bg-gray-800"
          }`}
        >
          Advance
        </Link>
        <Link
          to="/user/total-payment"
          className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
            isTotalPage ? "bg-teal-600 text-white" : "text-gray-400 hover:text-white hover:bg-gray-800"
          }`}
        >
          Total (registration)
        </Link>
      </div>

      {expectedAddr && (
        <div
          className={`mb-4 rounded-lg border px-4 py-3 text-sm ${
            !walletAddress
              ? "border-amber-500/40 bg-amber-950/30 text-amber-100"
              : walletOkForDev
                ? "border-green-500/40 bg-green-950/25 text-green-100"
                : "border-red-500/40 bg-red-950/30 text-red-100"
          }`}
        >
          <p className="font-medium">Test wallet (from VITE_EXPECT_WALLET_ADDRESS)</p>
          <p className="font-mono text-xs mt-1 break-all opacity-90">{expectedAddr}</p>
          {!walletAddress ? (
            <p className="text-xs mt-2">Connect MetaMask — we’ll check it matches this address.</p>
          ) : walletOkForDev ? (
            <p className="text-xs mt-2">Connected account matches. You can use Pay with MetaMask.</p>
          ) : (
            <p className="text-xs mt-2">
              Connected account does not match. In MetaMask switch to the account above, then Reconnect.
            </p>
          )}
        </div>
      )}

      <div className="glass-card p-5 mb-6 border border-violet-500/25 bg-violet-950/20 space-y-4">
        <div className="flex items-start gap-3">
          <FlaskConical className="w-6 h-6 text-violet-400 shrink-0 mt-0.5" />
          <div className="space-y-2 text-sm text-gray-300 flex-1">
            <p className="font-semibold text-white">Network you are paying on</p>
            <p>
              <strong className="text-violet-300">{SEPOLIA_NETWORK.name}</strong> · Chain ID{" "}
              <span className="font-mono text-primary">{SEPOLIA_NETWORK.chainId}</span> ({SEPOLIA_CHAIN_ID_HEX}) · Asset:{" "}
              {SEPOLIA_NETWORK.symbol}
            </p>
            <p className="text-xs text-gray-500">
              Access is through your browser wallet (MetaMask). The app reads your <strong>selected account</strong> and{" "}
              <strong>chain</strong> automatically when you connect. You must be on <strong>Sepolia</strong> to use “Pay with
              MetaMask”. After a successful tx, open the Etherscan link to see the transaction on that network.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-violet-500/20">
          {!hasMetaMask() ? (
            <p className="text-xs text-amber-200/90">No EIP-1193 wallet detected. Install MetaMask for a real Sepolia on-chain transaction, or use “Record without wallet” below.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-gray-400">Wallet:</span>
                {walletAddress ? (
                  <code className="text-green-400 font-mono text-xs bg-black/30 px-2 py-1 rounded">{shortAddr(walletAddress)}</code>
                ) : (
                  <span className="text-gray-500">Not connected</span>
                )}
                <span className="text-gray-500">|</span>
                <span className="text-gray-400">Chain:</span>
                {chainIdHex ? (
                  <span className={onSepolia ? "text-green-400 font-mono text-xs" : "text-amber-400 font-mono text-xs"}>
                    {onSepolia ? `Sepolia ✓` : `${chainIdHex} (switch required)`}
                  </span>
                ) : (
                  <span className="text-gray-500">—</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" disabled={walletBusy} onClick={handleConnectMetaMask}>
                  {walletAddress ? "Reconnect / refresh" : "Connect MetaMask"}
                </Button>
                {walletAddress && !onSepolia && (
                  <Button type="button" size="sm" className="bg-amber-600 hover:bg-amber-700" disabled={walletBusy} onClick={handleSwitchSepolia}>
                    Switch to Sepolia
                  </Button>
                )}
              </div>
            </>
          )}
        </div>

        {lastTxInfo && (
          <div className="rounded-lg border border-green-500/40 bg-green-950/30 p-3 text-sm">
            <p className="font-medium text-green-200 mb-1">Last transaction (where to view it)</p>
            <p className="text-xs text-gray-400 mb-2">{lastTxInfo.network}</p>
            <a
              href={lastTxInfo.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="text-violet-300 hover:underline break-all inline-flex items-center gap-1"
            >
              {lastTxInfo.explorerUrl} <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
        </div>
      ) : (
        <>
          {!isTotalPage && (
          <div className="glass-card p-5 mb-6 border border-amber-500/20">
            <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
              <Wallet className="w-5 h-5 text-amber-400" />
              Pay advance (waiting for you)
            </h2>
            <p className="text-xs text-gray-400 mb-3">
              After you pay and the owner confirms advance, open{" "}
              <Link to="/user/lands" className="text-amber-300 hover:underline">
                Live lands
              </Link>{" "}
              for split / new patta details on this listing when they appear.
            </p>
            {import.meta.env.DEV && waitingOwnerAdvance.length > 0 && (
              <div className="mb-6 p-4 rounded-xl border border-cyan-500/35 bg-cyan-950/25 space-y-3">
                <p className="text-sm font-semibold text-cyan-200">Quick setup (dev only — owner should request amount in production)</p>
                <p className="text-xs text-gray-400">
                  Local testing: set an advance amount when the owner has not. In production, wait for the owner after authority verifies documents.
                </p>
                <div className="grid sm:grid-cols-2 gap-3 items-end">
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-400">Request</Label>
                    <select
                      value={pickReqId}
                      onChange={(e) => setPickReqId(e.target.value)}
                      className="w-full bg-gray-800 border border-gray-600 rounded-md px-3 py-2 text-sm text-white"
                    >
                      {waitingOwnerAdvance.map((r) => (
                        <option key={r.req_id} value={r.req_id}>
                          {r.req_id} · {r.land_id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-400">Advance amount ({SEPOLIA_NETWORK.symbol})</Label>
                    <Input
                      value={quickAmount}
                      onChange={(e) => setQuickAmount(e.target.value)}
                      className="bg-gray-800 border-gray-600"
                      placeholder="0.01"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="border-cyan-500/50 text-cyan-200"
                    disabled={quickBusy}
                    onClick={() => handlePrepareAdvanceThenPay(false)}
                  >
                    {quickBusy ? "…" : "Set amount only"}
                  </Button>
                  <Button
                    type="button"
                    className="bg-cyan-600 hover:bg-cyan-700"
                    disabled={quickBusy}
                    onClick={() => handlePrepareAdvanceThenPay(true)}
                  >
                    {quickBusy ? "Working…" : "Set amount + record payment"}
                  </Button>
                </div>
              </div>
            )}

            {pendingPay.length === 0 && waitingOwnerAdvance.length === 0 ? (
              <p className="text-sm text-gray-500">
                No requests ready to pay. After authority verifies documents, open <strong className="text-gray-300">Status Tracking</strong> and{" "}
                <strong className="text-gray-300">approve</strong> the transfer — the advance amount is set from the listing (split patta). Status becomes{" "}
                <strong className="text-gray-300">Advance Payment Requested</strong> and you can pay here.
                {import.meta.env.DEV && (
                  <> Quick setup (below) only applies to legacy &quot;Advance Payment Pending&quot; rows.</>
                )}
              </p>
            ) : pendingPay.length === 0 ? (
              <p className="text-sm text-gray-500">
                {import.meta.env.DEV
                  ? "Use Quick setup for legacy rows stuck in Advance Payment Pending without an amount, or complete buyer confirmation on Status Tracking first."
                  : "If status is Buyer Review Pending, confirm on Status Tracking first. Otherwise wait until advance is requested — then Pay buttons appear here."}
              </p>
            ) : (
              <ul className="space-y-4">
                {pendingPay.map((req) => (
                  <li
                    key={req.req_id}
                    className={`rounded-xl border p-4 ${
                      highlightReq && req.req_id === highlightReq ? "border-primary bg-primary/5" : "border-gray-700 bg-gray-900/50"
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                      <div>
                        <p className="font-mono text-primary font-bold">{req.req_id}</p>
                        <p className="text-xs text-gray-500 mt-1">
                          Track: <span className="text-green-400 font-mono">{req.track_id || "—"}</span> · Land: {req.land_id}
                        </p>
                        <p className="text-sm text-gray-300 mt-2">
                          Advance due: <strong className="text-amber-300">{req.advance_amount_requested || "—"}</strong>
                          {String(req.advance_requested_by || "").includes("System") ? (
                            <span className="text-gray-500"> (from listing / split patta)</span>
                          ) : (
                            <span className="text-gray-500"> (as requested by owner)</span>
                          )}
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2 shrink-0 w-full sm:w-auto">
                        <Button
                          className="bg-emerald-600 hover:bg-emerald-700"
                          disabled={payingId === req.req_id || !hasMetaMask()}
                          onClick={() => handleWalletPay(req)}
                        >
                          {payingId === req.req_id && walletBusy ? "Confirm in wallet…" : "Pay with MetaMask (Sepolia)"}
                        </Button>
                        <Button
                          className="bg-violet-600 hover:bg-violet-700"
                          disabled={payingId === req.req_id}
                          variant="secondary"
                          onClick={() => handleRecordWithoutWallet(req)}
                        >
                          {payingId === req.req_id && !walletBusy ? "Recording…" : "Record without wallet"}
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {requests.length > 0 && (
              <div className="mt-4 text-xs border-t border-gray-800 pt-3">
                <p className="font-medium text-gray-400 mb-2">Your buy requests (current status)</p>
                <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                  {requests.map((r) => (
                    <li key={r.req_id} className="flex justify-between gap-2 text-gray-500">
                      <span className="font-mono text-gray-400 shrink-0">{r.req_id}</span>
                      <span className="text-right text-[11px] leading-tight text-gray-500">{r.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          )}

          {isTotalPage && (
          <div className="glass-card p-5 mb-6 border border-teal-500/25">
            <h2 className="text-lg font-semibold text-white mb-2 flex items-center gap-2">
              <Banknote className="w-5 h-5 text-teal-400" />
              Pay total — registration balance
            </h2>
            <p className="text-xs text-gray-500 mb-4">
              After the <strong className="text-gray-400">authority locks your registration date</strong>, pay the remaining balance here (same as advance:
              MetaMask or record without wallet). Amount is usually <strong className="text-gray-400">listing price minus advance</strong>.
            </p>
            {pendingTotalPay.length === 0 ? (
              <p className="text-sm text-gray-500">No requests in “Total Payment Requested” status.</p>
            ) : (
              <ul className="space-y-4">
                {pendingTotalPay.map((req) => (
                  <li
                    key={`tot-${req.req_id}`}
                    className={`rounded-xl border p-4 ${
                      highlightReq && req.req_id === highlightReq && (highlightTotal || isTotalPage)
                        ? "border-teal-400 bg-teal-950/40"
                        : "border-gray-700 bg-gray-900/50"
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                      <div>
                        <p className="font-mono text-teal-300 font-bold">{req.req_id}</p>
                        <p className="text-xs text-gray-500 mt-1">
                          Track: <span className="text-green-400 font-mono">{req.track_id || "—"}</span> · Land: {req.land_id}
                        </p>
                        <p className="text-sm text-gray-300 mt-2">
                          Total due: <strong className="text-amber-300">{req.total_amount_requested || "—"}</strong>
                          <span className="text-gray-500"> (registration date locked)</span>
                        </p>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2 shrink-0 w-full sm:w-auto">
                        <Button
                          className="bg-teal-600 hover:bg-teal-700"
                          disabled={payingId === req.req_id || !hasMetaMask()}
                          onClick={() => handleWalletPayTotal(req)}
                        >
                          {payingId === req.req_id && walletBusy ? "Confirm in wallet…" : "Pay total (MetaMask)"}
                        </Button>
                        <Button
                          className="bg-slate-600 hover:bg-slate-700"
                          disabled={payingId === req.req_id}
                          variant="secondary"
                          onClick={() => handleRecordWithoutWalletTotal(req)}
                        >
                          {payingId === req.req_id && !walletBusy ? "Recording…" : "Record total without wallet"}
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          )}

          <div className="glass-card p-5 mb-6 border border-blue-500/20">
            <h2 className="text-lg font-semibold text-white mb-2">Payment sent — owner confirmation</h2>
            {!isTotalPage && paidAwaitOwner.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing in “Advance Payment Paid” status.</p>
            ) : null}
            {!isTotalPage && paidAwaitOwner.length > 0 ? (
              <ul className="space-y-3 text-sm">
                {paidAwaitOwner.map((req) => (
                  <li key={req.req_id} className="flex flex-col gap-2 border border-gray-800 rounded-lg p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-gray-200">{req.req_id}</span>
                      <span className="text-gray-400 text-xs">
                        Tx: {req.advance_tx_hash ? `${String(req.advance_tx_hash).slice(0, 14)}…` : "—"}
                      </span>
                    </div>
                    {(() => {
                      const o = parseAdvanceReceiptJson(req.advance_receipt_json);
                      if (!o) {
                        return (
                          <div className="flex flex-wrap gap-2">
                            <Link
                              to={`/user/tracking?track=${encodeURIComponent(req.track_id || req.req_id)}`}
                              className="text-primary text-xs hover:underline"
                            >
                              Track status
                            </Link>
                          </div>
                        );
                      }
                      return (
                        <div className="text-[11px] text-gray-400 space-y-2">
                          <p>
                            Receipt <span className="font-mono text-emerald-300">{req.advance_receipt_id}</span> · Amount{" "}
                            <span className="font-mono text-amber-200">{o.amount}</span>
                            {o.paid_at ? <> · {o.paid_at}</> : null}
                          </p>
                          {o.explorer_tx_url ? (
                            <a href={o.explorer_tx_url} target="_blank" rel="noreferrer" className="text-violet-300 hover:underline block truncate">
                              Etherscan
                            </a>
                          ) : null}
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px] border-emerald-500/35 text-emerald-200"
                              onClick={() =>
                                downloadAdvanceReceiptTxt(
                                  String(req.advance_receipt_id || req.req_id),
                                  String(req.req_id),
                                  String(req.advance_receipt_id || ""),
                                  o,
                                )
                              }
                            >
                              <Download className="w-3 h-3 mr-1" />
                              Download receipt
                            </Button>
                            <Link
                              to={`/user/tracking?track=${encodeURIComponent(req.track_id || req.req_id)}`}
                              className="text-primary text-xs hover:underline inline-flex items-center"
                            >
                              Track status
                            </Link>
                          </div>
                        </div>
                      );
                    })()}
                  </li>
                ))}
              </ul>
            ) : null}
            {isTotalPage && paidTotalAwaitOwner.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing in “Total Payment Paid” (awaiting owner) yet.</p>
            ) : null}
            {paidTotalAwaitOwner.length > 0 ? (
              <div className={!isTotalPage ? "mt-6 pt-4 border-t border-gray-800" : ""}>
                <h3 className="text-sm font-semibold text-teal-200 mb-2">Total paid — owner must confirm</h3>
                <ul className="space-y-3 text-sm">
                  {paidTotalAwaitOwner.map((req) => (
                    <li key={`tot-paid-${req.req_id}`} className="flex flex-col gap-2 border border-teal-900/40 rounded-lg p-3">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-mono text-gray-200">{req.req_id}</span>
                        <span className="text-gray-400 text-xs">
                          Tx: {req.total_tx_hash ? `${String(req.total_tx_hash).slice(0, 14)}…` : "—"}
                        </span>
                      </div>
                      {(() => {
                        const o = parseAdvanceReceiptJson(req.total_receipt_json);
                        if (!o) {
                          return (
                            <Link
                              to={`/user/tracking?track=${encodeURIComponent(req.track_id || req.req_id)}`}
                              className="text-primary text-xs hover:underline"
                            >
                              Track status
                            </Link>
                          );
                        }
                        return (
                          <div className="text-[11px] text-gray-400 space-y-2">
                            <p>
                              Receipt <span className="font-mono text-teal-300">{req.total_receipt_id}</span> ·{" "}
                              <span className="font-mono text-amber-200">{o.amount}</span>
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px] border-teal-500/35 text-teal-200"
                                onClick={() =>
                                  downloadTotalReceiptTxt(
                                    String(req.total_receipt_id || req.req_id),
                                    String(req.req_id),
                                    String(req.total_receipt_id || ""),
                                    o,
                                  )
                                }
                              >
                                <Download className="w-3 h-3 mr-1" />
                                Download total receipt
                              </Button>
                              <Link
                                to={`/user/tracking?track=${encodeURIComponent(req.track_id || req.req_id)}`}
                                className="text-primary text-xs hover:underline inline-flex items-center"
                              >
                                Track status
                              </Link>
                            </div>
                          </div>
                        );
                      })()}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="glass-card p-5 border border-gray-800">
            <h2 className="text-lg font-semibold text-white mb-3">Recorded transaction references</h2>
            <p className="text-xs text-gray-500 mb-3">
              MetaMask payments produce a real Sepolia hash — Etherscan will show it. “Record without wallet” only stores a reference in this app (not on-chain — explorer may show “not found”).
            </p>
            <ul className="space-y-2 max-h-64 overflow-y-auto">
              {requests
                .filter((r) => r.advance_tx_hash)
                .map((req) => (
                  <li key={`${req.req_id}-adv`} className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs border-b border-gray-800/80 pb-2">
                    <span className="font-mono text-gray-300">
                      {req.req_id} <span className="text-gray-500">(advance)</span>
                    </span>
                    <a
                      href={SEPOLIA_NETWORK.explorerTx(req.advance_tx_hash)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-violet-400 hover:underline flex items-center gap-1 font-mono break-all"
                    >
                      {req.advance_tx_hash} <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </li>
                ))}
              {requests
                .filter((r) => r.total_tx_hash)
                .map((req) => (
                  <li key={`${req.req_id}-tot`} className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs border-b border-gray-800/80 pb-2">
                    <span className="font-mono text-gray-300">
                      {req.req_id} <span className="text-gray-500">(total)</span>
                    </span>
                    <a
                      href={SEPOLIA_NETWORK.explorerTx(req.total_tx_hash)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-400 hover:underline flex items-center gap-1 font-mono break-all"
                    >
                      {req.total_tx_hash} <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </li>
                ))}
              {requests.every((r) => !r.advance_tx_hash && !r.total_tx_hash) && (
                <li className="text-gray-500 text-sm">No recorded transactions yet.</li>
              )}
            </ul>
          </div>
        </>
      )}
    </DashboardLayout>
  );
}
