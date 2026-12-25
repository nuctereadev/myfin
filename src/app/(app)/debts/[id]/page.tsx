import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import { getDebtDetail, getWalletOptions } from "@/lib/pro-data";
import { DebtDetailView } from "@/components/views/DebtDetailView";

export const metadata: Metadata = {
  title: "جزئیات بدهی/طلب",
};

export default async function DebtDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, preferences } = await requireUser();
  const [{ entitlements }, detail, wallets, features] = await Promise.all([
    getEntitlements(user.id, user.role),
    getDebtDetail(user.id, id),
    getWalletOptions(user.id),
    getEnabledFeatureKeys(user.id),
  ]);
  if (!detail) notFound();

  return (
    <Suspense>
      <DebtDetailView
        debtId={id}
        initialDetail={detail}
        initialWallets={wallets}
        initialEntitlements={entitlements}
        initialFeatures={features}
        initialCurrency={preferences.currency}
      />
    </Suspense>
  );
}
