import type { AppMode } from "./types";

/**
 * Generates detail route URLs compatible with both Next.js Web dynamic routes
 * and static-export Mobile routes (which use query parameters).
 */
export function walletDetailHref(id: string, mode: AppMode): string {
  return mode === "local"
    ? `/wallets/detail?id=${encodeURIComponent(id)}`
    : `/wallets/${id}`;
}

export function debtDetailHref(id: string, mode: AppMode): string {
  return mode === "local"
    ? `/debts/detail?id=${encodeURIComponent(id)}`
    : `/debts/${id}`;
}
