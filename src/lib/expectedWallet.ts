/** Normalize 0x address for comparison (lowercase). */
export function normalizeWalletAddress(a: string | null | undefined): string {
  const s = String(a || "").trim();
  if (!s.startsWith("0x") || s.length < 42) return "";
  return s.toLowerCase();
}

export function getExpectedWalletFromEnv(): string {
  return normalizeWalletAddress(import.meta.env.VITE_EXPECT_WALLET_ADDRESS);
}

export function walletsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeWalletAddress(a);
  const nb = normalizeWalletAddress(b);
  if (!na || !nb) return false;
  return na === nb;
}
