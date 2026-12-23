import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getWalletOverview } from "@/lib/pro-data";
import { currencyLabel } from "@/lib/currency";
import { WalletsPageShell } from "@/components/pro/WalletsPageShell";

export const metadata: Metadata = {
  title: "کیف پول‌ها",
};

export default async function WalletsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const overview = await getWalletOverview(user.id);
  const params = await searchParams;
  const rawGroup = params.group;
  const groupFilter = (Array.isArray(rawGroup) ? rawGroup[0] : rawGroup) ?? null;
  const currency = preferences.currency;
  const unit = currencyLabel(currency);

  return (
    <WalletsPageShell
      overview={overview}
      entitlements={entitlements}
      currency={currency}
      unit={unit}
      groupFilter={groupFilter}
    />
  );
}
