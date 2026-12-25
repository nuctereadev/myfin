"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { HandCoins, Plus, ReceiptText } from "lucide-react";
import { useDataAdapter } from "@/lib/adapter/context";
import { debtDetailHref } from "@/lib/adapter/routes";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { DebtOverview, WalletOptionDto } from "@/lib/types";
import type { Entitlements } from "@/lib/plan-defs";
import {
  DEBT_STATUS_LABELS,
  DEBT_STATUS_PILL,
  DEBT_TYPE_LABELS,
} from "@/lib/pro-constants";
import { fa, formatJalali } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { NamedIcon } from "@/components/ui/Icon";
import { ProGate } from "@/components/pro/ProGate";
import { DebtForm } from "@/components/pro/DebtForm";

const STATUS_FILTERS = [
  { key: "", label: "همه" },
  { key: "UNPAID", label: DEBT_STATUS_LABELS.UNPAID },
  { key: "PARTIALLY_PAID", label: DEBT_STATUS_LABELS.PARTIALLY_PAID },
  { key: "OVERDUE", label: DEBT_STATUS_LABELS.OVERDUE },
  { key: "PAID", label: DEBT_STATUS_LABELS.PAID },
] as const;

const TYPE_FILTERS = [
  { key: "", label: "همه" },
  { key: "PAYABLE", label: DEBT_TYPE_LABELS.PAYABLE },
  { key: "RECEIVABLE", label: DEBT_TYPE_LABELS.RECEIVABLE },
] as const;

function filterHref(params: { type: string; status: string; q: string }): string {
  const search = new URLSearchParams();
  if (params.type) search.set("type", params.type);
  if (params.status) search.set("status", params.status);
  if (params.q) search.set("q", params.q);
  const suffix = search.toString();
  return suffix ? `/debts?${suffix}` : "/debts";
}

