"use client";

import Link from "next/link";
import { ArrowLeftRight, Plus, Sparkles } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { BudgetsData } from "@/lib/types";
import { fa, faPercent } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { clampPercent } from "@/lib/finance";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { NamedIcon } from "@/components/ui/Icon";
import { BudgetActions } from "@/components/budgets/BudgetActions";

export function BudgetsView({
  initialData,
  initialCurrency,
}: {
  initialData?: BudgetsData;
  initialCurrency?: Currency;
} = {}) {
  const { data: state, error, loading } = useAdapterQuery(
    initialData && initialCurrency
      ? { data: initialData, currency: initialCurrency }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [data, settings] = await Promise.all([
        store.budgets.list(),
        store.settings.getSettings(),
      ]);
      return {
        data: data as BudgetsData,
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

  const { data, currency } = state;
  const unit = currencyLabel(currency);
  const overallPercent =
    data.totalAllocated > 0 ? (data.totalSpent / data.totalAllocated) * 100 : 0;

  return (
    <div className="budget-page">
      <PageHeader
        title="بودجه‌بندی پاکتی"
        subtitle={`${data.monthLabel} — ${fa(data.rows.length)} پاکت فعال`}
        actions={
          <div className="budget-page-actions">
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

      <div className="g3 budget-wallet">
        <article className="card">
          <small className="muted">موجودی کل</small>
          <b className="big budget-wallet-value">
            {formatMoney(data.balance, currency)}
          </b>
          <small className="muted">{unit}</small>
        </article>
        <article className="card">
          <small className="muted">تخصیص‌یافته به پاکت‌ها</small>
          <b className="big budget-wallet-value">
            {formatMoney(data.totalAllocated, currency)}
          </b>
          <small className="muted">
            {fa(data.rows.length)} پاکت + {formatMoney(data.goalCommitted, currency)}{" "}
            پس‌انداز هدف
          </small>
        </article>
        <article className="card">
          <small className="muted">موجودی آزاد</small>
          <b className={`big budget-wallet-value ${data.available < 0 ? "neg" : ""}`}>
            {formatMoney(data.available, currency)}
          </b>
          <small className="muted">{unit} قابل تخصیص</small>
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
          <article className="card budget-summary">
            <div className="budget-summary-head">
              <h3>مصرف کل پاکت‌ها</h3>
              <Link className="budget-transfer-link" href="#budget-list">
                <ArrowLeftRight size={14} aria-hidden="true" />
                <span>انتقال بین پاکت‌ها</span>
              </Link>
            </div>

            <div className="budget-summary-values">
              <b>{formatMoney(data.totalSpent, currency)}</b>
              <span className="muted">
                از {formatMoney(data.totalAllocated, currency)} {unit}
              </span>
            </div>

            <div
              className="bar budget-summary-bar"
              style={{
                ["--bc" as string]: overallPercent > 100 ? "#F05270" : "var(--p)",
              }}
            >
              <i style={{ ["--w" as string]: `${clampPercent(overallPercent)}%` }} />
            </div>

            <div className="budget-summary-meta">
              <small className="muted">مصرف‌شده: {faPercent(overallPercent)}</small>
              <small className={data.totalRemaining < 0 ? "neg" : "pos"}>
                {data.totalRemaining < 0 ? "کمبود: " : "باقی‌مانده پاکت‌ها: "}
                {formatMoney(Math.abs(data.totalRemaining), currency)} {unit}
              </small>
            </div>

            {data.overspent > 0 || data.warning > 0 ? (
              <div className="alert budget-summary-alert">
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
                <article className="card flat env-card" key={budget.id}>
                  <header className="env-head">
                    <div className="env-title">
                      <span
                        className="ic"
                        style={{ ["--c" as string]: budget.color }}
                      >
                        <NamedIcon name={budget.icon || "PieChart"} />
                      </span>
                      <div className="env-title-text">
                        <b>{budget.label}</b>
                        <small className="muted">
                          {budget.limit > 0
                            ? `سقف هشدار ${formatMoney(budget.limit, currency)} ${unit}`
                            : "بدون سقف هشدار"}
                        </small>
                      </div>
                    </div>
                    <BudgetActions budget={budget} siblings={data.rows} />
                  </header>

                  <div className="env-progress">
                    <div
                      className="bar"
                      style={{
                        ["--bc" as string]: over
                          ? "#F05270"
                          : warn
                            ? "#F5A524"
                            : budget.color,
                      }}
                    >
                      <i
                        style={{ ["--w" as string]: `${clampPercent(budget.percent)}%` }}
                      />
                    </div>
                    <div className="env-progress-row">
                      <small className="muted">مصرف این دوره</small>
                      <span className={`pill ${over ? "r" : warn ? "n" : "b"}`}>
                        {faPercent(budget.percent)}
                      </span>
                    </div>
                  </div>

                  <div className="env-amounts">
                    <div className="env-amount">
                      <small>تخصیص‌یافته</small>
                      <b>
                        <span className="env-value">
                          {formatMoney(budget.allocated, currency)}
                        </span>
                        <span className="env-unit">{unit}</span>
                      </b>
                    </div>
                    <div className="env-amount">
                      <small>هزینه‌شده</small>
                      <b>
                        <span className="env-value">
                          {formatMoney(budget.spent, currency)}
                        </span>
                        <span className="env-unit">{unit}</span>
                      </b>
                    </div>
                    <div className="env-amount">
                      <small>{over ? "کمبود" : "باقی‌مانده"}</small>
                      <b className={over ? "neg" : "pos"}>
                        <span className="env-value">
                          {formatMoney(Math.abs(budget.remaining), currency)}
                        </span>
                        <span className="env-unit">{unit}</span>
                      </b>
                    </div>
                  </div>

                  {budget.rollover || budget.isRecurring ? (
                    <div className="env-flags">
                      {budget.rollover ? (
                        <span className="pill n">انتقال باقی‌مانده</span>
                      ) : null}
                      {budget.isRecurring ? (
                        <span className="pill n">تکرار خودکار</span>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </>
      )}

      <div className="card flat budget-explainer">
        <h3>چرا تخصیص بودجه هزینه نیست؟</h3>
        <p className="muted">
          وقتی ۱٬۰۰۰٬۰۰۰ تومان در پاکت اینترنت می‌گذاری، موجودی آزادت کم می‌شود اما
          هزینه‌ای ثبت نمی‌شود. فقط زمانی که از پاکت خرج کنی، موجودی کل و باقی‌مانده
          پاکت هر دو یک‌بار کم می‌شوند. انتقال بین پاکت‌ها هم نه درآمد است نه هزینه.
        </p>
      </div>
    </div>
  );
}
