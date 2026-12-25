"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { History } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { ActivityRow } from "@/lib/types";
import type { Entitlements } from "@/lib/plan-defs";
import { fa, formatJalali } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProGate } from "@/components/pro/ProGate";

const ACTION_LABELS: Record<string, string> = {
  "transaction.created": "ثبت تراکنش",
  "transaction.updated": "ویرایش تراکنش",
  "transaction.deleted": "حذف تراکنش",
  "transaction.verified": "تأیید تراکنش در تطبیق",
  "wallet.created": "ساخت کیف پول",
  "wallet.updated": "ویرایش کیف پول",
  "wallet.archived": "بایگانی کیف پول",
  "wallet.transfer.created": "انتقال بین کیف پول‌ها",
  "debt.created": "ثبت بدهی یا طلب",
  "debt.updated": "ویرایش بدهی یا طلب",
  "debt.cancelled": "لغو بدهی یا طلب",
  "debt.payment.created": "پرداخت بدهی",
  "debt.payment.reversed": "برگشت پرداخت بدهی",
  "receivable.collected": "وصول طلب",
  "reconciliation.created": "ثبت تطبیق موجودی",
  "reconciliation.verified": "تأیید تطبیق",
  "reconciliation.adjusted": "اصلاح اختلاف تطبیق",
  "reconciliation.reversed": "برگشت اصلاح تطبیق",
  "reconciliation.dismissed": "رد تطبیق",
  "reconciliation.draft_updated": "ویرایش پیش‌نویس سند",
  "reconciliation.draft_deleted": "حذف پیش‌نویس سند",
};

const TARGET_LABELS: Record<string, string> = {
  transaction: "تراکنش",
  wallet: "کیف پول",
  wallet_transfer: "انتقال",
  debt: "بدهی/طلب",
  debt_payment: "پرداخت",
  reconciliation: "تطبیق",
};

const FIELD_LABELS: Record<string, string> = {
  title: "عنوان",
  amount: "مبلغ",
  type: "نوع نمایشی",
  kind: "نوع حسابداری",
  category: "دسته",
  date: "تاریخ",
  walletId: "کیف پول",
  personName: "طرف حساب",
  personType: "نوع طرف حساب",
  status: "وضعیت",
  paidAmount: "مبلغ پرداخت‌شده",
  description: "توضیح",
  dueDate: "سررسید",
  affectsCash: "اثر بر نقدینگی",
  affectsReports: "اثر بر گزارش",
  paymentSource: "منبع پرداخت",
  refundOfId: "تراکنش مرجوعی",
  linkedDebtId: "بدهی مرتبط",
  deletedAt: "زمان حذف",
  archivedAt: "زمان بایگانی",
  initialBalance: "موجودی اولیه",
  name: "نام",
  currency: "واحد پول",
  fromWalletId: "از کیف پول",
  toWalletId: "به کیف پول",
  calculatedBalance: "موجودی محاسبه‌شده",
  actualBalance: "موجودی واقعی",
  difference: "اختلاف",
  note: "یادداشت",
  verifiedAt: "زمان تأیید",
  reversedAt: "زمان برگشت",
  transactionId: "تراکنش مرتبط",
};

const FILTERS = [
  { key: "", label: "همه" },
  { key: "transaction", label: "تراکنش‌ها" },
  { key: "wallet", label: "کیف پول" },
  { key: "debt", label: "بدهی و طلب" },
  { key: "receivable", label: "وصول طلب" },
  { key: "reconciliation", label: "تطبیق" },
] as const;

function filterHref(key: string): string {
  return key ? `/activity?action=${key}` : "/activity";
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function preview(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "بله" : "خیر";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}

function changedFields(row: ActivityRow) {
  const before = asRecord(row.before);
  const after = asRecord(row.after);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({
      key,
      label: FIELD_LABELS[key] ?? key,
      before: before[key],
      after: after[key],
    }));
}

