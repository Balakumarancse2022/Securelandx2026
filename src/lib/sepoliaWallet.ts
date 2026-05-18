/** MetaMask / EIP-1193 helpers for Ethereum Sepolia testnet. */

export const SEPOLIA_CHAIN_ID_HEX = "0xaa36a7"; // 11155111
export const SEPOLIA_CHAIN_DECIMAL = 11155111;

/** Multiple endpoints for receipt polling & add-chain fallbacks. */
export const SEPOLIA_RPC_URLS = [
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://rpc.sepolia.org",
  "https://sepolia.drpc.org",
];

/** Use this in MetaMask → Networks → Sepolia → RPC URL if the wallet keeps a dead endpoint. */
export const PRIMARY_SEPOLIA_RPC = SEPOLIA_RPC_URLS[0];

const ADD_SEPOLIA_PARAMS = {
  chainId: SEPOLIA_CHAIN_ID_HEX,
  chainName: "Sepolia",
  nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: [...SEPOLIA_RPC_URLS],
  blockExplorerUrls: ["https://sepolia.etherscan.io"],
};

export function getEthereum(): any | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as any).ethereum;
}

export function hasMetaMask(): boolean {
  return Boolean(getEthereum()?.isMetaMask) || Boolean(getEthereum()?.request);
}

export async function getChainId(ethereum: any): Promise<string> {
  const id = await ethereum.request({ method: "eth_chainId" });
  return String(id).toLowerCase();
}

export async function getAccounts(ethereum: any): Promise<string[]> {
  const acc = await ethereum.request({ method: "eth_accounts" });
  return Array.isArray(acc) ? acc : [];
}

/** Prompt user to pick account; returns first selected address. */
export async function connectWallet(ethereum: any): Promise<string> {
  const accounts = await ethereum.request({ method: "eth_requestAccounts" });
  if (!accounts?.[0]) throw new Error("No account returned from wallet.");
  return accounts[0] as string;
}

export async function ensureSepolia(ethereum: any): Promise<void> {
  const chain = await getChainId(ethereum);
  if (chain === SEPOLIA_CHAIN_ID_HEX) return;

  try {
    await ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: SEPOLIA_CHAIN_ID_HEX }],
    });
  } catch (e: any) {
    if (e?.code === 4902 || e?.code === -32603) {
      await ethereum.request({
        method: "wallet_addEthereumChain",
        params: [ADD_SEPOLIA_PARAMS],
      });
      return;
    }
    throw e;
  }
}

/**
 * Minimal on-chain tx on Sepolia (1 wei to self) so Etherscan shows a real hash.
 * No fixed `gas` field — MetaMask supplies EIP-1559 fees (avoids failed submits on Sepolia).
 */
export async function sendSepoliaMarkerTx(ethereum: any, from: string): Promise<string> {
  const txHash = await ethereum.request({
    method: "eth_sendTransaction",
    params: [
      {
        from,
        to: from,
        value: "0x1",
      },
    ],
  });
  return String(txHash);
}

/** Read receipt via public HTTPS JSON-RPC (CORS-friendly) — avoids MetaMask’s broken RPC during polling. */
async function getTransactionReceiptHttp(txHash: string): Promise<any | null> {
  const body = {
    jsonrpc: "2.0" as const,
    id: 1,
    method: "eth_getTransactionReceipt",
    params: [txHash],
  };
  for (const url of SEPOLIA_RPC_URLS) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await r.json()) as { result?: any; error?: { message?: string } };
      if (j.result) return j.result;
    } catch {
      /* try next RPC */
    }
  }
  return null;
}

/** Wait for mining; does not throw on timeout — backend can still record the broadcast hash. */
export async function waitForTransactionReceipt(
  ethereum: any,
  txHash: string,
  options?: { timeoutMs?: number; pollMs?: number }
): Promise<{ confirmed: boolean; failed?: boolean }> {
  const timeoutMs = options?.timeoutMs ?? 180_000;
  const pollMs = options?.pollMs ?? 2_000;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    let receipt: any = null;
    try {
      receipt = await getTransactionReceiptHttp(txHash);
    } catch {
      receipt = null;
    }
    if (!receipt && ethereum?.request) {
      try {
        receipt = await ethereum.request({
          method: "eth_getTransactionReceipt",
          params: [txHash],
        });
      } catch {
        /* MetaMask RPC may error — retry after delay */
      }
    }
    if (receipt) {
      const st = receipt.status;
      if (st === "0x0" || st === 0) {
        return { confirmed: false, failed: true };
      }
      return { confirmed: true };
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return { confirmed: false };
}

/**
 * Fix dead Sepolia RPC in MetaMask: remove chain (if supported), re-add with publicnode first, then switch.
 * `wallet_addEthereumChain` alone often does NOT replace an existing bad RPC URL.
 */
export async function refreshSepoliaNetworkInWallet(ethereum: any): Promise<void> {
  try {
    await ethereum.request({
      method: "wallet_removeEthereumChain",
      params: [{ chainId: SEPOLIA_CHAIN_ID_HEX }],
    });
  } catch {
    /* not supported or not added — continue */
  }
  await ethereum.request({
    method: "wallet_addEthereumChain",
    params: [ADD_SEPOLIA_PARAMS],
  });
  await ethereum.request({
    method: "wallet_switchEthereumChain",
    params: [{ chainId: SEPOLIA_CHAIN_ID_HEX }],
  });
}

export function shortAddr(a: string): string {
  if (!a || a.length < 12) return a || "";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}
