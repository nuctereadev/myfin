import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import { getDebts, getWalletOptions } from "@/lib/pro-data";
import { DebtsView } from "@/components/views/DebtsView";

export const metadata: Metadata = {
  title: "بدهی و طلب",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function DebtsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, preferences } = await requireUser();
  const params = await searchParams;
  const q = first(params.q).slice(0, 80).trim();
  const rawType = first(params.type);
  const type =
    rawType === "PAYABLE" || rawType === "RECEIVABLE" ? rawType : undefined;
  const status = first(params.status) || undefined;

  const [{ entitlements }, data, wallets, features] = await Promise.all([
    getEntitlements(user.id, user.role),
    getDebts(user.id, { type, status, q }),
    getWalletOptions(user.id),
    getEnabledFeatureKeys(user.id),
  ]);

  return (
    <Suspense>
      <DebtsView
        initialData={data}
        initialWallets={wallets}
        initialEntitlements={entitlements}
        initialFeatures={features}
        initialCurrency={preferences.currency}
      />
    </Suspense>
  );
}
