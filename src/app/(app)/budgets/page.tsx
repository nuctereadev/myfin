import type { Metadata } from "next";
import { Plus } from "lucide-react";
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

  const remaining = data.totalLimit - data.totalSpent;
  const overallPercent =
    data.totalLimit > 0 ? (data.totalSpent / data.totalLimit) * 100 : 0;

  return (
    <div>
      <PageHeader
        title="بودجه‌بندی"
        subtitle={`بودجه ماه ${data.monthLabel} — ${fa(data.rows.length)} دسته‌بندی`}
        actions={
          <OpenModalButton state={{ kind: "budget" }}>
            <Plus />
            افزودن بودجه
          </OpenModalButton>
        }
      />

      {data.rows.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="PieChart"
            title="برای این ماه بودجه‌ای تعیین نکرده‌ای"
            description="برای دسته‌های اصلی هزینه سقف ماهانه تعیین کن تا هزینه‌های واقعی همان ماه با آن مقایسه شود."
            action={
              <OpenModalButton state={{ kind: "budget" }}>
                <Plus />
                تعیین اولین بودجه
              </OpenModalButton>
            }
          />
        </div>
      ) : (
        <>
          <div className="g2" style={{ marginBottom: 16 }}>
            <article className="card">
              <h3>خلاصه بودجه {data.monthLabel}</h3>
              <div className="gm" style={{ marginTop: 14 }}>
                <span>{formatMoney(data.totalSpent, currency)}</span>
                <span className="muted">
                  از {formatMoney(data.totalLimit, currency)} {unit}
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
                <small className={remaining < 0 ? "neg" : "pos"}>
                  {remaining < 0 ? "بیش از بودجه: " : "باقی‌مانده: "}
                  {formatMoney(Math.abs(remaining), currency)} {unit}
                </small>
              </div>
            </article>

            <article className="card">
              <h3>هزینه‌های خارج از بودجه</h3>
              <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                هزینه‌هایی که برای دسته‌شان بودجه تعیین نکرده‌ای.
              </p>
              <b className="big" style={{ display: "block", marginTop: 12 }}>
                {formatMoney(data.unbudgetedSpend, currency)}
              </b>
              <small>{unit}</small>
              <div className="divider" />
              <small className="muted">
                {data.rows.length} دسته بودجه‌بندی‌شده در این ماه
              </small>
            </article>
          </div>

          <div className="grid-fill">
            {data.rows.map((budget) => {
              const over = budget.percent > 100;
              return (
                <article className="card flat" key={budget.id} style={{ padding: 16 }}>
                  <div className="spread">
                    <div className="c">
                      <span className="ic" style={{ ["--c" as string]: budget.color }}>
                        <NamedIcon name="PieChart" />
                      </span>
                      <div>
                        <b>{budget.label}</b>
                        <small>
                          سقف {formatMoney(budget.limitAmount, currency)} {unit}
                        </small>
                      </div>
                    </div>
                    <BudgetActions budget={budget} />
                  </div>

                  <div
                    className="bar"
                    style={{
                      marginTop: 12,
                      ["--bc" as string]: over ? "#F05270" : budget.color,
                    }}
                  >
                    <i style={{ ["--w" as string]: `${clampPercent(budget.percent)}%` }} />
                  </div>

                  <div className="spread" style={{ marginTop: 8 }}>
                    <small>
                      هزینه‌شده {formatMoney(budget.spent, currency)} {unit}
                    </small>
                    <span className={`pill ${over ? "r" : "n"}`}>
                      {faPercent(budget.percent)}
                    </span>
                  </div>
                  <small className={over ? "neg" : "muted"} style={{ marginTop: 4 }}>
                    {over ? "بیش از سقف تعیین‌شده" : "در محدوده بودجه"}
                  </small>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
