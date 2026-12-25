"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { PaymentDto } from "@/lib/types";
import type { PaymentStatus } from "@/lib/payment-status";
import { fa, formatJalali, relativeDueLabel } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { PAYMENT_KINDS } from "@/lib/constants";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { NamedIcon } from "@/components/ui/Icon";
import { PaymentActions } from "@/components/payments/PaymentActions";

const FILTERS = [
  { key: "all", label: "همه" },
  { key: "upcoming", label: "پیش رو" },
  { key: "overdue", label: "سررسید گذشته" },
  { key: "partial", label: "پرداخت جزئی" },
  { key: "paid", label: "تسویه شده" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

const STATUS_LABEL: Record<PaymentStatus, string> = {
  UPCOMING: "پیش رو",
  DUE_SOON: "نزدیک سررسید",
  OVERDUE: "سررسید گذشته",
  PARTIAL: "پرداخت جزئی",
  PAID: "تسویه شده",
  CANCELLED: "لغو شده",
};

const EMPTY_TEXT: Record<FilterKey, { title: string; description: string }> = {
  all: {
    title: "هیچ پرداختی ثبت نشده است",
    description: "قبض‌ها، اقساط و بدهی‌هایت را ثبت کن تا سررسیدها را از دست ندهی.",
  },
  upcoming: {
    title: "پرداخت پیش‌رویی نداری",
    description: "پرداخت‌های تسویه‌نشده و نزدیک سررسید اینجا نمایش داده می‌شوند.",
  },
  overdue: {
    title: "پرداخت سررسیدگذشته‌ای نداری",
    description: "پرداخت‌هایی که از تاریخ سررسید گذشته‌اند اینجا هشدار می‌دهند.",
  },
  partial: {
    title: "پرداخت جزئی نداری",
    description: "پرداخت‌هایی که بخشی از مبلغشان تسویه شده اینجا دیده می‌شوند.",
  },
  paid: {
    title: "پرداخت تسویه‌شده‌ای نداری",
    description: "با تسویه هر پرداخت، یک هزینه واقعی ثبت و در این بخش نمایش داده می‌شود.",
  },
};

function statusColor(status: PaymentStatus): string {
  switch (status) {
    case "PAID":
      return "#10B981";
    case "OVERDUE":
      return "#F05270";
    case "DUE_SOON":
    case "PARTIAL":
      return "#F5A524";
    case "CANCELLED":
      return "#78839B";
    default:
      return "#2563EB";
  }
}

function statusPill(status: PaymentStatus): string {
  switch (status) {
    case "PAID":
      return "g";
    case "OVERDUE":
      return "r";
    case "DUE_SOON":
    case "PARTIAL":
      return "n";
    default:
      return "b";
  }
}

function matchesFilter(payment: { status: PaymentStatus }, filter: FilterKey) {
  if (filter === "all") return true;
  if (filter === "upcoming") {
    return payment.status === "UPCOMING" || payment.status === "DUE_SOON";
  }
  return payment.status === filter.toUpperCase();
}

export function PaymentsView({
  initialPayments,
  initialCurrency,
}: {
  initialPayments?: PaymentDto[];
  initialCurrency?: Currency;
} = {}) {
  const searchParams = useSearchParams();
  const rawStatus = searchParams.get("status");
  const filter: FilterKey = FILTERS.some((item) => item.key === rawStatus)
    ? (rawStatus as FilterKey)
    : "all";

  const { data: state, error, loading } = useAdapterQuery(
    initialPayments && initialCurrency
      ? { payments: initialPayments, currency: initialCurrency }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [payments, settings] = await Promise.all([
        store.payments.list(),
        store.settings.getSettings(),
      ]);
      return {
        payments: payments as PaymentDto[],
        currency: settings.currency,
      };
    },
    [],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  const { payments, currency } = state;
  const unit = currencyLabel(currency);
  const visible = payments.filter((payment) => matchesFilter(payment, filter));
  const unpaid = payments.filter(
    (payment) => payment.status !== "PAID" && payment.status !== "CANCELLED",
  );
  const unpaidTotal = unpaid.reduce((acc, payment) => acc + payment.remaining, 0);
  const overdueCount = payments.filter((payment) => payment.status === "OVERDUE").length;

  return (
    <div>
      <PageHeader
        title="پرداخت‌ها و بدهی‌ها"
        subtitle={
          payments.length === 0
            ? "هنوز پرداختی ثبت نکرده‌ای"
            : `${fa(unpaid.length)} پرداخت تسویه‌نشده • ${formatMoney(unpaidTotal, currency)} ${unit} مانده`
        }
        actions={
          <OpenModalButton state={{ kind: "payment" }}>
            <Plus />
            ثبت پرداخت
          </OpenModalButton>
        }
      />

      {overdueCount > 0 ? (
        <div className="alert" style={{ marginBottom: 14 }}>
          <NamedIcon name="AlertTriangle" />
          <span>
            {fa(overdueCount)} پرداخت از سررسید گذشته است. برای جلوگیری از فراموشی،
            آن‌ها را تسویه یا تاریخشان را به‌روزرسانی کن.
          </span>
        </div>
      ) : null}

      <div className="tools">
        <div className="tabs">
          {FILTERS.map((item) => (
            <Link
              key={item.key}
              href={item.key === "all" ? "/payments" : `/payments?status=${item.key}`}
              className={filter === item.key ? "on" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="CalendarClock"
            title={EMPTY_TEXT[filter].title}
            description={EMPTY_TEXT[filter].description}
            action={
              filter === "all" ? (
                <OpenModalButton state={{ kind: "payment" }}>
                  <Plus />
                  ثبت اولین پرداخت
                </OpenModalButton>
              ) : (
                <Link className="btn ghost" href="/payments">
                  مشاهده همه پرداخت‌ها
                </Link>
              )
            }
          />
        </div>
      ) : (
        <div className="g3">
          {visible.map((payment) => {
            const color = statusColor(payment.status);
            return (
              <article className="card" key={payment.id}>
                <div className="spread" style={{ alignItems: "flex-start" }}>
                  <div className="row">
                    <span className="ic" style={{ ["--c" as string]: color }}>
                      <NamedIcon
                        name={
                          payment.kind === "DEBT" || payment.kind === "INSTALLMENT"
                            ? "HandCoins"
                            : "ReceiptText"
                        }
                      />
                    </span>
                    <div>
                      <b>{payment.title}</b>
                      <small style={{ display: "block" }}>
                        {PAYMENT_KINDS[payment.kind].label}
                        {payment.recurring ? " • تکرارشونده" : ""}
                      </small>
                    </div>
                  </div>
                  <span className={`pill ${statusPill(payment.status)}`}>
                    {STATUS_LABEL[payment.status]}
                  </span>
                </div>

                <div className="divider" />

                <div className="spread">
                  <div>
                    <b style={{ fontSize: 20 }}>
                      {formatMoney(payment.remaining, currency)}
                    </b>{" "}
                    <small>مانده از {formatMoney(payment.amount, currency)}</small>
                  </div>
                  <small>{formatJalali(payment.dueDate)}</small>
                </div>

                {payment.paidAmount > 0 && payment.status !== "PAID" ? (
                  <div className="bar" style={{ marginTop: 8 }}>
                    <i
                      style={{
                        ["--w" as string]: `${
                          payment.amount > 0
                            ? Math.min(100, (payment.paidAmount / payment.amount) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                ) : null}

                <div className="spread" style={{ marginTop: 8 }}>
                  <small className="muted">
                    {payment.status === "PAID"
                      ? `تسویه شده در ${formatJalali(payment.paidAt ?? payment.dueDate)}`
                      : payment.status === "CANCELLED"
                        ? "این پرداخت لغو شده است"
                        : `سررسید: ${relativeDueLabel(new Date(payment.dueDate))}`}
                  </small>
                  <PaymentActions payment={payment} />
                </div>

                {payment.note ? (
                  <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                    {payment.note}
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
