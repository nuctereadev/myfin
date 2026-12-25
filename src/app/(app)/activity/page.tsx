import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getFinancialActivity } from "@/lib/pro-data";
import { ActivityView } from "@/components/views/ActivityView";

export const metadata: Metadata = {
  title: "تاریخچه فعالیت",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const params = await searchParams;
  const action = first(params.action);
  const rows = entitlements.auditHistory
    ? await getFinancialActivity(user.id, {
        action: action || undefined,
        limit: 150,
      })
    : [];

  return (
    <Suspense>
      <ActivityView initialRows={rows} initialEntitlements={entitlements} />
    </Suspense>
  );
}
