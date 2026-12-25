import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getReconciliationData } from "@/lib/pro-data";
import { ReconciliationView } from "@/components/views/ReconciliationView";

export const metadata: Metadata = {
  title: "تطبیق موجودی",
};

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, preferences } = await requireUser();
  const params = await searchParams;
  const rawWallet = params.wallet;
  const walletId = Array.isArray(rawWallet) ? rawWallet[0] : rawWallet;
  const [{ entitlements }, data] = await Promise.all([
    getEntitlements(user.id, user.role),
    getReconciliationData(user.id, walletId),
  ]);

  return (
    <Suspense>
      <ReconciliationView
        initialData={data}
        initialEntitlements={entitlements}
        initialCurrency={preferences.currency}
      />
    </Suspense>
  );
}
