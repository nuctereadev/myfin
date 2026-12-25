import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getWalletOverview } from "@/lib/pro-data";
import { WalletsView } from "@/components/views/WalletsView";

export const metadata: Metadata = {
  title: "کیف پول‌ها",
};

export default async function WalletsPage() {
  const { user, preferences } = await requireUser();
  const [{ entitlements }, overview] = await Promise.all([
    getEntitlements(user.id, user.role),
    getWalletOverview(user.id),
  ]);

  return (
    <Suspense>
      <WalletsView
        initialOverview={overview}
        initialEntitlements={{
          multipleWallets: entitlements.multipleWallets,
          walletGroups: entitlements.walletGroups,
        }}
        initialCurrency={preferences.currency}
      />
    </Suspense>
  );
}
