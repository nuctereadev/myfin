import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, Plus, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getBudgets } from "@/lib/data";
import { fa, faPercent } from "@/lib/format";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { clampPercent } from "@/lib/finance";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { NamedIcon } from "@/components/ui/Icon";
import { BudgetActions } from "@/components/budgets/BudgetActions";

export const metadata: Metadata = {
  title: "بودجه‌بندی",
};

export default async function BudgetsPage() {
  const { user, preferences } = await requireUser();
  const data = await getBudgets(user.id);
  const currency = preferences.currency;
  const unit = currencyLabel(currency);
  const overallPercent =
    data.totalAllocated > 0 ? (data.totalSpent / data.totalAllocated) * 100 : 0;

  return (
    <div>
      <PageHeader
        title="بودجه‌بندی پاکتی"
        subtitle={`${data.monthLabel} — ${fa(data.rows.length)} پاکت فعال`}
        actions={
          <div className="row" style={{ gap: 8 }}>
            <OpenModalButton state={{ kind: "category" }} className="btn ghost">
              <Sparkles />
              دسته سفارشی
            </OpenModalButton>
            <OpenModalButton state={{ kind: "budget" }}>
              <Plus />
              پاکت جدید
            </OpenModalButton>
          </div>
        }
      />

      <div className="g3" style={{ marginBottom: 16 }}>
        <article className="card">
          <small className="muted">موجودی کل</small>
          <b className="big" style={{ display: "block", marginTop: 8 }}>
            {formatMoney(data.balance, currency)}
          </b>
          <small>{unit}</small>
        </article>
        <article className="card">
          <small className="muted">تخصیص‌یافته به پاکت‌ها</small>
          <b className="big" style={{ display: "block", marginTop: 8 }}>
            {formatMoney(data.totalAllocated, currency)}
          </b>
          <small>
            {data.rows.length} پاکت + {formatMoney(data.goalCommitted, currency)}{" "}
            پس‌انداز هدف
          </small>
        </article>
        <article className="card">
          <small className="muted">موجودی آزاد</small>
          <b
            className={`big ${data.available < 0 ? "neg" : ""}`}
            style={{ display: "block", marginTop: 8 }}
          >
            {formatMoney(data.available, currency)}
          </b>
          <small>{unit} قابل تخصیص</small>
        </article>
      </div>

      {data.rows.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="PieChart"
            title="هنوز پاکتی نساخته‌ای"
            description="پول موجودی را داخل پاکت‌ها تقسیم کن؛ تخصیص بودجه هزینه نیست و فقط موجودی آزاد را کم می‌کند."
            action={
              <OpenModalButton state={{ kind: "budget" }}>
                <Plus />
                ساخت اولین پاکت
              </OpenModalButton>
            }
          />
        </div>
      ) : (
        <>
          <article className="card" style={{ marginBottom: 16 }}>
            <div className="spread">
              <h3>مصرف کل پاکت‌ها</h3>
              <Link href="#budget-list" className="pill n">
                <ArrowLeftRight size={13} />
                انتقال بین پاکت‌ها
              </Link>
            </div>
            <div className="gm" style={{ marginTop: 14 }}>
              <span>{formatMoney(data.totalSpent, currency)}</span>
              <span className="muted">
                از {formatMoney(data.totalAllocated, currency)} {unit}
              </span>
            </div>
            <div
              className="bar"
              style={{
                marginTop: 10,
                ["--bc" as string]: overallPercent > 100 ? "#F05270" : "#2563EB",
              }}
            >
              <i style={{ ["--w" as string]: `${clampPercent(overallPercent)}%` }} />
            </div>
            <div className="spread" style={{ marginTop: 10 }}>
              <small>مصرف‌شده: {faPercent(overallPercent)}</small>
              <small className={data.totalRemaining < 0 ? "neg" : "pos"}>
                {data.totalRemaining < 0 ? "کمبود: " : "باقی‌مانده پاکت‌ها: "}
                {formatMoney(Math.abs(data.totalRemaining), currency)} {unit}
              </small>
            </div>
            {data.overspent > 0 || data.warning > 0 ? (
              <div className="alert" style={{ marginTop: 12 }}>
                <span>
                  {data.overspent > 0
                    ? `${fa(data.overspent)} پاکت از بودجه عبور کرده`
                    : ""}
                  {data.overspent > 0 && data.warning > 0 ? " و " : ""}
                  {data.warning > 0
                    ? `${fa(data.warning)} پاکت به مرز هشدار رسیده`
                    : ""}
                  .
                </span>
              </div>
            ) : null}
          </article>

          <div className="grid-fill" id="budget-list">
            {data.rows.map((budget) => {
              const over = budget.remaining < 0;
              const warn = !over && budget.percent >= 80;
              return (
                <article className="card flat" key={budget.id} style={{ padding: 16 }}>
                  <div className="spread">
                    <div className="c">
                      <span className="ic" style={{ ["--c" as string]: budget.color }}>
                        <NamedIcon name={budget.icon || "PieChart"} />
                      </span>
                      <div>
                        <b>{budget.label}</b>
                        <small>
                          تخصیص {formatMoney(budget.allocated, currency)} {unit}
                        </small>
                      </div>
                    </div>
                    <BudgetActions budget={budget} siblings={data.rows} />
                  </div>

                  <div
                    className="bar"
                    style={{
                      marginTop: 12,
                      ["--bc" as string]: over
                        ? "#F05270"
                        : warn
                          ? "#F5A524"
                          : budget.color,
                    }}
                  >
                    <i style={{ ["--w" as string]: `${clampPercent(budget.percent)}%` }} />
                  </div>

                  <div className="spread" style={{ marginTop: 8 }}>
                    <small>
                      هزینه {formatMoney(budget.spent, currency)} {unit}
                    </small>
                    <span className={`pill ${over ? "r" : "n"}`}>
                      {faPercent(budget.percent)}
                    </span>
                  </div>
                  <div className="spread" style={{ marginTop: 6 }}>
                    <small className={over ? "neg" : "pos"}>
                      {over ? "کمبود: " : "باقی‌مانده: "}
                      {formatMoney(Math.abs(budget.remaining), currency)} {unit}
                    </small>
                    {budget.rollover ? <span className="pill n">انتقال باقی‌مانده</span> : null}
                  </div>
                  {budget.isRecurring ? (
                    <small className="muted">تکرار خودکار در دوره بعد</small>
                  ) : null}
                </article>
              );
            })}
          </div>
        </>
      )}

      <div className="card flat" style={{ marginTop: 16 }}>
        <h3>چرا تخصیص بودجه هزینه نیست؟</h3>
        <p className="muted" style={{ fontSize: 12.5, lineHeight: 2, marginTop: 6 }}>
          وقتی ۱٬۰۰۰٬۰۰۰ تومان در پاکت اینترنت می‌گذاری، موجودی آزادت کم می‌شود اما
          هزینه‌ای ثبت نمی‌شود. فقط زمانی که از پاکت خرج کنی، موجودی کل و باقی‌مانده
          پاکت هر دو یک‌بار کم می‌شوند. انتقال بین پاکت‌ها هم نه درآمد است نه هزینه.
        </p>
      </div>
    </div>
  );
}
