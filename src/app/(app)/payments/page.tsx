import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getPayments, type PaymentStatus } from "@/lib/data";
import { fa, formatJalali, relativeDueLabel } from "@/lib/format";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { PAYMENT_KINDS } from "@/lib/constants";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { NamedIcon } from "@/components/ui/Icon";
import { PaymentActions } from "@/components/payments/PaymentActions";

export const metadata: Metadata = {
  title: "پرداخت‌ها",
};

const FILTERS = [
  { key: "all", label: "همه" },
  { key: "upcoming", label: "پیش رو" },
  { key: "overdue", label: "سررسید گذشته" },
  { key: "paid", label: "تسویه شده" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

const STATUS_LABEL: Record<PaymentStatus, string> = {
  UPCOMING: "پیش رو",
  OVERDUE: "سررسید گذشته",
  PAID: "تسویه شده",
};

const EMPTY_TEXT: Record<FilterKey, { title: string; description: string }> = {
  all: {
    title: "هیچ پرداختی ثبت نشده است",
    description: "قبض‌ها و بدهی‌هایت را ثبت کن تا سررسیدها را از دست ندهی.",
  },
  upcoming: {
    title: "پرداخت پیش‌رویی نداری",
    description: "همه پرداخت‌های تسویه‌نشده در این بخش نمایش داده می‌شوند.",
  },
  overdue: {
    title: "پرداخت سررسیدگذشته‌ای نداری",
    description: "پرداخت‌هایی که از تاریخ سررسید گذشته‌اند اینجا هشدار می‌دهند.",
  },
  paid: {
    title: "پرداخت تسویه‌شده‌ای نداری",
    description: "با تسویه هر پرداخت، یک هزینه واقعی ثبت و در این بخش نمایش داده می‌شود.",
  },
};

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, preferences } = await requireUser();
  const params = await searchParams;
  const rawStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const filter: FilterKey = FILTERS.some((item) => item.key === rawStatus)
    ? (rawStatus as FilterKey)
    : "all";

  const payments = await getPayments(user.id);
  const currency = preferences.currency;
  const unit = currencyLabel(currency);

  const visible =
    filter === "all"
      ? payments
      : payments.filter((payment) => payment.status === filter.toUpperCase());

  const unpaid = payments.filter((payment) => payment.status !== "PAID");
  const unpaidTotal = unpaid.reduce((acc, payment) => acc + payment.amount, 0);
  const overdueCount = payments.filter((payment) => payment.status === "OVERDUE").length;

  return (
    <div>
      <PageHeader
        title="پرداخت‌ها و بدهی‌ها"
        subtitle={
          payments.length === 0
            ? "هنوز پرداختی ثبت نکرده‌ای"
            : `${fa(unpaid.length)} پرداخت تسویه‌نشده • ${formatMoney(unpaidTotal, currency)} ${unit} در انتظار پرداخت`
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
            const isPaid = payment.status === "PAID";
            const color = isPaid
              ? "#10B981"
              : payment.status === "OVERDUE"
                ? "#F05270"
                : "#2563EB";
            return (
              <article className="card" key={payment.id}>
                <div className="spread" style={{ alignItems: "flex-start" }}>
                  <div className="row">
                    <span className="ic" style={{ ["--c" as string]: color }}>
                      <NamedIcon
                        name={payment.kind === "DEBT" ? "HandCoins" : "ReceiptText"}
                      />
                    </span>
                    <div>
                      <b>{payment.title}</b>
                      <small style={{ display: "block" }}>
                        {PAYMENT_KINDS[payment.kind].label}
                      </small>
                    </div>
                  </div>
                  <span
                    className={`pill ${
                      isPaid ? "g" : payment.status === "OVERDUE" ? "r" : "b"
                    }`}
                  >
                    {STATUS_LABEL[payment.status]}
                  </span>
                </div>

                <div className="divider" />

                <div className="spread">
                  <div>
                    <b style={{ fontSize: 20 }}>
                      {formatMoney(payment.amount, currency)}
                    </b>{" "}
                    <small>{unit}</small>
                  </div>
                  <small>{formatJalali(payment.dueDate)}</small>
                </div>

                <div className="spread" style={{ marginTop: 8 }}>
                  <small className="muted">
                    {isPaid
                      ? `تسویه شده در ${formatJalali(payment.paidAt ?? payment.dueDate)}`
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
