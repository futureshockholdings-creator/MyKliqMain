import type { QueryClient } from "@tanstack/react-query";

export const WALLET_URL = "/api/kliq-koins/wallet";

/** Successful actions that can award or spend Koins, not background reads. */
export function changesWallet(method: string, url: string): boolean {
  if (method.toUpperCase() !== "POST") return false;
  const path = new URL(url, "https://cache.invalid").pathname;
  return [
    /^\/api\/(?:mobile\/)?posts$/,
    /^\/api\/(?:mobile\/)?posts\/[^/]+\/(?:like|comments)$/,
    /^\/api\/(?:mobile\/)?comments\/[^/]+\/reply$/,
    /^\/api\/(?:events|actions|meetups)$/,
    /^\/api\/mobile\/(?:calendar\/events|actions|sports\/follow)$/,
    /^\/api\/sports\/preferences$/,
    /^\/api\/social\/bluesky\/connect$/,
    /^\/api\/kliq-koins\/(?:login|restore-streak|purchase-border)$/,
  ].some(pattern => pattern.test(path));
}

export async function refreshWalletData(client: QueryClient): Promise<void> {
  // Ignore a pre-reward response, including the wallet's first loading read.
  await client.cancelQueries({ queryKey: [WALLET_URL], exact: true }, { revert: false });
  // Visible wallets refresh now; inactive wallets refresh on their next mount.
  await client.invalidateQueries({ queryKey: [WALLET_URL], exact: true, refetchType: "active" });
}
