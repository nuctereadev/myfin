import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getAccountingDocuments } from "@/lib/pro-data";
import { documentSearchSchema } from "@/lib/validations";
import { DocumentsView } from "@/components/views/DocumentsView";

export const metadata: Metadata = {
  title: "اسناد حسابداری",
};

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, preferences } = await requireUser();
  const params = await searchParams;

  const raw: Record<string, string> = {
    number: first(params.number),
    walletId: first(params.walletId),
    reason: first(params.reason),
    status: first(params.status),
    direction: first(params.direction),
    dateFrom: first(params.dateFrom),
    dateTo: first(params.dateTo),
    minAmount: first(params.minAmount),
    maxAmount: first(params.maxAmount),
  };

  const parsed = documentSearchSchema.safeParse(raw);
  const search = parsed.success ? parsed.data : {};

  const [{ entitlements }, center] = await Promise.all([
    getEntitlements(user.id, user.role),
    getAccountingDocuments(user.id, search),
  ]);

  return (
    <Suspense>
      <DocumentsView
        initialCenter={center}
        initialEntitlements={entitlements}
        initialCurrency={preferences.currency}
        initialSearch={raw}
      />
    </Suspense>
  );
}
