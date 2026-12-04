import type { Metadata } from "next";
import Link from "next/link";
import { PiggyBank, TrendingUp, Wallet } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getReports } from "@/lib/data";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import { faPercent } from "@/lib/format";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { savingsRate } from "@/lib/finance";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { ReportChart } from "@/components/charts/ReportChart";
import { DonutChart } from "@/components/charts/DonutChart";

export const metadata: Metadata = {
  title: "گزارش‌ها",
};

function Change({
  value,
  goodWhenPositive = true,
}: {
  value: number | null;
  goodWhenPositive?: boolean;
}) {
  if (value === null) {
    return <span className="pill n">ماه قبل داده‌ای نداشته</span>;
  }
  const positive = value >= 0;
  const good = goodWhenPositive ? positive : !positive;
  return (
    <span className={`pill ${good ? "g" : "r"}`}>
      {positive ? "+" : "−"}
      {faPercent(Math.abs(value))} نسبت به ماه قبل
    </span>
  );
}

export default async function ReportsPage() {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const features = await getEnabledFeatureKeys(user.id);
  const data = await getReports(user.id, entitlements.historyMonths);
  const currency = preferences.currency;
  const unit = currencyLabel(currency);
  const rate = savingsRate(data.income, data.expense);
  // Exports are a Pro entitlement; the "خروجی و پشتیبان‌گیری" toggle only
  // controls whether the buttons are visible in the panel.
  const exportsVisible = entitlements.exports && features.exports !== false;

  return (
    <div>
      <PageHeader
        title="گزارش‌ها"
        subtitle={`تحلیل ماه ${data.monthLabel} و مقایسه ۱۲ ماه اخیر`}
        actions={
          <div className="budget-page-actions">
            {entitlements.advancedReports ? (
              <Link className="btn ghost" href="/reports/pro">
                گزارش پیشرفته
              </Link>
            ) : null}
            {entitlements.exports ? (
              exportsVisible ? (
                <>
                  <a className="btn ghost" href="/api/backup">
                    پشتیبان‌گیری (JSON)
                  </a>
                  <a className="btn ghost" href="/api/export">
                    خروجی CSV
                  </a>
                </>
              ) : null
            ) : (
              <a className="btn ghost" href="/billing">
                خروجی CSV (حرفه‌ای)
              </a>
            )}
          </div>
        }
      />

      {!data.hasData ? (
        <div className="card flat">
          <EmptyState
            icon="BarChart3"
            title="گزارش‌ها منتظر اولین تراکنش‌اند"
            description="به‌محض ثبت درآمد و هزینه، تحلیل ماهانه، مقایسه با ماه قبل و ترکیب دسته‌ها در همین صفحه ساخته می‌شود."
            action={
              <OpenModalButton state={{ kind: "transaction" }}>
                ثبت اولین تراکنش
              </OpenModalButton>
            }
          />
        </div>
      ) : (
        <>
          <div className="g3" style={{ marginBottom: 16 }}>
            <article className="card sc" style={{ ["--c" as string]: "#10B981" }}>
              <span className="ic">
                <TrendingUp />
              </span>
              <small>درآمد {data.monthLabel}</small>
              <b>{formatMoney(data.income, currency)}</b>
              <em>{unit}</em>
              <div style={{ gridColumn: "1 / -1", marginTop: 10 }}>
                <Change value={data.incomeChange} />
              </div>
            </article>

            <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
              <span className="ic">
                <Wallet />
              </span>
              <small>هزینه {data.monthLabel}</small>
              <b>{formatMoney(data.expense, currency)}</b>
              <em>{unit}</em>
              <div style={{ gridColumn: "1 / -1", marginTop: 10 }}>
                <Change value={data.expenseChange} goodWhenPositive={false} />
              </div>
            </article>

            <article
              className="card sc"
              style={{ ["--c" as string]: data.savings >= 0 ? "#14B8A6" : "#F05270" }}
            >
              <span className="ic">
                <PiggyBank />
              </span>
              <small>پس‌انداز {data.monthLabel}</small>
              <b className={data.savings < 0 ? "neg" : undefined}>
                {formatMoney(data.savings, currency)}
              </b>
              <em>
                {rate === null ? unit : `نرخ پس‌انداز ${faPercent(rate)}`}
              </em>
              <div style={{ gridColumn: "1 / -1", marginTop: 10 }}>
                <Change value={data.savingsChange} />
              </div>
            </article>
          </div>

          <div style={{ marginBottom: 16 }}>
            <ReportChart series={data.series} currency={currency} />
          </div>

          <div className="charts">
            <DonutChart
              slices={data.categories}
              total={data.expense}
              currency={currency}
              title="ترکیب هزینه‌های این ماه"
              emptyDescription="برای این ماه هزینه‌ای ثبت نکرده‌ای."
            />
            <article className="card">
              <h3>جمع‌بندی</h3>
              <div className="gm">
                <span>درآمد</span>
                <span>{formatMoney(data.income, currency)} {unit}</span>
              </div>
              <div className="gm">
                <span>هزینه</span>
                <span>{formatMoney(data.expense, currency)} {unit}</span>
              </div>
              <div className="gm">
                <span>پس‌انداز</span>
                <span className={data.savings < 0 ? "neg" : "pos"}>
                  {formatMoney(data.savings, currency)} {unit}
                </span>
              </div>
              <div className="divider" />
              <p className="muted" style={{ fontSize: 12.5, lineHeight: 2 }}>
                درصدها فقط زمانی نمایش داده می‌شوند که ماه قبل داده واقعی ثبت شده
                باشد؛ هیچ عدد یا روند ساختگی محاسبه نمی‌شود.
              </p>
            </article>
          </div>
        </>
      )}
    </div>
  );
}
