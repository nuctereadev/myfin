"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DatabaseBackup,
  ListChecks,
  LogOut,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { useDataAdapter } from "@/lib/adapter/context";
import { readLocalProfileName } from "@/lib/adapter/local-adapter";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import { useToast } from "@/components/providers/ToastProvider";
import { formatJalaliLong } from "@/lib/format";
import { currencyLabel, type Currency } from "@/lib/currency";
import type { PlanName } from "@/lib/plan-defs";
import { effectiveTheme, effectiveThemeMode, type ThemeMode, type ThemeName } from "@/lib/themes";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProfileForm } from "@/components/settings/ProfileForm";
import { PreferencesForm } from "@/components/settings/PreferencesForm";
import { ThemeSelector } from "@/components/settings/ThemeSelector";

export interface SettingsInitialState {
  plan: PlanName;
  tasksEnabled: boolean;
  initialThemeName: ThemeName;
  initialThemeMode: ThemeMode;
  userName: string;
  userEmail: string;
  createdAt: string | null;
  currency: Currency;
  hideBalance: boolean;
  dashboardBalanceMode: string;
  reduceMotion: boolean;
  notifyPayments: boolean;
  notifyWeekly: boolean;
  notifyGoals: boolean;
  wallets: { id: string; name: string; isPrimary: boolean }[];
}

