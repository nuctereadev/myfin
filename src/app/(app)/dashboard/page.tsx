import type { Metadata } from "next";
import Link from "next/link";
import { PiggyBank, Target, TrendingUp, Wallet } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getDashboardData } from "@/lib/data";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import {
  fa,
  faPercent,
  formatJalali,
  jalaliMonthName,
  monthKey,
  parseDateInput,
  relativeDueLabel,
  toFaDigits,
  todayInput,
  weekdayName,
} from "@/lib/format";
import { toJalali } from "@/lib/jalali";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { clampPercent, ratio } from "@/lib/finance";
import { categoryMeta } from "@/lib/constants";
import { BalanceCard } from "@/components/dashboard/BalanceCard";
import { MiniSparkline } from "@/components/dashboard/MiniSparkline";
import { NewTransactionButton } from "@/components/dashboard/NewTransactionButton";
import { MonthSpotlight } from "@/components/dashboard/MonthSpotlight";
import { TrendChart } from "@/components/charts/TrendChart";
import { DonutChart } from "@/components/charts/DonutChart";
import { NamedIcon } from "@/components/ui/Icon";

export const metadata: Metadata = {
  title: "داشبورد",
};

export default async function DashboardPage() {
  const { user, preferences } = await requireUser();
  const [data, { entitlements }, features] = await Promise.all([
    getDashboardData(user.id, preferences.dashboardBalanceMode),
    getEntitlements(user.id, user.role),
    getEnabledFeatureKeys(user.id),
  ]);
  const currency = preferences.currency;
  const unit = currencyLabel(currency);
  const firstName = user.name.trim().split(/\s+/)[0] || "دوست من";

  // Compact today indicator + new-month popup (Jalali calendar).
  const todayIso = todayInput();
  const todayDate = parseDateInput(todayIso) ?? new Date();
  const jToday = toJalali(todayDate);
  const prevPoint = data.series.length >= 2 ? data.series[data.series.length - 2] : null;
  const prevActive = Boolean(prevPoint && (prevPoint.income > 0 || prevPoint.expense > 0));

  // Advanced modules stay hidden until enabled in Feature Management.
  // Free users keep the original dashboard untouched.
  const pro = entitlements.plan === "PRO";
  const showBudgets = !pro || features.budgets !== false;
  const showGoals = !pro || features.goals !== false;
  const showPayments = !pro || features.recurring !== false;

  const incomeSeries = data.series.map((point) => point.income);
  const hasIncome = incomeSeries.some((value) => value > 0);
  const expenseShare = data.monthIncome > 0 ? ratio(data.monthExpense, data.monthIncome) : 0;
  const savingsShare = data.monthIncome > 0 ? ratio(data.monthSavings, data.monthIncome) : 0;
  const goal = data.topGoal;

  return (
    <div>
      <div className="welcome">
        <div className="welcome-top">
          <div>
            <h1>سلام {firstName}!</h1>
            <p>اینجا می‌تونی وضعیت مالی و مسیر رسیدن به اهدافت رو دنبال کنی.</p>
          </div>
          <MonthSpotlight
            month={jToday.month}
            monthLabel={jalaliMonthName(jToday.month)}
            monthKeyValue={monthKey(jToday)}
            weekday={weekdayName(todayDate)}
            dayLabel={toFaDigits(jToday.day)}
            yearLabel={toFaDigits(jToday.year)}
            prevMonthLabel={prevPoint?.label ?? "ماه گذشته"}
            prevIncomeLabel={prevActive ? formatMoney(prevPoint!.income, currency) : null}
            prevExpenseLabel={prevActive ? formatMoney(prevPoint!.expense, currency) : null}
          />
        </div>
      </div>

      <BalanceCard
        label={data.balanceTitle}
        balance={data.balance}
        changePercent={data.balanceChangePct}
        sparkline={data.sparkline}
        currency={currency}
        initialHidden={preferences.hideBalance}
        mode={preferences.dashboardBalanceMode}
      />

      <div className="g3" style={{ marginBottom: 16 }}>
        {showBudgets ? (
          <>
            <Link className="card flat" href="/budgets">
              <small className="muted">تخصیص‌یافته به پاکت‌ها و اهداف</small>
              <b className="big" style={{ display: "block", marginTop: 8 }}>
                {formatMoney(data.allocatedTotal, currency)}
              </b>
              <small className="muted">
                {fa(data.activeBudgets)} پاکت فعال • {unit}
              </small>
            </Link>
            <Link className="card flat" href="/budgets">
              <small className="muted">پس‌انداز قفل‌شده در اهداف</small>
              <b className="big" style={{ display: "block", marginTop: 8 }}>
                {formatMoney(data.goalCommitted, currency)}
              </b>
              <small className="muted">انتقال داخلی، نه هزینه</small>
            </Link>
          </>
        ) : null}
        <Link className="card flat" href="/budgets">
          <small className="muted">موجودی آزاد قابل تخصیص</small>
          <b
            className={`big ${data.availableBalance < 0 ? "neg" : ""}`}
            style={{ display: "block", marginTop: 8 }}
          >
            {formatMoney(data.availableBalance, currency)}
          </b>
          <small className="muted">موجودی کل منهای پول رزروشده</small>
        </Link>
      </div>

      <div className="cards">
        <article className="card sc" style={{ ["--c" as string]: "#10B981" }}>
          <span className="ic">
            <TrendingUp />
          </span>
          <small>درآمد این ماه</small>
          <b>{formatMoney(data.monthIncome, currency)}</b>
          <em>{unit}</em>
          {hasIncome ? (
            <MiniSparkline values={incomeSeries} color="#10B981" />
          ) : (
            <span className="sc-hint">هنوز درآمدی برای این ماه ثبت نشده است</span>
          )}
        </article>

        <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
          <span className="ic">
            <Wallet />
          </span>
          <small>هزینه این ماه</small>
          <b>{formatMoney(data.monthExpense, currency)}</b>
          <em>{unit}</em>
          {data.monthExpense > 0 ? (
            <>
              <div className="bar">
                <i style={{ ["--w" as string]: `${clampPercent(expenseShare)}%` }} />
              </div>
              <span className="sc-hint">
                {data.monthIncome > 0
                  ? `${fa(clampPercent(expenseShare))}٪ از درآمد ماه`
                  : "درآمدی برای این ماه ثبت نشده است"}
              </span>
            </>
          ) : (
            <span className="sc-hint">هنوز هزینه‌ای برای این ماه ثبت نشده است</span>
          )}
        </article>

        <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
          <span className="ic">
            <PiggyBank />
          </span>
          <small>پس‌انداز این ماه</small>
          <b style={data.monthSavings < 0 ? { color: "#F05270" } : undefined}>
            {formatMoney(data.monthSavings, currency)}
          </b>
          <em>{unit}</em>
          {data.monthIncome > 0 ? (
            <>
              <div className="bar">
                <i style={{ ["--w" as string]: `${clampPercent(Math.abs(savingsShare))}%` }} />
              </div>
              <span className="sc-hint">{faPercent(savingsShare)} از درآمد ماه</span>
            </>
          ) : (
            <span className="sc-hint">برای محاسبه پس‌انداز، درآمد ماه را ثبت کن</span>
          )}
        </article>

        {showGoals ? (
          <article className="card sc" style={{ ["--c" as string]: "#6D5EF0" }}>
            <span className="ic">
              <Target />
            </span>
            <small>هدف مالی</small>
          {goal ? (
            <>
              <b>{formatMoney(goal.targetAmount, currency)}</b>
              <em>{unit}</em>
              <div className="bar">
                <i style={{ ["--w" as string]: `${clampPercent(goal.progress)}%` }} />
              </div>
              <span className="sc-hint">{faPercent(goal.progress)} از مبلغ هدف</span>
            </>
          ) : (
            <>
              <b>—</b>
              <em>هنوز هدفی نساخته‌ای</em>
              <Link href="/goals" className="sc-hint" style={{ color: "var(--p)", fontWeight: 700 }}>
                ساخت اولین هدف
              </Link>
            </>
          )}
          </article>
        ) : null}
      </div>

      <div className="charts">
        <TrendChart series={data.series} currency={currency} />
        <DonutChart
          slices={data.categories}
          total={data.monthExpense}
          currency={currency}
          title="دسته‌بندی هزینه‌ها"
          emptyDescription="با ثبت هزینه‌های این ماه، سهم هر دسته مشخص می‌شود."
        />
      </div>

      <div className="lower">
        {showPayments ? (
        <article className="card">
          <div className="ch-h">
            <h3>پرداخت‌های پیش رو</h3>
            <Link className="lnk" href="/payments">
              مشاهده همه
            </Link>
          </div>
          {data.upcoming.length === 0 ? (
            <div className="empty" style={{ padding: "24px 12px" }}>
              <NamedIcon name="CalendarClock" />
              <p>پرداخت ثبت‌شده‌ای در انتظار نیست.</p>
            </div>
          ) : (
            <ul className="list">
              {data.upcoming.slice(0, 3).map((payment) => (
                <li className="row" key={payment.id}>
                  <span
                    className="ic"
                    style={{ ["--c" as string]: payment.status === "OVERDUE" ? "#F05270" : "#2563EB" }}
                  >
                    <NamedIcon name={payment.kind === "DEBT" ? "HandCoins" : "ReceiptText"} />
                  </span>
                  <div>
                    <b>{payment.title}</b>
                    <small>{formatJalali(payment.dueDate)}</small>
                  </div>
                  <div className="am">
                    <b>{formatMoney(payment.remaining, currency)}</b>
                    <br />
                    <span className={`pill ${payment.status === "OVERDUE" ? "r" : ""}`}>
                      {relativeDueLabel(new Date(payment.dueDate))}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>
        ) : null}

        {showGoals ? (
        <article className="card goal">
          {goal ? (
            <>
              <h3>پیشرفت تا هدف {goal.title}</h3>
              <div className="bar lg-bar">
                <i style={{ ["--w" as string]: `${clampPercent(goal.progress)}%` }} />
              </div>
              <div className="gm">
                <span>{faPercent(goal.progress)}</span>
                <span>
                  {formatMoney(goal.savedAmount, currency)} / {formatMoney(goal.targetAmount, currency)}
                </span>
              </div>
              <svg className="mount" viewBox="0 0 120 60" aria-hidden="true">
                <path d="M0 60 40 14 58 34 80 6 120 60Z" fill="#DCE4FF" />
                <path d="M80 6l-9 13 9-4 8 4z" fill="#fff" />
              </svg>
            </>
          ) : (
            <div className="goal-empty">
              <span className="ic" style={{ ["--c" as string]: "#6D5EF0" }}>
                <Target />
              </span>
              <b>هنوز هدف مالی نساخته‌ای</b>
              <p>یک هدف بساز و مبلغ آن را مشخص کن تا پیشرفتت اینجا نمایش داده شود.</p>
              <Link href="/goals" className="btn sm">
                ساخت هدف
              </Link>
            </div>
          )}
        </article>
        ) : null}

        <NewTransactionButton />
      </div>
    </div>
  );
}
