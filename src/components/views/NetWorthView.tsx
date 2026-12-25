"use client";

import Link from "next/link";
import { Landmark, LineChart, TrendingUp, Wallet } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { NetWorthOverview } from "@/lib/types";
import type { Entitlements } from "@/lib/plan-defs";
import { walletMeta } from "@/lib/pro-constants";
import { fa } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { NamedIcon } from "@/components/ui/Icon";
import { ProGate } from "@/components/pro/ProGate";

export function NetWorthView({
  initialData,
  initialEntitlements,
  initialCurrency,
}: {
  initialData?: NetWorthOverview;
  initialEntitlements?: Entitlements;
  initialCurrency?: Currency;
} = {}) {
  const { data: state, error, loading } = useAdapterQuery(
    initialData && initialEntitlements && initialCurrency
      ? {
          data: initialData,
          entitlements: initialEntitlements,
          currency: initialCurrency,
        }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [data, entitlements, settings] = await Promise.all([
        store.debts.getNetWorthOverview(),
        store.getEntitlements(),
        store.settings.getSettings(),
      ]);
      return {
        data: data as NetWorthOverview,
        entitlements,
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

  const { data, entitlements, currency } = state;
  const unit = currencyLabel(currency);

  return (
    <div>
      <PageHeader
        title="ارزش خالص"
        subtitle="جمع نقدینگی، سرمایه‌گذاری و طلب‌ها منهای بدهی‌ها"
        actions={
          <div className="budget-page-actions">
            <Link className="btn ghost sm" href="/wallets">
              کیف پول‌ها
            </Link>
            <Link className="btn ghost sm" href="/debts">
              بدهی و طلب
            </Link>
          </div>
        }
      />

      <ProGate
        enabled={entitlements.netWorth}
        title="محاسبه ارزش خالص فقط با اشتراک حرفه‌ای است"
        description="با MyFin Pro تصویر کاملی از دارایی‌ها و بدهی‌های خود ببینید: نقدینگی، سرمایه‌گذاری، طلب‌ها و بدهی‌ها در یک عدد واقعی."
      >
        <article
          className="card"
          style={{
            marginBottom: 16,
            background:
              data.netWorth >= 0
                ? "linear-gradient(135deg, #101a36, #172554)"
                : "linear-gradient(135deg, #3b1220, #601a2c)",
            color: "#fff",
            borderColor: "transparent",
          }}
        >
          <div className="spread">
            <div>
              <small style={{ color: "#b9c6f0" }}>ارزش خالص فعلی</small>
              <div className="bal" style={{ color: "#fff" }}>
                <b>{formatMoney(data.netWorth, currency)}</b>
                <small style={{ color: "#b9c6f0" }}>{unit}</small>
              </div>
            </div>
            <span className="ic" style={{ ["--c" as string]: "#3b82f6" }}>
              <TrendingUp />
            </span>
          </div>
          <div
            className="row"
            style={{
              color: "#b9c6f0",
              marginTop: 8,
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <span>نقدینگی + سرمایه‌گذاری + طلب − بدهی</span>
            <span className={`pill ${data.netPosition >= 0 ? "r" : "g"}`}>
              وضعیت خالص: {formatMoney(Math.abs(data.netPosition), currency)}{" "}
              {data.netPosition >= 0 ? "بدهکار" : "بستانکار"}
            </span>
          </div>
        </article>

        <div className="g3" style={{ marginBottom: 16 }}>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <Wallet />
            </span>
            <small>نقدینگی کیف پول‌ها</small>
            <b>{formatMoney(data.totalCash, currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
            <span className="ic">
              <LineChart />
            </span>
            <small>ارزش سرمایه‌گذاری‌ها</small>
            <b>{formatMoney(data.investments, currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#10B981" }}>
            <span className="ic">
              <NamedIcon name="HandCoins" />
            </span>
            <small>طلب‌های قابل وصول</small>
            <b>{formatMoney(data.receivables, currency)}</b>
            <em>{fa(data.receivableCount)} مورد</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
            <span className="ic">
              <NamedIcon name="ReceiptText" />
            </span>
            <small>بدهی‌های باقی‌مانده</small>
            <b>{formatMoney(data.payables, currency)}</b>
            <em>{fa(data.payableCount)} مورد</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#F59E0B" }}>
            <span className="ic">
              <NamedIcon name="CalendarClock" />
            </span>
            <small>سررسید گذشته</small>
            <b>{fa(data.overdueCount)}</b>
            <em>مورد نیازمند پیگیری</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#6D5EF0" }}>
            <span className="ic">
              <Landmark />
            </span>
            <small>تراکنش‌های بدون کیف پول</small>
            <b>{formatMoney(data.unassignedCash, currency)}</b>
            <em>{unit} • سابقه قبلی</em>
          </article>
        </div>

        <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
          <div className="ch-h" style={{ padding: "16px 16px 0" }}>
            <h3>ترکیب نقدینگی به تفکیک کیف پول</h3>
            <Link className="lnk" href="/wallets">
              مدیریت کیف پول‌ها
            </Link>
          </div>
          {data.wallets.length === 0 ? (
            <div className="empty" style={{ padding: 28 }}>
              هنوز کیف پولی ساخته نشده است. تراکنش‌های قدیمی به‌صورت نقدینگی بدون کیف پول
              محاسبه می‌شوند.
            </div>
          ) : (
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>کیف پول</th>
                    <th>نوع</th>
                    <th>موجودی</th>
                    <th>تراکنش</th>
                  </tr>
                </thead>
                <tbody>
                  {data.wallets.map((wallet) => {
                    const meta = walletMeta(wallet.type);
                    return (
                      <tr key={wallet.id}>
                        <td>
                          <div className="c">
                            <span
                              className="ic"
                              style={{ ["--c" as string]: meta.color }}
                            >
                              <NamedIcon name={meta.icon} />
                            </span>
                            <b>{wallet.name}</b>
                          </div>
                        </td>
                        <td>
                          <span className="tag">{meta.label}</span>
                        </td>
                        <td>
                          <b>{formatMoney(wallet.balance, currency)}</b>
                        </td>
                        <td>{fa(wallet.transactionCount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </ProGate>
    </div>
  );
}