export function DebtsView({
  initialData,
  initialWallets,
  initialEntitlements,
  initialFeatures,
  initialCurrency,
}: {
  initialData?: DebtOverview;
  initialWallets?: WalletOptionDto[];
  initialEntitlements?: Entitlements;
  initialFeatures?: Record<string, boolean>;
  initialCurrency?: Currency;
} = {}) {
  const adapter = useDataAdapter();
  const searchParams = useSearchParams();
  const q = (searchParams.get("q") ?? "").slice(0, 80).trim();
  const rawType = searchParams.get("type") ?? "";
  const type =
    rawType === "PAYABLE" || rawType === "RECEIVABLE" ? rawType : undefined;
  const status = searchParams.get("status") || undefined;

  const { data: state, error, loading } = useAdapterQuery(
    initialData &&
      initialWallets &&
      initialEntitlements &&
      initialFeatures &&
      initialCurrency
      ? {
          data: initialData,
          wallets: initialWallets,
          entitlements: initialEntitlements,
          features: initialFeatures,
          currency: initialCurrency,
        }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [data, wallets, entitlements, featurePrefs, settings] =
        await Promise.all([
          store.debts.list({ type, status, q }),
          store.wallets.getOptions(),
          store.getEntitlements(),
          store.settings.getFeaturePreferences(),
          store.settings.getSettings(),
        ]);
      return {
        data: data as DebtOverview,
        wallets: wallets as WalletOptionDto[],
        entitlements,
        features: featurePrefs.enabled as Record<string, boolean>,
        currency: settings.currency,
      };
    },
    [type, status, q],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  const { data, wallets, entitlements, features, currency } = state;
  const unit = currencyLabel(currency);
  const canAccess = entitlements.debts || entitlements.receivables;
  const allowAttachment = features.documentArchive === true;

  return (
    <div>
      <PageHeader
        title="بدهی و طلب"
        subtitle={
          data.debts.length === 0
            ? "بدهی یا طلبی ثبت نشده است"
            : `${fa(data.summary.openCount)} مورد باز • ${fa(data.summary.overdueCount)} سررسید گذشته`
        }
        actions={
          <div className="budget-page-actions">
            <span className="pill n">
              خالص: {formatMoney(Math.abs(data.summary.netPosition), currency)}{" "}
              {data.summary.netPosition >= 0 ? "بدهی" : "طلب"}
            </span>
          </div>
        }
      />

      <ProGate
        enabled={canAccess}
        title="مدیریت بدهی و طلب فقط با اشتراک حرفه‌ای است"
        description="با MyFin Pro بدهی‌ها، اقساط و طلب‌های خود را جدا از هزینه‌ها پیگیری کنید؛ پرداخت بدهی نه هزینه است و وصول طلب نه درآمد."
      >
        <div className="g3" style={{ marginBottom: 16 }}>
          <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
            <span className="ic">
              <HandCoins />
            </span>
            <small>مجموع بدهی من</small>
            <b>{formatMoney(data.summary.totalPayable, currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#10B981" }}>
            <span className="ic">
              <ReceiptText />
            </span>
            <small>مجموع طلب من</small>
            <b>{formatMoney(data.summary.totalReceivable, currency)}</b>
            <em>{unit}</em>
          </article>
          <article
            className="card sc"
            style={{
              ["--c" as string]:
                data.summary.netPosition >= 0 ? "#F59E0B" : "#2563EB",
            }}
          >
            <span className="ic">
              <NamedIcon name="Scale" />
            </span>
            <small>وضعیت خالص</small>
            <b>{formatMoney(Math.abs(data.summary.netPosition), currency)}</b>
            <em>{data.summary.netPosition >= 0 ? "بدهکار" : "بستانکار"}</em>
          </article>
        </div>

        <details className="card pro-fold" style={{ marginBottom: 16 }}>
          <summary>
            <Plus size={16} />
            ثبت بدهی یا طلب جدید
          </summary>
          <div className="pro-fold-body">
            <DebtForm
              currency={currency}
              wallets={wallets}
              allowPayable={entitlements.debts}
              allowReceivable={entitlements.receivables}
              allowAttachment={allowAttachment}
            />
          </div>
        </details>

        <div className="spread" style={{ marginBottom: 12 }}>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {TYPE_FILTERS.map((item) => (
              <Link
                key={item.key || "all"}
                className={`pill ${type === (item.key || undefined) ? "b" : "n"}`}
                href={filterHref({ type: item.key, status: status ?? "", q })}
              >
                {item.label}
              </Link>
            ))}
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {STATUS_FILTERS.map((item) => (
              <Link
                key={item.key || "all"}
                className={`pill ${status === (item.key || undefined) ? "b" : "n"}`}
                href={filterHref({ type: type ?? "", status: item.key, q })}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>

        {data.debts.length === 0 ? (
          <div className="card flat">
            <EmptyState
              icon="HandCoins"
              title="موردی با این فیلتر پیدا نشد"
              description="با ثبت بدهی یا طلب، مانده واقعی و سررسیدها را از هزینه‌های روزمره جدا نگه دارید."
            />
          </div>
        ) : (
          <div className="card flat" style={{ padding: 0, overflow: "hidden" }}>
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>عنوان</th>
                    <th>طرف حساب</th>
                    <th>نوع</th>
                    <th>مبلغ</th>
                    <th>باقیمانده</th>
                    <th>سررسید</th>
                    <th>وضعیت</th>
                    <th aria-label="جزئیات" />
                  </tr>
                </thead>
                <tbody>
                  {data.debts.map((debt) => (
                    <tr key={debt.id}>
                      <td>
                        <b>{debt.title}</b>
                        <small style={{ display: "block" }} className="muted">
                          ثبت {formatJalali(debt.createdDate)}
                        </small>
                      </td>
                      <td>{debt.personName}</td>
                      <td>
                        <span className="tag">{DEBT_TYPE_LABELS[debt.type]}</span>
                      </td>
                      <td>{formatMoney(debt.amount, currency)}</td>
                      <td>
                        <b className={debt.type === "PAYABLE" ? "neg" : "pos"}>
                          {formatMoney(debt.remaining, currency)}
                        </b>
                      </td>
                      <td>
                        <span className="muted">
                          {debt.dueDate ? formatJalali(debt.dueDate) : "—"}
                        </span>
                      </td>
                      <td>
                        <span className={`pill ${DEBT_STATUS_PILL[debt.status]}`}>
                          {DEBT_STATUS_LABELS[debt.status]}
                        </span>
                      </td>
                      <td>
                        <Link
                          className="btn ghost sm"
                          href={debtDetailHref(debt.id, adapter.mode)}
                        >
                          جزئیات
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ProGate>
    </div>
  );
}
