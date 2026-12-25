"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { ReconciliationData } from "@/lib/types";
import type { Entitlements } from "@/lib/plan-defs";
import type { Currency } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProGate } from "@/components/pro/ProGate";
import { ReconciliationPanel } from "@/components/pro/ReconciliationPanel";

export function ReconciliationView({
  initialData,
  initialEntitlements,
  initialCurrency,
}: {
  initialData?: ReconciliationData;
  initialEntitlements?: Entitlements;
  initialCurrency?: Currency;
} = {}) {
  const searchParams = useSearchParams();
  const walletId = searchParams.get("wallet") || undefined;

  const { data: state, error, loading } = useAdapterQuery(
    initialData && initialEntitlements && initialCurrency
      ? {
          data: initialData,
          entitlements: initialEntitlements,
          currency: initialCurrency,
        }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [data, entitlements, settings] = await Promise.all([
        store.reconciliation.getData(walletId),
        store.getEntitlements(),
        store.settings.getSettings(),
      ]);
      return {
        data: data as ReconciliationData,
        entitlements,
        currency: settings.currency,
      };
    },
    [walletId],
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
        title="تطبیق موجودی"
        subtitle="مقایسه موجودی محاسبه‌شده با موجودی واقعی بانک یا کیف پول"
        actions={
          <div className="budget-page-actions">
            <Link className="btn ghost sm" href="/wallets">
              <ArrowLeft size={15} />
              کیف پول‌ها
            </Link>
          </div>
        }
      />
      <ProGate
        enabled={state.entitlements.reconciliation}
        title="تطبیق موجودی فقط با اشتراک حرفه‌ای است"
        description="با MyFin Pro موجودی هر کیف پول را با بانک مقایسه کنید، تراکنش‌ها را تأیید کنید و اختلاف را فقط با تأیید صریح خودتان اصلاح کنید."
      >
        <ReconciliationPanel
          key={state.data.selected?.id ?? "none"}
          data={state.data}
          currency={state.currency}
        />
      </ProGate>
    </div>
  );
}
