import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getWalletDetail, getWalletOptions } from "@/lib/pro-data";
import { WalletDetailView } from "@/components/views/WalletDetailView";

export const metadata: Metadata = {
  title: "جزئیات کیف پول",
};

export default async function WalletDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, preferences } = await requireUser();
  const [{ entitlements }, detail, wallets] = await Promise.all([
    getEntitlements(user.id, user.role),
    getWalletDetail(user.id, id),
    getWalletOptions(user.id),
  ]);
  if (!detail?.wallet) notFound();

  return (
    <Suspense>
      <WalletDetailView
        walletId={id}
        initialDetail={detail}
        initialWallets={wallets}
        initialEntitlements={entitlements}
        initialCurrency={preferences.currency}
      />
    </Suspense>
  );
}
