import type { Metadata } from "next";
import Link from "next/link";
import {
  ChevronLeft,
  Crown,
  DatabaseBackup,
  FileJson,
  FileSpreadsheet,
  PiggyBank,
  TrendingUp,
  Wallet,
} from "lucide-react";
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

  // Backup and CSV live in the page body as a single panel: the header keeps
  // only the advanced-report link, which shortens the mobile action row.
  const exportPanel = !entitlements.exports ? (
    <article className="card export-card">
      <div className="export-head">
        <span className="export-ic">
          <Crown />
        </span>
        <div>
          <h3>پشتیبان و خروجی</h3>
          <p>یک نسخهٔ امن از داده‌هایت داشته باش.</p>
        </div>
      </div>
      <p className="export-note">
        پشتیبان‌گیری JSON و خروجی CSV بخشی از اشتراک حرفه‌ای است.
      </p>
      <Link className="btn ghost export-cta" href="/billing">
        ارتقا به حرفه‌ای
        <ChevronLeft />
      </Link>
    </article>
  ) : exportsVisible ? (
    <article className="card export-card">
      <div className="export-head">
        <span className="export-ic">
          <DatabaseBackup />
        </span>
        <div>
          <h3>پشتیبان و خروجی</h3>
          <p>داده‌هایت را همراه خودت ببر.</p>
        </div>
      </div>
      <div className="export-list">
        <a className="export-row" href="/api/backup">
          <span className="export-row-ic">
            <FileJson />
          </span>
          <span className="export-text">
            <b>پشتیبان JSON</b>
            <small>تراکنش‌ها، بودجه‌ها و اهداف در یک فایل</small>
          </span>
          <ChevronLeft className="export-arrow" />
        </a>
        <a className="export-row" href="/api/export">
          <span className="export-row-ic">
            <FileSpreadsheet />
          </span>
          <span className="export-text">
            <b>خروجی CSV</b>
            <small>برای باز کردن در اکسل یا گوگل‌شیت</small>
          </span>
          <ChevronLeft className="export-arrow" />
        </a>
      </div>
    </article>
  ) : null;

  return (
    <div>
      <PageHeader
        title="گزارش‌ها"
        subtitle={`تحلیل ${data.monthLabel} و ۱۲ ماه اخیر`}
        actions={
          entitlements.advancedReports ? (
            <Link className="btn ghost" href="/reports/pro">
              گزارش پیشرفته
            </Link>
          ) : undefined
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

          <div className={exportPanel ? "charts" : undefined}>
            <DonutChart
              slices={data.categories}
              total={data.expense}
              currency={currency}
              title="ترکیب هزینه‌های این ماه"
              emptyDescription="برای این ماه هزینه‌ای ثبت نکرده‌ای."
            />
            {exportPanel}
          </div>
        </>
      )}
    </div>
  );
}
