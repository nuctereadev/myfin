import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getReports } from "@/lib/data";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import { ReportsView } from "@/components/views/ReportsView";

export const metadata: Metadata = {
  title: "گزارش‌ها",
};

export default async function ReportsPage() {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const [features, data] = await Promise.all([
    getEnabledFeatureKeys(user.id),
    getReports(user.id, entitlements.historyMonths),
  ]);

  return (
    <ReportsView
      initialData={data}
      initialEntitlements={entitlements}
      initialFeatures={features}
      initialCurrency={preferences.currency}
    />
  );
}
