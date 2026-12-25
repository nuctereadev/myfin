"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Crown, KeyRound, RefreshCw, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { useDataAdapter } from "@/lib/adapter/context";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import { useToast } from "@/components/providers/ToastProvider";
import {
  activateOfflineLicenseToken,
  clearLocalLicense,
  evaluateLocalLicense,
  getConfiguredControlPlaneUrl,
  getConfiguredPublicKeyHex,
  getLocalDeviceId,
  loadConfiguredControlPlaneUrl,
  syncWithControlPlane,
} from "@/lib/licensing/client-store";
import { PLAN_LABELS, PRO_FEATURES, type PlanName } from "@/lib/plan-defs";
import { formatJalali } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";

export interface BillingInitialState {
  planName: PlanName;
  isPro: boolean;
  userRole: "USER" | "ADMIN" | "SUPER_ADMIN";
  endsAt: string | null;
  deviceId?: string;
  permanent?: boolean;
  warningMessage?: string | null;
  publicKeyConfigured?: boolean;
}

export function BillingView({
  initialState,
}: {
  initialState?: BillingInitialState;
} = {}) {
  const adapter = useDataAdapter();
  const { toast } = useToast();
  const [tokenInput, setTokenInput] = useState("");
  const [controlUrl, setControlUrl] = useState(() =>
    typeof window !== "undefined" ? getConfiguredControlPlaneUrl() : "",
  );
  useEffect(() => {
    let active = true;
    void loadConfiguredControlPlaneUrl().then((loaded) => {
      if (active && loaded) setControlUrl(loaded);
    });
    return () => {
      active = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);

  const { data: state, error, loading } = useAdapterQuery<BillingInitialState>(
    initialState,
    async () => {
      const store = await getLocalClientStore();
      const [entitlements, deviceId, verified] = await Promise.all([
        store.getEntitlements(),
        getLocalDeviceId(),
        evaluateLocalLicense(),
      ]);
      return {
        planName: entitlements.plan,
        isPro: entitlements.plan === "PRO",
        userRole: "USER",
        endsAt: verified.snapshot.expiresAt ?? null,
        deviceId,
        permanent: verified.permanent,
        warningMessage: verified.warningMessage,
        publicKeyConfigured: Boolean(getConfiguredPublicKeyHex()),
      };
    },
    [],
  );

  async function handleCopyDeviceId() {
    if (!state?.deviceId) return;
    try {
      await navigator.clipboard.writeText(state.deviceId);
      toast("شناسه دستگاه کپی شد");
    } catch {
      toast("امکان کپی خودکار وجود ندارد", "error");
    }
  }

  async function handleActivateToken(event: React.FormEvent) {
    event.preventDefault();
    if (!tokenInput.trim()) return;
    setBusy(true);
    try {
      const res = await activateOfflineLicenseToken(tokenInput);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      setTokenInput("");
      toast("لایسنس آفلاین با موفقیت فعال شد");
      adapter.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncOnline() {
    if (!controlUrl.trim()) {
      toast("آدرس سرور کنترل را وارد کنید", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await syncWithControlPlane(controlUrl);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast("وضعیت لایسنس از سرور کنترل همگام‌سازی شد");
      adapter.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleClearLicense() {
    await clearLocalLicense();
    toast("لایسنس دستگاه پاک شد و وضعیت به پلن رایگان برگشت");
    adapter.refresh();
  }

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  const { planName, isPro, userRole, endsAt, deviceId, permanent, warningMessage } =
    state;

  return (
    <div>
      <PageHeader
        title="اشتراک MyFin"
        subtitle={
          adapter.mode === "local"
            ? "اعتبارسنجی آفلاین با امضای دیجیتال Ed25519 و اتصال به شناسه دستگاه"
            : "محدودیت‌ها سمت سرور اعمال می‌شوند و به دکمه‌های رابط کاربری وابسته نیستند."
        }
        actions={
          adapter.mode === "local" ? (
            <Link href="/account" className="btn ghost sm">
              <ShieldCheck size={15} />
              حساب کاربری و دستگاه‌ها
            </Link>
          ) : undefined
        }
      />

      {warningMessage ? (
        <div className="alert" style={{ marginBottom: 16 }}>
          <span>{warningMessage}</span>
        </div>
      ) : null}

      <div className="g2" style={{ marginBottom: 16 }}>
        <article className="card">
          <div className="spread">
            <span className="ic" style={{ ["--c" as string]: "#6D5EF0" }}>
              <Crown />
            </span>
            <span className={`pill ${isPro ? "g" : "n"}`}>
              {permanent ? "حرفه‌ای دائمی" : PLAN_LABELS[planName]}
            </span>
          </div>
          <h3 style={{ marginTop: 12 }}>پلن فعلی: {PLAN_LABELS[planName]}</h3>
          {isPro ? (
            <p className="muted" style={{ fontSize: 13, lineHeight: 2 }}>
              {userRole !== "USER"
                ? "دسترسی مدیریتی شما به ابزارهای حرفه‌ای فعال است، اما این دسترسی اشتراک Pro محسوب نمی‌شود."
                : permanent
                  ? "نسخه حرفه‌ای دائمی برای این دستگاه شخصی با امضای دیجیتال معتبر فعال است."
                  : endsAt
                    ? `اشتراک شما تا ${formatJalali(endsAt)} فعال است.`
                    : "اشتراک شما بدون تاریخ پایان فعال است."}
            </p>
          ) : (
            <p className="muted" style={{ fontSize: 13, lineHeight: 2 }}>
              نسخه رایگان شامل مدیریت تراکنش‌ها، ۵ پاکت بودجه، ۳ هدف فعال و پرداخت‌های
              پایه است. در صورت پایان مدت Pro، تمام داده‌های قبلی شما بدون حذف حفظ
              می‌شوند.
            </p>
          )}

          {adapter.mode === "local" && deviceId ? (
            <>
              <div className="divider" />
              <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
                <span className="row" style={{ gap: 6 }}>
                  <Smartphone size={15} />
                  <small className="muted">شناسه این دستگاه:</small>
                </span>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={handleCopyDeviceId}
                >
                  <Copy size={14} />
                  کپی
                </button>
              </div>
              <div
                dir="ltr"
                style={{
                  fontFamily: "monospace",
                  fontSize: 12,
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: "var(--bg-soft, rgba(16,26,54,0.05))",
                  marginTop: 6,
                  wordBreak: "break-all",
                }}
              >
                {deviceId}
              </div>

              {!state.publicKeyConfigured ? (
                <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
                  کلید عمومی رسمی Ed25519 هنوز در این بیلد تنظیم نشده است (حالت پیش‌فرض
                  رایگان). برای فعال‌سازی آفلاین، بیلد موبایل باید با
                  <code dir="ltr"> NEXT_PUBLIC_MYFIN_LICENSE_PUBLIC_KEY </code>
                  ساخته شود.
                </p>
              ) : null}

              <form onSubmit={handleActivateToken} style={{ marginTop: 12 }}>
                <label className="fld">
                  <span>فعال‌سازی آفلاین با کد لایسنس (MYFIN1...)</span>
                  <textarea
                    rows={3}
                    dir="ltr"
                    value={tokenInput}
                    onChange={(event) => setTokenInput(event.target.value)}
                    placeholder="MYFIN1...."
                  />
                </label>
                <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button type="submit" className="btn sm" disabled={busy}>
                    <KeyRound size={14} />
                    ثبت و تأیید آفلاین
                  </button>
                  {isPro ? (
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={handleClearLicense}
                      disabled={busy}
                    >
                      <Trash2 size={14} />
                      حذف لایسنس
                    </button>
                  ) : null}
                </div>
              </form>

              <div style={{ marginTop: 12 }}>
                <label className="fld">
                  <span>آدرس سرور کنترل (اختیاری برای همگام‌سازی)</span>
                  <input
                    dir="ltr"
                    value={controlUrl}
                    onChange={(event) => setControlUrl(event.target.value)}
                    placeholder="https://control.example.com"
                  />
                </label>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={handleSyncOnline}
                  disabled={busy}
                  style={{ marginTop: 8 }}
                >
                  <RefreshCw size={14} />
                  دریافت / بررسی لایسنس از سرور
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="divider" />
              <p className="muted" style={{ fontSize: 12.5, lineHeight: 2 }}>
                پرداخت آنلاین در این نسخه فعال نیست و هیچ اشتراکی به‌صورت خودکار
                «پرداخت‌شده» علامت نمی‌خورد. فعال‌سازی حرفه‌ای به‌صورت دستی توسط مدیر
                پلتفرم انجام می‌شود و در تاریخچه اشتراک ثبت می‌گردد.
              </p>
              {userRole !== "USER" ? (
                <Link className="btn ghost" href="/admin">
                  <ShieldCheck size={16} />
                  مدیریت اشتراک کاربران
                </Link>
              ) : null}
            </>
          )}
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
        <h3>{adapter.mode === "local" ? "تضمین حفظ اطلاعات" : "تاریخچه اشتراک"}</h3>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
          {adapter.mode === "local"
            ? "در صورت پایان اشتراک Pro یا بازگشت به پلن رایگان، هیچ تراکنش، کیف‌پول، هدف، بدهی یا سندی قفل یا حذف نمی‌شود و تمامی داده‌ها در دیتابیس محلی دست‌نخورده باقی می‌مانند."
            : "هر تغییر پلن و تمدید به‌صورت رویداد ثبت می‌شود و در گزارش مدیریتی قابل بررسی است."}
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
