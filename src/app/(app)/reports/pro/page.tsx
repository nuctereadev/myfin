import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeftRight,
  HandCoins,
  PiggyBank,
  ReceiptText,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getAdvancedReports, type AdvancedReportsData } from "@/lib/pro-data";
import { fa, faPercent, formatJalali } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ReportChart } from "@/components/charts/ReportChart";
import { DonutChart } from "@/components/charts/DonutChart";
import { ProGate } from "@/components/pro/ProGate";

export const metadata: Metadata = {
  title: "گزارش پیشرفته",
};

type SearchParams = Record<string, string | string[] | undefined>;

const RANGE_TABS = [
  { key: "today", label: "امروز" },
  { key: "week", label: "این هفته" },
  { key: "month", label: "این ماه" },
  { key: "last-month", label: "ماه قبل" },
  { key: "year", label: "امسال" },
] as const;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function rangeHref(key: string): string {
  return key === "month" ? "/reports/pro" : `/reports/pro?range=${key}`;
}

function ReportBody({
  data,
  currency,
}: {
  data: AdvancedReportsData;
  currency: Currency;
}) {
  const unit = currencyLabel(currency);
  const rate = data.income > 0 ? (data.savings / data.income) * 100 : null;

  return (
    <>
      <div className="g3" style={{ marginBottom: 16 }}>
        <article className="card sc" style={{ ["--c" as string]: "#10B981" }}>
          <span className="ic">
            <TrendingUp />
          </span>
          <small>درآمد {data.range.label}</small>
          <b>{formatMoney(data.income, currency)}</b>
          <em>{unit} • فقط تراکنش‌های اثرگذار بر گزارش</em>
        </article>

        <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
          <span className="ic">
            <TrendingDown />
          </span>
          <small>هزینه {data.range.label}</small>
          <b>{formatMoney(data.expense, currency)}</b>
          <em>{unit} • شامل خریدهای پرداخت‌شده توسط دیگران</em>
        </article>

        <article
          className="card sc"
          style={{ ["--c" as string]: data.savings >= 0 ? "#14B8A6" : "#F05270" }}
        >
          <span className="ic">
            <PiggyBank />
          </span>
          <small>پس‌انداز {data.range.label}</small>
          <b className={data.savings < 0 ? "neg" : undefined}>
            {formatMoney(data.savings, currency)}
          </b>
          <em>{rate === null ? unit : `نرخ پس‌انداز ${faPercent(rate)}`}</em>
        </article>

        <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
          <span className="ic">
            <ArrowLeftRight />
          </span>
          <small>جریان نقدی</small>
          <b className={data.cashFlow < 0 ? "neg" : undefined}>
            {formatMoney(data.cashFlow, currency)}
          </b>
          <em>{unit} • تغییر واقعی نقدینگی</em>
        </article>

        <article className="card sc" style={{ ["--c" as string]: "#F59E0B" }}>
          <span className="ic">
            <ReceiptText />
          </span>
          <small>خرید پرداخت‌شده توسط دیگران</small>
          <b>{formatMoney(data.thirdPartyExpenses, currency)}</b>
          <em>{unit} • هزینه ثبت شده بدون کاهش نقدینگی</em>
        </article>

        <article className="card sc" style={{ ["--c" as string]: "#6D5EF0" }}>
          <span className="ic">
            <HandCoins />
          </span>
          <small>وضعیت بدهی و طلب</small>
          <b>
            {formatMoney(data.receivables, currency)} / {formatMoney(data.payables, currency)}
          </b>
          <em>طلب / بدهی باقی‌مانده • {unit}</em>
        </article>
      </div>

      <div style={{ marginBottom: 16 }}>
        <ReportChart series={data.series} currency={currency} />
      </div>

      <div className="charts" style={{ marginBottom: 16 }}>
        <DonutChart
          slices={data.categories}
          total={data.expense}
          currency={currency}
          title={`ترکیب هزینه‌های ${data.range.label}`}
          emptyDescription="در این بازه هزینه‌ای ثبت نشده است."
        />

        <article className="card">
          <h3>خلاصه بدهی و طلب در بازه</h3>
          <div className="gm">
            <span>بدهی جدید ثبت‌شده</span>
            <span>{formatMoney(data.debtCreated, currency)} {unit}</span>
          </div>
          <div className="gm">
            <span>بازپرداخت بدهی</span>
            <span>{formatMoney(data.debtPayments, currency)} {unit}</span>
          </div>
          <div className="gm">
            <span>طلب جدید ثبت‌شده</span>
            <span>{formatMoney(data.receivableCreated, currency)} {unit}</span>
          </div>
          <div className="gm">
            <span>وصول طلب</span>
            <span>{formatMoney(data.receivableCollected, currency)} {unit}</span>
          </div>
          <div className="divider" />
          <div className="gm">
            <span>طلب باقی‌مانده</span>
            <span className="pos">{formatMoney(data.receivables, currency)} {unit}</span>
          </div>
          <div className="gm">
            <span>بدهی باقی‌مانده</span>
            <span className="neg">{formatMoney(data.payables, currency)} {unit}</span>
          </div>
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 2, marginTop: 10 }}>
            بازپرداخت بدهی و وصول طلب جریان نقدی هستند، اما در درآمد و هزینه گزارش
            دوباره‌شماری نمی‌شوند.
          </p>
        </article>
      </div>

      <div className="charts" style={{ marginBottom: 16 }}>
        <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
          <div className="ch-h" style={{ padding: "16px 16px 0" }}>
            <h3>خریدهای پرداخت‌شده توسط دیگران</h3>
            <span className="pill n">{fa(data.thirdPartyList.length)} مورد</span>
          </div>
          {data.thirdPartyList.length === 0 ? (
            <div className="empty" style={{ padding: 28 }}>
              در این بازه خریدی با پول شخص دیگر یا قرضی ثبت نشده است.
            </div>
          ) : (
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>عنوان</th>
                    <th>طرف حساب</th>
                    <th>تاریخ</th>
                    <th>مبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {data.thirdPartyList.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <b>{item.title}</b>
                      </td>
                      <td>{item.personName ?? "—"}</td>
                      <td className="muted">{formatJalali(item.date)}</td>
                      <td>
                        <b>{formatMoney(item.amount, currency)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
          <div className="ch-h" style={{ padding: "16px 16px 0" }}>
            <h3>موجودی کیف پول‌ها</h3>
            <Link className="lnk" href="/wallets">
              مدیریت کیف پول‌ها
            </Link>
          </div>
          {data.walletBalances.length === 0 ? (
            <div className="empty" style={{ padding: 28 }}>
              هنوز کیف پولی ساخته نشده است.
            </div>
          ) : (
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>کیف پول</th>
                    <th>موجودی</th>
                    <th>تراکنش</th>
                  </tr>
                </thead>
                <tbody>
                  {data.walletBalances.map((wallet) => (
                    <tr key={wallet.id}>
                      <td>
                        <b>{wallet.name}</b>
                        {wallet.archivedAt ? <span className="pill n">بایگانی</span> : null}
                      </td>
                      <td>{formatMoney(wallet.balance, currency)}</td>
                      <td>{fa(wallet.transactionCount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
        <div className="ch-h" style={{ padding: "16px 16px 0" }}>
          <h3>روند ارزش خالص در ۱۲ ماه اخیر</h3>
        </div>
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th>ماه</th>
                <th>نقدینگی</th>
                <th>طلب</th>
                <th>بدهی</th>
                <th>ارزش خالص</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((point) => (
                <tr key={point.key}>
                  <td>
                    <b>{point.label}</b>
                  </td>
                  <td>{formatMoney(point.cash, currency)}</td>
                  <td className="pos">{formatMoney(point.receivables, currency)}</td>
                  <td className="neg">{formatMoney(point.payables, currency)}</td>
                  <td>
                    <b className={point.netWorth < 0 ? "neg" : undefined}>
                      {formatMoney(point.netWorth, currency)}
                    </b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export default async function ProReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const params = await searchParams;
  const rangeKey = first(params.range);
  const from = first(params.from) || undefined;
  const to = first(params.to) || undefined;

  const data = entitlements.advancedReports
    ? await getAdvancedReports(user.id, { range: rangeKey || "month", from, to })
    : null;

  return (
    <div>
      <PageHeader
        title="گزارش پیشرفته"
        subtitle="تحلیل دوره‌ای، جریان نقدی، خریدهای شخص دیگر و روند ارزش خالص"
        actions={
          <Link className="btn ghost" href="/reports">
            گزارش ساده
          </Link>
        }
      />

      <ProGate
        enabled={entitlements.advancedReports}
        title="گزارش پیشرفته فقط با اشتراک حرفه‌ای است"
        description="با MyFin Pro گزارش‌های دوره‌ای، جریان نقدی واقعی، خریدهای پرداخت‌شده توسط دیگران و روند ارزش خالص را ببینید."
      >
        {data ? (
          <>
            <div className="spread" style={{ marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {RANGE_TABS.map((tab) => (
                  <Link
                    key={tab.key}
                    className={`pill ${data.range.key === tab.key ? "b" : "n"}`}
                    href={rangeHref(tab.key)}
                  >
                    {tab.label}
                  </Link>
                ))}
                <Link
                  className={`pill ${data.range.key === "custom" ? "b" : "n"}`}
                  href="/reports/pro?range=custom"
                >
                  بازه سفارشی
                </Link>
              </div>

              <form
                className="row"
                style={{ gap: 8, flexWrap: "wrap", alignItems: "end" }}
                method="get"
              >
                <input type="hidden" name="range" value="custom" />
                <label className="fld" style={{ minWidth: 150 }}>
                  <span>از تاریخ (میلادی)</span>
                  <input type="date" name="from" defaultValue={from ?? ""} />
                </label>
                <label className="fld" style={{ minWidth: 150 }}>
                  <span>تا تاریخ (میلادی)</span>
                  <input type="date" name="to" defaultValue={to ?? ""} />
                </label>
                <button className="btn ghost sm" type="submit">
                  اعمال بازه
                </button>
              </form>
            </div>

            {data.expense === 0 && data.income === 0 && data.thirdPartyList.length === 0 ? (
              <div className="card flat" style={{ marginBottom: 16 }}>
                <EmptyState
                  icon="BarChart3"
                  title={`در ${data.range.label} تراکنشی ثبت نشده است`}
                  description="بازه دیگری را انتخاب کنید یا تراکنش جدیدی ثبت کنید تا تحلیل این دوره ساخته شود."
                />
              </div>
            ) : null}

            <ReportBody data={data} currency={preferences.currency} />
          </>
        ) : null}
      </ProGate>
    </div>
  );
}
