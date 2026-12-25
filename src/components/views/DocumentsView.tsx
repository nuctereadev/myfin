"use client";

import { useSearchParams } from "next/navigation";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { AccountingDocumentCenter } from "@/lib/types";
import type { Entitlements } from "@/lib/plan-defs";
import { documentSearchSchema } from "@/lib/validations";
import type { Currency } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProGate } from "@/components/pro/ProGate";
import { DocumentsCenter } from "@/components/pro/DocumentsCenter";

export function DocumentsView({
  initialCenter,
  initialEntitlements,
  initialCurrency,
  initialSearch,
}: {
  initialCenter?: AccountingDocumentCenter;
  initialEntitlements?: Entitlements;
  initialCurrency?: Currency;
  initialSearch?: Record<string, string>;
} = {}) {
  const searchParams = useSearchParams();
  const raw: Record<string, string> = initialSearch ?? {
    number: searchParams.get("number") ?? "",
    walletId: searchParams.get("walletId") ?? "",
    reason: searchParams.get("reason") ?? "",
    status: searchParams.get("status") ?? "",
    direction: searchParams.get("direction") ?? "",
    dateFrom: searchParams.get("dateFrom") ?? "",
    dateTo: searchParams.get("dateTo") ?? "",
    minAmount: searchParams.get("minAmount") ?? "",
    maxAmount: searchParams.get("maxAmount") ?? "",
  };
  const serialized = JSON.stringify(raw);

  const { data: state, error, loading } = useAdapterQuery(
    initialCenter && initialEntitlements && initialCurrency
      ? {
          center: initialCenter,
          entitlements: initialEntitlements,
          currency: initialCurrency,
        }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const parsed = documentSearchSchema.safeParse(raw);
      const search = parsed.success ? parsed.data : {};
      const [center, entitlements, settings] = await Promise.all([
        store.reconciliation.getDocuments(search),
        store.getEntitlements(),
        store.settings.getSettings(),
      ]);
      return {
        center: center as AccountingDocumentCenter,
        entitlements,
        currency: settings.currency,
      };
    },
    [serialized],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  return (
    <div>
      <PageHeader
        title="اسناد حسابداری"
        subtitle="مرکز جست‌وجوی اسناد اصلاح موجودی: شماره سند، تاریخ، کیف پول، مبلغ و دلیل"
      />
      <ProGate
        enabled={state.entitlements.reconciliation}
        title="اسناد حسابداری فقط با اشتراک حرفه‌ای است"
        description="هر اصلاح موجودی یک سند یکتا با شماره اختصاصی می‌گیرد که در این مرکز قابل جست‌وجو، بررسی و برگشت است."
      >
        <DocumentsCenter
          center={state.center}
          currency={state.currency}
          search={raw}
        />
      </ProGate>
    </div>
  );
}