export function ActivityView({
  initialRows,
  initialEntitlements,
}: {
  initialRows?: ActivityRow[];
  initialEntitlements?: Entitlements;
} = {}) {
  const searchParams = useSearchParams();
  const action = searchParams.get("action") ?? "";

  const { data: state, error, loading } = useAdapterQuery(
    initialRows && initialEntitlements
      ? { rows: initialRows, entitlements: initialEntitlements }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const entitlements = await store.getEntitlements();
      const rows = entitlements.auditHistory
        ? await store.dashboardReports.getFinancialActivity({
            action: action || undefined,
            limit: 150,
          })
        : [];
      return {
        rows: rows as ActivityRow[],
        entitlements,
      };
    },
    [action],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  const { rows, entitlements } = state;

  return (
    <div>
      <PageHeader
        title="تاریخچه فعالیت"
        subtitle="دفتر تغییرات مالی؛ هر ایجاد، ویرایش، پرداخت، انتقال و تطبیق با مقادیر قبل و بعد"
      />

      <ProGate
        enabled={entitlements.auditHistory}
        title="تاریخچه فعالیت مالی فقط با اشتراک حرفه‌ای است"
        description="با MyFin Pro سابقه کامل تغییرات مالی را ببینید: چه چیزی، توسط چه کسی و از چه مقداری به چه مقداری تغییر کرده است."
      >
        <div
          className="spread"
          style={{ marginBottom: 14, flexWrap: "wrap", gap: 10 }}
        >
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {FILTERS.map((item) => (
              <Link
                key={item.key || "all"}
                className={`pill ${action === item.key ? "b" : "n"}`}
                href={filterHref(item.key)}
              >
                {item.label}
              </Link>
            ))}
          </div>
          <span className="pill n">{fa(rows.length)} رویداد</span>
        </div>

        {rows.length === 0 ? (
          <div className="card flat">
            <EmptyState
              icon="History"
              title="هنوز فعالیتی برای نمایش نیست"
              description="پس از ثبت یا ویرایش تراکنش، کیف پول، بدهی یا تطبیق، رویداد آن به‌صورت خودکار در این دفتر ثبت می‌شود."
            />
          </div>
        ) : (
          <div className="card flat" style={{ padding: 0, overflow: "hidden" }}>
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>رویداد</th>
                    <th>نوع / شناسه</th>
                    <th>کاربر</th>
                    <th>زمان</th>
                    <th>تغییرات</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const fields = changedFields(row);
                    return (
                      <tr key={row.id}>
                        <td>
                          <div className="c">
                            <span className="ic" style={{ ["--c" as string]: "#2563EB" }}>
                              <History size={16} />
                            </span>
                            <div>
                              <b>{ACTION_LABELS[row.action] ?? row.action}</b>
                              {row.note ? (
                                <small className="muted" style={{ display: "block" }}>
                                  {row.note}
                                </small>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="tag">
                            {TARGET_LABELS[row.targetType ?? ""] ??
                              row.targetType ??
                              "—"}
                          </span>
                          {row.targetId ? (
                            <small
                              className="muted"
                              style={{
                                display: "block",
                                direction: "ltr",
                                fontSize: 11,
                              }}
                            >
                              {row.targetId.slice(0, 10)}…
                            </small>
                          ) : null}
                        </td>
                        <td className="muted">{row.actorEmail ?? "—"}</td>
                        <td className="muted">{formatJalali(row.createdAt)}</td>
                        <td>
                          {fields.length === 0 ? (
                            <span className="muted">بدون تغییر داده</span>
                          ) : (
                            <details className="audit-diff">
                              <summary>{fa(fields.length)} فیلد تغییر کرده</summary>
                              <div className="audit-diff-body">
                                {fields.map((field) => (
                                  <div className="gm" key={field.key}>
                                    <span>{field.label}</span>
                                    <span>
                                      <span className="muted">
                                        {preview(field.before)}
                                      </span>
                                      <span aria-hidden="true"> ← </span>
                                      <b>{preview(field.after)}</b>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </details>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ProGate>
    </div>
  );
}
