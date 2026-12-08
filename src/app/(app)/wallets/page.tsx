import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getWalletOverview } from "@/lib/pro-data";
import { currencyLabel } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { WalletsPageShell } from "@/components/pro/WalletsPageShell";

export const metadata: Metadata = {
  title: "┌⌐█î┘ü ┘╛┘ê┘äΓÇî┘ç╪º",
};

export default async function WalletsPage() {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const overview = await getWalletOverview(user.id);
  const currency = preferences.currency;
  const unit = currencyLabel(currency);
  const active = overview.wallets.filter((wallet) => !wallet.archivedAt);

  return (
    <WalletsPageShell
      userId={user.id}
      overview={overview}
      entitlements={entitlements}
      currency={currency}
      unit={unit}
      active={active}
    />
  );
}
