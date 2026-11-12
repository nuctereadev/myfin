import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getInvestments } from "@/lib/data";
import { fa, faPercent, formatJalali } from "@/lib/format";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { investmentMeta } from "@/lib/constants";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { NamedIcon } from "@/components/ui/Icon";
import { DonutChart } from "@/components/charts/DonutChart";
import { InvestmentActions } from "@/components/investments/InvestmentActions";

export const metadata: Metadata = {
  title: "سرمایه‌گذاری",
};

export default async function InvestmentsPage() {
  const { user, preferences } = await requireUser();
  const data = await getInvestments(user.id);
  const currency = preferences.currency;
  const unit = currencyLabel(currency);
  const profitPositive = data.totalProfit >= 0;

  return (
    <div>
      <PageHeader
        title="سرمایه‌گذاری"
        subtitle={
          data.investments.length === 0
            ? "هنوز سرمایه‌گذاری ثبت نکرده‌ای"
            : `${fa(data.investments.length)} دارایی ثبت شده است`
        }
        actions={
          <OpenModalButton state={{ kind: "investment" }}>
            <Plus />
            ثبت سرمایه‌گذاری
          </OpenModalButton>
        }
      />

      {data.investments.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="TrendingUp"
            title="دارایی‌هایت را اینجا ثبت کن"
            description="طلا، سهام، ارز دیجیتال یا سپرده؛ مبلغ سرمایه‌گذاری و ارزش فعلی را وارد کن تا سود یا زیان واقعی محاسبه شود."
            action={
              <OpenModalButton state={{ kind: "investment" }}>
                <Plus />
                ثبت اولین سرمایه‌گذاری
              </OpenModalButton>
            }
          />
        </div>
      ) : (
        <>
          <div className="g3" style={{ marginBottom: 16 }}>
            <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
              <span className="ic">
                <NamedIcon name="Wallet" />
              </span>
              <small>سرمایه‌گذاری‌شده</small>
              <b>{formatMoney(data.totalInvested, currency)}</b>
              <em>{unit}</em>
            </article>
            <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
              <span className="ic">
                <NamedIcon name="LineChart" />
              </span>
              <small>ارزش فعلی</small>
              <b>{formatMoney(data.totalValue, currency)}</b>
              <em>{unit}</em>
            </article>
            <article
              className="card sc"
              style={{ ["--c" as string]: profitPositive ? "#10B981" : "#F05270" }}
            >
              <span className="ic">
                <NamedIcon name={profitPositive ? "TrendingUp" : "TrendingDown"} />
              </span>
              <small>سود / زیان</small>
              <b className={profitPositive ? "pos" : "neg"}>
                {profitPositive ? "+" : "−"}
                {formatMoney(Math.abs(data.totalProfit), currency)}
              </b>
              <em>
                {data.totalProfitPercent === null
                  ? unit
                  : `${faPercent(Math.abs(data.totalProfitPercent))} ${profitPositive ? "سود" : "زیان"}`}
              </em>
            </article>
          </div>

          <div className="charts">
            <article className="card flat">
              <div className="ch-h">
                <h3>دارایی‌ها</h3>
              </div>
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>دارایی</th>
                      <th>نوع</th>
                      <th>سرمایه‌گذاری</th>
                      <th>ارزش فعلی</th>
                      <th>سود / زیان</th>
                      <th aria-label="عملیات" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.investments.map((investment) => {
                      const meta = investmentMeta(investment.kind);
                      return (
                        <tr key={investment.id}>
                          <td>
                            <div className="c">
                              <span
                                className="ic"
                                style={{ ["--c" as string]: meta.color }}
                              >
                                <NamedIcon name={meta.icon} />
                              </span>
                              <div>
                                <b>{investment.name}</b>
                                <small style={{ display: "block" }}>
                                  {formatJalali(investment.purchasedAt)}
                                </small>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="tag">{meta.label}</span>
                          </td>
                          <td>{formatMoney(investment.amountInvested, currency)}</td>
                          <td>{formatMoney(investment.currentValue, currency)}</td>
                          <td>
                            <b className={investment.profit >= 0 ? "pos" : "neg"}>
                              {investment.profit >= 0 ? "+" : "−"}
                              {formatMoney(Math.abs(investment.profit), currency)}
                            </b>
                            {investment.profitPercent !== null ? (
                              <small style={{ display: "block" }}>
                                {faPercent(Math.abs(investment.profitPercent))}
                              </small>
                            ) : null}
                          </td>
                          <td>
                            <InvestmentActions investment={investment} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </article>

            <DonutChart
              slices={data.allocation}
              total={data.totalValue}
              currency={currency}
              title="توزیع سرمایه‌گذاری"
              emptyDescription="با ثبت دارایی‌ها، سهم هر نوع مشخص می‌شود."
            />
          </div>
        </>
      )}
    </div>
  );
}