export function SettingsView({
  initialState,
}: {
  initialState?: SettingsInitialState;
} = {}) {
  const adapter = useDataAdapter();
  const router = useRouter();
  const { toast } = useToast();
  const [signingOut, startSignOut] = useTransition();
  const [backupBusy, setBackupBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: state, error, loading } = useAdapterQuery<SettingsInitialState>(
    initialState,
    async () => {
      const store = await getLocalClientStore();
      const [settings, entitlements, featurePrefs, walletOverview] =
        await Promise.all([
          store.settings.getSettings(),
          store.getEntitlements(),
          store.settings.getFeaturePreferences(),
          store.wallets.getOverview(),
        ]);
      const activeWallets = walletOverview.wallets
        .filter((w) => !w.archivedAt)
        .map((w) => ({ id: w.id, name: w.name, isPrimary: w.isPrimary }));
      const walletIds = new Set(activeWallets.map((w) => w.id));
      const initialBalanceMode =
        settings.dashboardBalanceMode === "PRIMARY"
          ? activeWallets.find((w) => w.isPrimary)?.id ??
            activeWallets[0]?.id ??
            "TOTAL"
          : settings.dashboardBalanceMode === "TOTAL" ||
              walletIds.has(settings.dashboardBalanceMode)
            ? settings.dashboardBalanceMode
            : "TOTAL";

      return {
        plan: entitlements.plan,
        tasksEnabled: featurePrefs.enabled.tasks === true,
        initialThemeName: effectiveTheme(entitlements.plan, settings.themeName),
        initialThemeMode: effectiveThemeMode(entitlements.plan, settings.themeMode),
        userName: readLocalProfileName(),
        userEmail: "",
        createdAt: null,
        currency: settings.currency,
        hideBalance: settings.hideBalance,
        dashboardBalanceMode: initialBalanceMode,
        reduceMotion: settings.reduceMotion,
        notifyPayments: settings.notifyPayments,
        notifyWeekly: settings.notifyWeekly,
        notifyGoals: settings.notifyGoals,
        wallets: activeWallets,
      };
    },
    [],
  );

  function signOut() {
    if (!adapter.signOut) return;
    startSignOut(async () => {
      const ok = await adapter.signOut!();
      if (!ok) {
        toast("خروج از حساب انجام نشد", "error");
        return;
      }
      router.replace("/login");
      router.refresh();
    });
  }

  async function handleExportBackup() {
    setBackupBusy(true);
    try {
      const store = await getLocalClientStore();
      const backup = await store.exportJsonBackup();
      const json = JSON.stringify(
        backup,
        (_key, value) => (typeof value === "bigint" ? value.toString() : value),
        2,
      );
      const blob = new Blob([json], { type: "application/json; charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `myfin-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("فایل پشتیبان تهیه شد");
    } catch {
      toast("تهیه پشتیبان با خطا مواجه شد", "error");
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleImportBackup(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBackupBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const store = await getLocalClientStore();
      await store.importJsonBackup(parsed);
      toast("بازیابی اطلاعات با موفقیت انجام شد");
      adapter.refresh();
    } catch (cause) {
      toast(
        cause instanceof Error ? cause.message : "فایل پشتیبان معتبر نیست",
        "error",
      );
    } finally {
      setBackupBusy(false);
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
            {state.tasksEnabled
              ? "فعال است — کارهای روزانه، تکرارشونده و اهداف ماه را باز کنید."
              : "غیرفعال است — برای فعال‌سازی وارد بخش تسک‌ها شوید."}
          </small>
        </span>
        <span className={`pill ${state.tasksEnabled ? "g" : ""}`}>
          {state.tasksEnabled ? "فعال" : "غیرفعال"}
        </span>
      </Link>

      {state.plan === "PRO" ? (
        <Link
          className="card flat"
          href="/settings/features"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginBottom: 16,
          }}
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
          {state.plan === "PRO"
            ? "پنج تم کامل طراحی‌شده (روشن/تاریک) برای داشبورد، سایدبار، فرم‌ها و نمودارها در دسترس است. رنگ سفارشی یا HEX قابل انتخاب نیست."
            : "تم آبی اقیانوس (Ocean Blue) برای همه در دسترس است و حالت روشن/تاریک را می‌توانید تغییر دهید؛ سایر تم‌ها ویژه نسخه حرفه‌ای هستند."}
        </p>
        <ThemeSelector
          initialThemeName={state.initialThemeName}
          initialThemeMode={state.initialThemeMode}
          pro={state.plan === "PRO"}
        />
      </section>

      <div className="g2">
        <section className="card set">
          <h3>پروفایل</h3>
          <ProfileForm initialName={state.userName} />
          {adapter.mode === "web" ? (
            <>
              <div className="divider" />
              <div className="row">
                <span>ایمیل</span>
                <span className="muted" dir="ltr">
                  {state.userEmail}
                </span>
              </div>
              {state.createdAt ? (
                <div className="row">
                  <span>تاریخ عضویت</span>
                  <span className="muted">{formatJalaliLong(state.createdAt)}</span>
                </div>
              ) : null}
            </>
          ) : null}
        </section>

        <section className="card set">
          <h3>نمایش و اعلان‌ها</h3>
          <PreferencesForm
            initial={{
              currency: state.currency,
              hideBalance: state.hideBalance,
              dashboardBalanceMode: state.dashboardBalanceMode,
              reduceMotion: state.reduceMotion,
              notifyPayments: state.notifyPayments,
              notifyWeekly: state.notifyWeekly,
              notifyGoals: state.notifyGoals,
            }}
            wallets={state.wallets}
          />
        </section>
      </div>

      <div className="g2" style={{ marginTop: 16 }}>
        <section className="card set">
          <h3>امنیت و حساب</h3>
          <div className="alert ok" style={{ marginBottom: 12 }}>
            <ShieldCheck />
            <span>
              {adapter.mode === "local"
                ? "تمام داده‌های مالی شما به‌صورت محلی روی همین دستگاه ذخیره می‌شوند و به اینترنت یا سرور ارسال نمی‌گردند."
                : "داده‌های مالی هر حساب کاملاً جدا از سایر کاربران است و همه درخواست‌ها سمت سرور اعتبارسنجی می‌شوند."}
            </span>
          </div>
          <div className="row">
            <span>واحد نمایش</span>
            <span className="muted">{currencyLabel(state.currency)}</span>
          </div>
          <div className="row">
            <span>وضعیت حساب</span>
            <span className="pill g">فعال</span>
          </div>
          {adapter.signOut ? (
            <button
              type="button"
              className="btn ghost sm"
              onClick={signOut}
              disabled={signingOut}
              style={{ marginTop: 12 }}
            >
              <LogOut />
              {signingOut ? "در حال خروج…" : "خروج از حساب"}
            </button>
          ) : (
            <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <Link href="/account" className="btn ghost sm">
                حساب کاربری و لایسنس
              </Link>
              <button
                type="button"
                className="btn ghost sm"
                disabled={backupBusy}
                onClick={handleExportBackup}
              >
                <DatabaseBackup size={15} />
                پشتیبان‌گیری JSON
              </button>
              <button
                type="button"
                className="btn ghost sm"
                disabled={backupBusy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                بازیابی پشتیبان JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: "none" }}
                onChange={handleImportBackup}
              />
            </div>
          )}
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
            <span className="muted">
              {adapter.mode === "local"
                ? "SQLite محلی رمزگذاری‌شده"
                : "PostgreSQL"}
            </span>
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
