/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional: MetaMask address to highlight match/mismatch on Advance Payment (dev / your machine only). */
  readonly VITE_EXPECT_WALLET_ADDRESS?: string;
  /** Optional: override Flask API base. In dev, omit to use Vite `/api` proxy to port 5000. */
  readonly VITE_API_URL?: string;
}
