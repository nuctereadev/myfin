import type { Metadata } from "next";
import Link from "next/link";
import { ListChecks, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import { prisma } from "@/lib/db";
import { formatJalaliLong } from "@/lib/format";
import { currencyLabel } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProfileForm } from "@/components/settings/ProfileForm";
import { PreferencesForm } from "@/components/settings/PreferencesForm";
import { ThemeSelector } from "@/components/settings/ThemeSelector";
import { effectiveTheme, effectiveThemeMode, type ThemeMode, type ThemeName } from "@/lib/themes";
import { SignOutButton } from "@/components/settings/SignOutButton";

export const metadata: Metadata = {
  title: "تنظیمات",
};

export default async function SettingsPage() {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const features = await getEnabledFeatureKeys(user.id);
  const tasksEnabled = features.tasks === true;
  const [settings, walletRows] = await Promise.all([
    prisma.userSettings.findUnique({ where: { userId: user.id } }),
    prisma.wallet.findMany({
      where: { userId: user.id, deletedAt: null, archivedAt: null },
      select: { id: true, name: true, isPrimary: true },
      orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
    }),
  ]);
  const walletIds = new Set(walletRows.map((wallet) => wallet.id));
  const initialBalanceMode =
    preferences.dashboardBalanceMode === "PRIMARY"
      ? walletRows.find((wallet) => wallet.isPrimary)?.id ?? walletRows[0]?.id ?? "TOTAL"
      : preferences.dashboardBalanceMode === "TOTAL" ||
          walletIds.has(preferences.dashboardBalanceMode)
        ? preferences.dashboardBalanceMode
        : "TOTAL";
  const initialThemeName = effectiveTheme(
    entitlements.plan,
    (settings?.themeName as ThemeName | undefined) ?? null,
  );
  const initialThemeMode = effectiveThemeMode(
    entitlements.plan,
    settings?.themeMode === "dark" ? "dark" : null,
  );

  return (
    <div>
      <PageHeader
        title="تنظیمات"
        subtitle="پروفایل، نمایش مبالغ و اعلان‌های حساب"
      />

      <Link
        className="card flat"
        href="/tasks"
        style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}
      >
        <span
          className="ic"
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            display: "grid",
            placeItems: "center",
            background: "color-mix(in srgb, var(--ok) 14%, transparent)",
            color: "var(--ok)",
          }}
        >
          <ListChecks size={18} />
        </span>
        <span style={{ flex: 1 }}>
          <b style={{ display: "block" }}>تسک‌ها و یادآورها</b>
          <small className="muted">
            {tasksEnabled
              ? "فعال است — کارهای روزانه، تکرارشونده و اهداف ماه را باز کنید."
              : "غیرفعال است — برای فعال‌سازی وارد بخش تسک‌ها شوید."}
          </small>
        </span>
        <span className={`pill ${tasksEnabled ? "g" : ""}`}>
          {tasksEnabled ? "فعال" : "غیرفعال"}
        </span>
      </Link>

      {entitlements.plan === "PRO" ? (
        <Link
          className="card flat"
          href="/settings/features"
          style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}
        >
          <span
            className="ic"
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              display: "grid",
              placeItems: "center",
              background: "color-mix(in srgb, var(--p) 14%, transparent)",
              color: "var(--p)",
            }}
          >
            <SlidersHorizontal size={18} />
          </span>
          <span>
            <b style={{ display: "block" }}>مدیریت امکانات</b>
            <small className="muted">
              ماژول‌های پیشرفته داشبورد را فعال یا غیرفعال کنید؛ داده‌ها همیشه
              حفظ می‌شوند.
            </small>
          </span>
        </Link>
      ) : null}

      <section className="card set" style={{ marginBottom: 16 }}>
        <h3>ظاهر و تم‌ها</h3>
        <p className="muted" style={{ fontSize: 12.5, lineHeight: 2 }}>
          {entitlements.plan === "PRO"
            ? "پنج تم کامل طراحی‌شده (روشن/تاریک) برای داشبورد، سایدبار، فرم‌ها و نمودارها در دسترس است. رنگ سفارشی یا HEX قابل انتخاب نیست."
            : "تم آبی اقیانوس (Ocean Blue) برای همه در دسترس است و حالت روشن/تاریک را می‌توانید تغییر دهید؛ سایر تم‌ها ویژه نسخه حرفه‌ای هستند."}
        </p>
        <ThemeSelector
          initialThemeName={initialThemeName}
          initialThemeMode={initialThemeMode}
          pro={entitlements.plan === "PRO"}
        />
      </section>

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
              dashboardBalanceMode: initialBalanceMode,
              reduceMotion: preferences.reduceMotion,
              notifyPayments: preferences.notifyPayments,
              notifyWeekly: preferences.notifyWeekly,
              notifyGoals: preferences.notifyGoals,
            }}
            wallets={walletRows}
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
