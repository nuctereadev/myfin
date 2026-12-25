"use client";

import { useState } from "react";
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
import { useDataAdapter } from "@/lib/adapter/context";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import { useToast } from "@/components/providers/ToastProvider";
import type { ReportsData } from "@/lib/types";
import type { Entitlements } from "@/lib/plan-defs";
import { faPercent } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { savingsRate } from "@/lib/finance";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { ReportChart } from "@/components/charts/ReportChart";
import { DonutChart } from "@/components/charts/DonutChart";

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

function csvCell(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportsView({
  initialData,
  initialEntitlements,
  initialFeatures,
  initialCurrency,
}: {
  initialData?: ReportsData;
  initialEntitlements?: Entitlements;
  initialFeatures?: Record<string, boolean>;
  initialCurrency?: Currency;
} = {}) {
  const adapter = useDataAdapter();
  const { toast } = useToast();
  const [exporting, setExporting] = useState<"json" | "csv" | null>(null);

  const { data: state, error, loading } = useAdapterQuery(
    initialData && initialEntitlements && initialFeatures && initialCurrency
      ? {
          data: initialData,
          entitlements: initialEntitlements,
          features: initialFeatures,
          currency: initialCurrency,
        }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [entitlements, featurePrefs, settings] = await Promise.all([
        store.getEntitlements(),
        store.settings.getFeaturePreferences(),
        store.settings.getSettings(),
      ]);
      const data = await store.dashboardReports.getReports(
        entitlements.historyMonths,
      );
      return {
        data,
        entitlements,
        features: featurePrefs.enabled as Record<string, boolean>,
        currency: settings.currency,
      };
    },
    [],
  );

  async function handleLocalJsonExport() {
    setExporting("json");
    try {
      const store = await getLocalClientStore();
      const backup = await store.exportJsonBackup();
      const json = JSON.stringify(
        backup,
        (_key, item) => (typeof item === "bigint" ? item.toString() : item),
        2,
      );
      const day = new Date().toISOString().slice(0, 10);
      triggerDownload(
        `myfin-backup-${day}.json`,
        json,
        "application/json; charset=utf-8",
      );
      toast("فایل پشتیبان JSON آماده شد");
    } catch {
      toast("تهیه خروجی JSON با خطا روبه‌رو شد", "error");
    } finally {
      setExporting(null);
    }
  }

  async function handleLocalCsvExport() {
    setExporting("csv");
    try {
      const store = await getLocalClientStore();
      const first = await store.transactions.list({ range: "all", page: 1 });
      const rows = [...first.rows];
      for (let page = 2; page <= first.pageCount && page <= 250; page++) {
        const next = await store.transactions.list({ range: "all", page });
        rows.push(...next.rows);
      }
      const header = ["date", "title", "type", "category", "amount", "note"];
      const lines = [header.join(",")];
      for (const row of rows) {
        lines.push(
          [
            csvCell(row.date.slice(0, 10)),
            csvCell(row.title),
            csvCell(row.type),
            csvCell(row.category),
            csvCell(row.amount),
            csvCell(row.note),
          ].join(","),
        );
      }
      const csv = `\uFEFF${lines.join("\r\n")}`;
      const day = new Date().toISOString().slice(0, 10);
      triggerDownload(
        `myfin-transactions-${day}.csv`,
        csv,
        "text/csv; charset=utf-8",
      );
      toast("خروجی CSV آماده شد");
    } catch {
      toast("تهیه خروجی CSV با خطا روبه‌رو شد", "error");
    } finally {
      setExporting(null);
    }
  }

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  const { data, entitlements, features, currency } = state;
  const unit = currencyLabel(currency);
  const rate = savingsRate(data.income, data.expense);
  const exportsVisible = entitlements.exports && features.exports !== false;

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
        {adapter.exportEndpoints ? (
          <>
            <a className="export-row" href={adapter.exportEndpoints.backupUrl}>
              <span className="export-row-ic">
                <FileJson />
              </span>
              <span className="export-text">
                <b>پشتیبان JSON</b>
                <small>تراکنش‌ها، بودجه‌ها و اهداف در یک فایل</small>
              </span>
              <ChevronLeft className="export-arrow" />
            </a>
            <a className="export-row" href={adapter.exportEndpoints.exportUrl}>
              <span className="export-row-ic">
                <FileSpreadsheet />
              </span>
              <span className="export-text">
                <b>خروجی CSV</b>
                <small>برای باز کردن در اکسل یا گوگل‌شیت</small>
              </span>
              <ChevronLeft className="export-arrow" />
            </a>
          </>
        ) : (
          <>
            <button
              type="button"
              className="export-row"
              disabled={exporting !== null}
              onClick={handleLocalJsonExport}
            >
              <span className="export-row-ic">
                <FileJson />
              </span>
              <span className="export-text">
                <b>پشتیبان JSON</b>
                <small>تراکنش‌ها، بودجه‌ها و اهداف در یک فایل</small>
              </span>
              <ChevronLeft className="export-arrow" />
            </button>
            <button
              type="button"
              className="export-row"
              disabled={exporting !== null}
              onClick={handleLocalCsvExport}
            >
              <span className="export-row-ic">
                <FileSpreadsheet />
              </span>
              <span className="export-text">
                <b>خروجی CSV</b>
                <small>برای باز کردن در اکسل یا گوگل‌شیت</small>
              </span>
              <ChevronLeft className="export-arrow" />
            </button>
          </>
        )}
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
              style={{
                ["--c" as string]: data.savings >= 0 ? "#14B8A6" : "#F05270",
              }}
            >
              <span className="ic">
                <PiggyBank />
              </span>
              <small>پس‌انداز {data.monthLabel}</small>
              <b className={data.savings < 0 ? "neg" : undefined}>
                {formatMoney(data.savings, currency)}
              </b>
              <em>{rate === null ? unit : `نرخ پس‌انداز ${faPercent(rate)}`}</em>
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
