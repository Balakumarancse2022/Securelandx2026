import { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { Blocks, ExternalLink, Database } from "lucide-react";
import axios from "axios";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { getApiBase } from "@/lib/apiBase";
import { authorityNavItems } from "./authorityNav";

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

const AuthorityBlockchain = () => {
  const API = useMemo(() => getApiBase(), []);
  const [blocks, setBlocks] = useState<BlockRow[]>([]);
  const [txs, setTxs] = useState<ChainTx[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const [b, t] = await Promise.all([
          axios.get(`${API}/api/blockchain/explorer/blocks`, { params: { limit: 80 } }),
          axios.get(`${API}/api/blockchain/explorer/transactions`, { params: { limit: 50 } }),
        ]);
        if (b.data?.status === "success" && Array.isArray(b.data.data)) setBlocks(b.data.data);
        if (t.data?.status === "success" && Array.isArray(t.data.data)) setTxs(t.data.data);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [API]);

  return (
    <DashboardLayout title="Blockchain management" navItems={authorityNavItems} role="authority">
      <div className="glass-card p-5 md:p-6 mb-6 border border-primary/15 bg-gradient-to-r from-primary/5 to-transparent">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl md:text-2xl font-semibold text-white tracking-tight flex items-center gap-2">
              <Blocks className="w-6 h-6 text-primary" />
              Permissioned ledger
            </h1>
            <p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">
              Blocks are sealed with SHA-256. Recent entries include portal registrations and ownership transfers from live
              workflows. Approve node access from the full explorer or below-linked tools.
            </p>
          </div>
          <Link
            to="/blockchain/explorer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity"
          >
            Open Blockchain Explorer <ExternalLink className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground text-sm">Loading chain data…</p>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="rounded-xl border border-border bg-card/40 p-4 md:p-6">
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Database className="w-5 h-5 text-cyan-400" />
              Blocks
            </h2>
            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
              {blocks.length === 0 ? (
                <p className="text-sm text-muted-foreground">No blocks yet.</p>
              ) : (
                blocks.map((b) => (
                  <div
                    key={b.hash}
                    className="rounded-lg border border-border/60 bg-background/30 p-4 text-sm space-y-2"
                  >
                    <div className="flex justify-between gap-2 text-white font-mono text-xs">
                      <span>#{b.index}</span>
                      <span className="text-muted-foreground">{new Date(b.timestamp).toLocaleString()}</span>
                    </div>
                    <p className="text-[10px] text-cyan-400/90 break-all font-mono">{b.hash}</p>
                    <p className="text-[10px] text-muted-foreground break-all line-clamp-3">{b.data}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card/40 p-4 md:p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Recent transactions</h2>
            <p className="text-xs text-muted-foreground mb-4">
              Pulled from the same chain used by the main site — buyer, owner, and authority registrations, transfers, and node
              access events appear here as they are sealed.
            </p>
            <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
              {txs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No transactions yet.</p>
              ) : (
                txs.map((tx) => (
                  <div key={`${tx.block_index}-${tx.created_at}-${tx.summary}`} className="border-b border-border/50 pb-4 last:border-0">
                    <div className="flex justify-between gap-2 items-start">
                      <span className="text-xs font-bold text-primary uppercase tracking-wide">{tx.tx_type}</span>
                      <span className="text-[10px] text-muted-foreground font-mono shrink-0">{tx.created_at}</span>
                    </div>
                    <p className="text-base text-white font-medium mt-2 leading-snug">{tx.summary}</p>
                    <p className="text-xs text-muted-foreground font-mono mt-2 break-all line-clamp-4">{tx.payload_json}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};

export default AuthorityBlockchain;
