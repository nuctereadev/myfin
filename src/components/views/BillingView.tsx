"use client";

import Link from "next/link";
import { Crown, ShieldCheck } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import { PLAN_LABELS, PRO_FEATURES, type PlanName } from "@/lib/plan-defs";
import { formatJalali } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";

export interface BillingInitialState {
  planName: PlanName;
  isPro: boolean;
  userRole: "USER" | "ADMIN" | "SUPER_ADMIN";
  endsAt: string | null;
}

export function BillingView({
  initialState,
}: {
  initialState?: BillingInitialState;
} = {}) {
  const { data: state, error, loading } = useAdapterQuery<BillingInitialState>(
    initialState,
    async () => {
      const store = await getLocalClientStore();
      const entitlements = await store.getEntitlements();
      return {
        planName: entitlements.plan,
        isPro: entitlements.plan === "PRO",
        userRole: "USER",
        endsAt: null,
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

  const { planName, isPro, userRole, endsAt } = state;

  return (
    <div>
      <PageHeader
        title="اشتراک MyFin"
        subtitle="محدودیت‌ها سمت سرور اعمال می‌شوند و به دکمه‌های رابط کاربری وابسته نیستند."
      />

      <div className="g2" style={{ marginBottom: 16 }}>
        <article className="card">
          <div className="spread">
            <span className="ic" style={{ ["--c" as string]: "#6D5EF0" }}>
              <Crown />
            </span>
            <span className={`pill ${isPro ? "g" : "n"}`}>
              {PLAN_LABELS[planName]}
            </span>
          </div>
          <h3 style={{ marginTop: 12 }}>پلن فعلی: {PLAN_LABELS[planName]}</h3>
          {isPro ? (
            <p className="muted" style={{ fontSize: 13, lineHeight: 2 }}>
              {userRole !== "USER"
                ? "دسترسی مدیریتی شما به ابزارهای حرفه‌ای فعال است، اما این دسترسی اشتراک Pro محسوب نمی‌شود."
                : endsAt
                  ? `اشتراک شما تا ${formatJalali(endsAt)} فعال است.`
                  : "اشتراک شما بدون تاریخ پایان فعال است."}
            </p>
          ) : (
            <p className="muted" style={{ fontSize: 13, lineHeight: 2 }}>
              نسخه رایگان شامل مدیریت تراکنش‌ها، ۵ پاکت بودجه، ۳ هدف فعال و پرداخت‌های
              پایه است.
            </p>
          )}

          <div className="divider" />
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 2 }}>
            پرداخت آنلاین در این نسخه فعال نیست و هیچ اشتراکی به‌صورت خودکار «پرداخت‌شده»
            علامت نمی‌خورد. فعال‌سازی حرفه‌ای به‌صورت دستی توسط مدیر پلتفرم انجام
            می‌شود و در تاریخچه اشتراک ثبت می‌گردد.
          </p>
          {userRole !== "USER" ? (
            <Link className="btn ghost" href="/admin">
              <ShieldCheck size={16} />
              مدیریت اشتراک کاربران
            </Link>
          ) : null}
        </article>

        <article className="card">
          <h3>مقایسه پلن‌ها</h3>
          <div style={{ overflowX: "auto", marginTop: 10 }}>
            <table className="tbl compare">
              <thead>
                <tr>
                  <th>امکان</th>
                  <th>رایگان</th>
                  <th>حرفه‌ای</th>
                </tr>
              </thead>
              <tbody>
                {PRO_FEATURES.map((feature) => (
                  <tr key={feature.label}>
                    <td>{feature.label}</td>
                    <td>
                      <small className="muted">{feature.free}</small>
                    </td>
                    <td>
                      {feature.pro === "✓" ? (
                        <span className="pro-yes" title="دارد" aria-label="دارد">
                          ✓
                        </span>
                      ) : (
                        <small>{feature.pro}</small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </div>

      <article className="card flat">
        <h3>تاریخچه اشتراک</h3>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
          هر تغییر پلن و تمدید به‌صورت رویداد ثبت می‌شود و در گزارش مدیریتی قابل
          بررسی است.
        </p>
        {userRole !== "USER" ? (
          <Link className="btn ghost" href="/admin/audit" style={{ marginTop: 10 }}>
            مشاهده گزارش رویدادها
          </Link>
        ) : null}
      </article>
    </div>
  );
}
