import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getAdvancedReports } from "@/lib/pro-data";
import { ProReportsView } from "@/components/views/ProReportsView";

export const metadata: Metadata = {
  title: "گزارش پیشرفته",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function ProReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const params = await searchParams;
  const rangeKey = first(params.range);
  const from = first(params.from) || undefined;
  const to = first(params.to) || undefined;

  const data = entitlements.advancedReports
    ? await getAdvancedReports(user.id, { range: rangeKey || "month", from, to })
    : null;

  return (
    <Suspense>
      <ProReportsView
        initialData={data}
        initialEntitlements={entitlements}
        initialCurrency={preferences.currency}
        initialFrom={from}
        initialTo={to}
      />
    </Suspense>
  );
}
