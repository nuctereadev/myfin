"use client";

import { useSearchParams } from "next/navigation";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { WalletOverview } from "@/lib/types";
import { currencyLabel, type Currency } from "@/lib/currency";
import { WalletsPageShell } from "@/components/pro/WalletsPageShell";

export function WalletsView({
  initialOverview,
  initialEntitlements,
  initialCurrency,
}: {
  initialOverview?: WalletOverview;
  initialEntitlements?: { multipleWallets: boolean; walletGroups: boolean };
  initialCurrency?: Currency;
} = {}) {
  const searchParams = useSearchParams();
  const groupFilter = searchParams.get("group") || null;

  const { data: state, error, loading } = useAdapterQuery(
    initialOverview && initialEntitlements && initialCurrency
      ? {
          overview: initialOverview,
          entitlements: initialEntitlements,
          currency: initialCurrency,
        }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [overview, entitlements, settings] = await Promise.all([
        store.wallets.getOverview(),
        store.getEntitlements(),
        store.settings.getSettings(),
      ]);
      return {
        overview: overview as WalletOverview,
        entitlements: {
          multipleWallets: entitlements.multipleWallets,
          walletGroups: entitlements.walletGroups,
        },
        currency: settings.currency,
      };
    },
    [],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  return (
    <WalletsPageShell
      overview={state.overview}
      entitlements={state.entitlements}
      currency={state.currency}
      unit={currencyLabel(state.currency)}
      groupFilter={groupFilter}
    />
  );
}
