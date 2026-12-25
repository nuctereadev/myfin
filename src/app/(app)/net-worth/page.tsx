import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getNetWorthOverview } from "@/lib/pro-data";
import { NetWorthView } from "@/components/views/NetWorthView";

export const metadata: Metadata = {
  title: "ارزش خالص",
};

export default async function NetWorthPage() {
  const { user, preferences } = await requireUser();
  const [{ entitlements }, data] = await Promise.all([
    getEntitlements(user.id, user.role),
    getNetWorthOverview(user.id),
  ]);

  return (
    <NetWorthView
      initialData={data}
      initialEntitlements={entitlements}
      initialCurrency={preferences.currency}
    />
  );
}
