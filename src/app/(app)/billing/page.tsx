import type { Metadata } from "next";
import Link from "next/link";
import { Crown, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getEntitlements, PLAN_LABELS, PRO_FEATURES } from "@/lib/plans";
import { formatJalali } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = {
  title: "اشتراک من",
};

export default async function BillingPage() {
  const { user } = await requireUser();
  const { entitlements, subscription } = await getEntitlements(user.id, user.role);
  // Subscription is the single source of truth for the displayed plan. Admin
  // roles grant tool access but are not a Pro subscription.
  const isPro = subscription?.plan === "PRO";
  const planName = subscription?.plan ?? "FREE";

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
              {user.role !== "USER"
                ? "دسترسی مدیریتی شما به ابزارهای حرفه‌ای فعال است، اما این دسترسی اشتراک Pro محسوب نمی‌شود."
                : subscription?.endsAt
                  ? `اشتراک شما تا ${formatJalali(subscription.endsAt.toISOString())} فعال است.`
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
          {user.role !== "USER" ? (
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
        {user.role !== "USER" ? (
          <Link className="btn ghost" href="/admin/audit" style={{ marginTop: 10 }}>
            مشاهده گزارش رویدادها
          </Link>
        ) : null}
      </article>
    </div>
  );
}
