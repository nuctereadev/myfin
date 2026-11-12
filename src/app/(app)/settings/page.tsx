import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/session";
import { formatJalaliLong } from "@/lib/format";
import { currencyLabel } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProfileForm } from "@/components/settings/ProfileForm";
import { PreferencesForm } from "@/components/settings/PreferencesForm";
import { SignOutButton } from "@/components/settings/SignOutButton";

export const metadata: Metadata = {
  title: "تنظیمات",
};

export default async function SettingsPage() {
  const { user, preferences } = await requireUser();

  return (
    <div>
      <PageHeader
        title="تنظیمات"
        subtitle="پروفایل، نمایش مبالغ و اعلان‌های حساب"
      />

      <div className="g2">
        <section className="card set">
          <h3>پروفایل</h3>
          <ProfileForm initialName={user.name} />
          <div className="divider" />
          <div className="row">
            <span>ایمیل</span>
            <span className="muted" dir="ltr">
              {user.email}
            </span>
          </div>
          <div className="row">
            <span>تاریخ عضویت</span>
            <span className="muted">{formatJalaliLong(user.createdAt)}</span>
          </div>
        </section>

        <section className="card set">
          <h3>نمایش و اعلان‌ها</h3>
          <PreferencesForm
            initial={{
              currency: preferences.currency,
              hideBalance: preferences.hideBalance,
              reduceMotion: preferences.reduceMotion,
              notifyPayments: preferences.notifyPayments,
              notifyWeekly: preferences.notifyWeekly,
              notifyGoals: preferences.notifyGoals,
            }}
          />
        </section>
      </div>

      <div className="g2" style={{ marginTop: 16 }}>
        <section className="card set">
          <h3>امنیت و حساب</h3>
          <div className="alert ok" style={{ marginBottom: 12 }}>
            <ShieldCheck />
            <span>
              داده‌های مالی هر حساب کاملاً جدا از سایر کاربران است و همه درخواست‌ها
              سمت سرور اعتبارسنجی می‌شوند.
            </span>
          </div>
          <div className="row">
            <span>واحد نمایش</span>
            <span className="muted">{currencyLabel(preferences.currency)}</span>
          </div>
          <div className="row">
            <span>وضعیت حساب</span>
            <span className="pill g">فعال</span>
          </div>
          <SignOutButton />
        </section>

        <section className="card set">
          <h3>درباره MyFin</h3>
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 2 }}>
            MyFin یک مدیریت مالی شخصی است که با داده‌های واقعی خودت کار می‌کند.
            حساب جدید با موجودی صفر و بدون هیچ تراکنش، پرداخت، هدف یا بودجه‌ای
            شروع می‌شود و هیچ داده نمایشی در آن ساخته نمی‌شود.
          </p>
          <div className="divider" />
          <div className="row">
            <span>نسخه</span>
            <span className="muted">۱٫۰٫۰</span>
          </div>
          <div className="row">
            <span>ذخیره‌سازی</span>
            <span className="muted">PostgreSQL</span>
          </div>
          <div className="row">
            <span>واحد پایه داده‌ها</span>
            <span className="muted">تومان</span>
          </div>
        </section>
      </div>
    </div>
  );
}
