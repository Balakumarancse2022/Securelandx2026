import { useState, useEffect } from "react";
import {
  Users,
  Map,
  Link2,
  Shield,
} from "lucide-react";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { authorityNavItems } from "./authorityNav";

const API = getApiBase();

const AuthorityLogs = () => {
  const [blockchainLogs, setBlockchainLogs] = useState([]);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationResult, setVerificationResult] = useState<{ valid: boolean, message: string } | null>(null);

  const fetchLogs = async () => {
    try {
      const res = await axios.get(`${API}/blockchain/ledger`);
      if (res.data.status === "success") {
        setBlockchainLogs(res.data.data);
      }
    } catch (err) {
      console.error("Failed to fetch logs", err);
    }
  };

  useEffect(() => {
    fetchLogs();
    const interval = setInterval(fetchLogs, 5000);
    return () => clearInterval(interval);
  }, []);

  const handleVerify = async () => {
    setIsVerifying(true);
    try {
      const res = await axios.get(`${API}/blockchain/verify`);
      setVerificationResult({ valid: res.data.valid, message: res.data.message });
    } catch (err) {
       setVerificationResult({ valid: false, message: "Server connection failed" });
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <DashboardLayout
      title="Blockchain Transaction Ledger"
      subtitle="Real-time Cryptographic Proof of Land Records"
      navItems={authorityNavItems}
      role="authority"
    >
      <div className="flex items-center justify-between mb-6">
        <BackButton to="/authority/dashboard" />
        <button 
          onClick={handleVerify}
          disabled={isVerifying}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all ${
            verificationResult?.valid 
            ? "bg-green-500/20 text-green-400 border border-green-500/50" 
            : "bg-primary/20 text-primary border border-primary/50"
          } hover:scale-105 active:scale-95 disabled:opacity-50`}
        >
          {isVerifying ? (
            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current" />
          ) : (
            <Shield className="w-4 h-4" />
          )}
          {verificationResult ? verificationResult.message : "Verify Chain Integrity"}
        </button>
      </div>

      {/* Terminal-style Log Viewer */}
      <div className="glass-card overflow-hidden">
        <div className="bg-[#0d1117] p-4 border-b border-[#30363d] flex justify-between items-center">
          <div className="flex items-center gap-2">
            <div className="h-3 w-3 rounded-full bg-[#ff5f56]" />
            <div className="h-3 w-3 rounded-full bg-[#ffbd2e]" />
            <div className="h-3 w-3 rounded-full bg-[#27c93f]" />
            <span className="ml-4 text-xs text-muted-foreground font-mono">
              blockchain-ledger.securelandx.gov
            </span>
          </div>
          <div className="text-[10px] text-muted-foreground font-mono bg-white/5 px-2 py-0.5 rounded border border-white/10 uppercase tracking-widest">
            Nodes: Online
          </div>
        </div>
        
        <div className="bg-[#0d1117] p-6 max-h-[600px] overflow-auto custom-scrollbar">
          {blockchainLogs.length === 0 ? (
            <div className="flex justify-center items-center h-32 text-gray-500 font-mono italic">
              [SYSTEM] Initializing node connection... No blocks found.
            </div>
          ) : (
            <div className="space-y-6 font-mono text-sm">
              {blockchainLogs.map((log: any) => (
                <div key={log.hash} className="border-l-2 border-[#30363d] pl-6 relative transition-all hover:border-primary/50 group">
                  <div className="absolute -left-[9px] top-0 w-4 h-4 rounded-full bg-[#0d1117] border-2 border-[#30363d] group-hover:border-primary group-hover:scale-110 transition-all" />
                  
                  <div className="flex items-center gap-2 text-muted-foreground mb-3 text-xs">
                    <span className="bg-primary/10 text-primary px-2 py-0.5 rounded border border-primary/20">BLOCK #{log.index}</span>
                    <span className="text-gray-500">[{log.timestamp}]</span>
                    {log.index === 0 && <span className="bg-yellow-500/10 text-yellow-500 px-2 py-0.5 rounded border border-yellow-500/20 text-[10px]">GENESIS</span>}
                  </div>

                  <div className="bg-[#161b22] p-4 rounded-xl border border-[#30363d] space-y-3 group-hover:border-white/10 transition-all">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-[10px] text-muted-foreground uppercase mb-1">Transaction Data</p>
                        <div className="text-foreground text-xs bg-black/30 p-2 rounded border border-white/5 break-all">
                          {typeof log.data === 'string' ? log.data : JSON.stringify(log.data, null, 2)}
                        </div>
                      </div>
                      <div className="space-y-3">
                         <div>
                            <p className="text-[10px] text-muted-foreground uppercase mb-1">Current Hash</p>
                            <p className="text-[11px] text-primary/80 break-all font-bold tracking-tighter">{log.hash}</p>
                         </div>
                         <div>
                            <p className="text-[10px] text-muted-foreground uppercase mb-1">Previous Hash</p>
                            <p className="text-[11px] text-gray-400 break-all tracking-tighter">{log.previous_hash}</p>
                         </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#161b22] p-4 border-t border-[#30363d]">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono">
            <span className="flex items-center gap-2">BLOCKS PROCESSED: <strong className="text-foreground">{blockchainLogs.length}</strong></span>
            <span className="hidden md:block">NETWORK: SECURELANDX HYBRID MAINNET</span>
            <span className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${isVerifying ? 'bg-yellow-500 animate-spin' : 'bg-green-500'} animate-pulse`}></div> 
              LEDGER SYNC: 100%
            </span>
          </div>
        </div>
      </div>

      {/* Concept Explanation Card */}
      <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-card p-4 border-blue-500/20">
          <div className="h-10 w-10 rounded-lg bg-blue-500/10 flex items-center justify-center mb-3">
            <Link2 className="w-5 h-5 text-blue-400" />
          </div>
          <h4 className="font-semibold text-sm mb-1 text-foreground">Hash Chain Linking</h4>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Each block contains the hash of the <strong>Previous Block</strong>. This forms an immutable chain where changing one block breaks all subsequent links.
          </p>
        </div>
        <div className="glass-card p-4 border-purple-500/20">
          <div className="h-10 w-10 rounded-lg bg-purple-500/10 flex items-center justify-center mb-3">
             <Shield className="w-5 h-5 text-purple-400" />
          </div>
          <h4 className="font-semibold text-sm mb-1 text-foreground">SHA-256 Security</h4>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Transaction data is hashed using <strong>SHA-256</strong>. Even a single bit change in record completely alters the resulting hexadecimal hash string.
          </p>
        </div>
        <div className="glass-card p-4 border-emerald-500/20">
          <div className="h-10 w-10 rounded-lg bg-emerald-500/10 flex items-center justify-center mb-3">
             <FileText className="w-5 h-5 text-emerald-400" />
          </div>
          <h4 className="font-semibold text-sm mb-1 text-foreground">Hybrid Storage</h4>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
             Large records stay in <strong>Central Storage</strong>, while their <strong>Proofs (Hashes)</strong> and critical states are stored on the Ledger.
          </p>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AuthorityLogs;
