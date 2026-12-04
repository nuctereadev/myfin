import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getAccountingDocuments } from "@/lib/pro-data";
import { documentSearchSchema } from "@/lib/validations";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProGate } from "@/components/pro/ProGate";
import { DocumentsCenter } from "@/components/pro/DocumentsCenter";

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
  const { entitlements } = await getEntitlements(user.id, user.role);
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

  // An invalid query never breaks the page: fall back to an empty filter.
  const parsed = documentSearchSchema.safeParse(raw);
  const search = parsed.success ? parsed.data : {};

  const center = await getAccountingDocuments(user.id, search);

  return (
    <div>
      <PageHeader
        title="اسناد حسابداری"
        subtitle="مرکز جست‌وجوی اسناد اصلاح موجودی: شماره سند، تاریخ، کیف پول، مبلغ و دلیل"
      />
      <ProGate
        enabled={entitlements.reconciliation}
        title="اسناد حسابداری فقط با اشتراک حرفه‌ای است"
        description="هر اصلاح موجودی یک سند یکتا با شماره اختصاصی می‌گیرد که در این مرکز قابل جست‌وجو، بررسی و برگشت است."
      >
        <DocumentsCenter
          center={center}
          currency={preferences.currency}
          search={raw}
        />
      </ProGate>
    </div>
  );
}
