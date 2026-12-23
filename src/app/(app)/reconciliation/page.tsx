import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getReconciliationData } from "@/lib/pro-data";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProGate } from "@/components/pro/ProGate";
import { ReconciliationPanel } from "@/components/pro/ReconciliationPanel";

export const metadata: Metadata = {
  title: "تطبیق موجودی",
};

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const params = await searchParams;
  const rawWallet = params.wallet;
  const walletId = Array.isArray(rawWallet) ? rawWallet[0] : rawWallet;
  const data = await getReconciliationData(user.id, walletId);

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
        enabled={entitlements.reconciliation}
        title="تطبیق موجودی فقط با اشتراک حرفه‌ای است"
        description="با MyFin Pro موجودی هر کیف پول را با بانک مقایسه کنید، تراکنش‌ها را تأیید کنید و اختلاف را فقط با تأیید صریح خودتان اصلاح کنید."
      >
        <ReconciliationPanel
          key={data.selected?.id ?? "none"}
          data={data}
          currency={preferences.currency}
        />
      </ProGate>
    </div>
  );
}
