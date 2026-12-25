import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getDashboardData } from "@/lib/data";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import { DashboardView } from "@/components/views/DashboardView";

export const metadata: Metadata = {
  title: "داشبورد",
};

export default async function DashboardPage() {
  const { user, preferences } = await requireUser();
  const [data, { entitlements }, features] = await Promise.all([
    getDashboardData(user.id, preferences.dashboardBalanceMode),
    getEntitlements(user.id, user.role),
    getEnabledFeatureKeys(user.id),
  ]);
  const firstName = user.name.trim().split(/\s+/)[0] || "دوست من";

  return (
    <DashboardView
      initialData={data}
      initialEntitlements={entitlements}
      initialFeatures={features}
      initialCurrency={preferences.currency}
      initialFirstName={firstName}
    />
  );
}
