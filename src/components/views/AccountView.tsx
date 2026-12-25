"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  Download,
  KeyRound,
  LogIn,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserPlus,
  WifiOff,
} from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/providers/ToastProvider";
import { useDataAdapter } from "@/lib/adapter/context";
import { formatJalali } from "@/lib/format";
import {
  evaluateLocalLicense,
  getLocalDeviceId,
  loadConfiguredControlPlaneUrl,
  setConfiguredControlPlaneUrl,
} from "@/lib/licensing/client-store";
import type { VerifiedLicenseResult } from "@/lib/licensing/types";
import { getLocalClientStore } from "@/lib/local/client-store";
import { PLAN_LABELS } from "@/lib/plan-defs";
import {
  cancelPendingAccountSwitch,
  confirmEmailVerificationCode,
  confirmPasswordReset,
  confirmPendingAccountSwitch,
  deactivateCurrentDeviceLicense,
  fetchRemoteAccountProfile,
  loginWithEmail,
  logoutAccount,
  readAuthSession,
  refreshLicenseAndConfig,
  registerWithEmail,
  requestEmailVerificationCode,
  requestPasswordRecovery,
  setGuestModeDismissed,
  subscribeAuthChange,
  type AccountProfileOverview,
  type LocalAuthSession,
  type PendingAccountSwitch,
} from "@/lib/licensing/account-client";

type AuthTab = "login" | "register" | "forgot" | "reset";

function licenseReasonLabel(reason?: string): { text: string; tone: "g" | "y" | "r" | "n" } {
  switch (reason) {
    case "permanent_owner":
      return { text: "فعال (حرفه‌ای دائمی)", tone: "g" };
    case "valid":
      return { text: "فعال و معتبر", tone: "g" };
    case "expired":
      return { text: "منقضی‌شده (حفظ داده‌ها)", tone: "y" };
    case "offline_grace_expired":
      return { text: "نیازمند بررسی آنلاین دوره‌ای", tone: "y" };
    case "revoked":
      return { text: "لغو یا تعلیق‌شده", tone: "r" };
    case "clock_rollback":
      return { text: "ناسازگاری ساعت دستگاه", tone: "r" };
    case "device_mismatch":
      return { text: "متعلق به دستگاه دیگر", tone: "r" };
    case "account_mismatch":
      return { text: "متعلق به حساب دیگر", tone: "r" };
    case "invalid_signature":
      return { text: "امضای نامعتبر", tone: "r" };
    default:
      return { text: "بدون لایسنس Pro (رایگان)", tone: "n" };
  }
}

function formatDateTimeFa(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const datePart = formatJalali(iso);
  const timePart = d.toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
  return `${datePart} — ${timePart}`;
}

export function AccountView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const adapter = useDataAdapter();
  const { toast } = useToast();

  const initialTabParam = searchParams.get("mode");
  const initialTab: AuthTab =
    initialTabParam === "register"
      ? "register"
      : initialTabParam === "forgot"
        ? "forgot"
        : "login";

  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [session, setSession] = useState<LocalAuthSession | null>(null);
  const [profile, setProfile] = useState<AccountProfileOverview | null>(null);
  const [licenseResult, setLicenseResult] = useState<VerifiedLicenseResult | null>(null);
  const [deviceId, setDeviceId] = useState("");
  const [controlUrl, setControlUrl] = useState("");

  // Form states
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [deviceLabel, setDeviceLabel] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const [devVerifyHint, setDevVerifyHint] = useState<string | null>(null);
  const [devResetHint, setDevResetHint] = useState<string | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<PendingAccountSwitch | null>(null);

  const loadState = useCallback(async () => {
    const [sess, dev, lic, url] = await Promise.all([
      readAuthSession(),
      getLocalDeviceId(),
      evaluateLocalLicense(),
      loadConfiguredControlPlaneUrl(),
    ]);
    setSession(sess);
    setDeviceId(dev);
    setLicenseResult(lic);
    if (url) setControlUrl((prev) => prev || url);
    setLoading(false);

    if (sess) {
      const profRes = await fetchRemoteAccountProfile(url || undefined);
      if (profRes.ok) {
        setProfile(profRes.profile);
      }
    } else {
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    void loadState();
    return subscribeAuthChange(() => {
      void loadState();
    });
  }, [loadState]);

  async function handleSaveServerUrl() {
    await setConfiguredControlPlaneUrl(controlUrl);
    toast("آدرس سرور در حافظه امن ذخیره شد");
  }

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await loginWithEmail({
        email,
        password,
        deviceLabel: deviceLabel || undefined,
        baseUrl: controlUrl || undefined,
      });
      if (!res.ok) {
        if (res.accountSwitchConflict) {
          setPendingSwitch(res.accountSwitchConflict);
          return;
        }
        toast(res.error, "error");
        return;
      }
      setPassword("");
      toast("ورود با موفقیت انجام شد و نشست شما امن ذخیره گردید");
      adapter.refresh();
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await registerWithEmail({
        name,
        email,
        password,
        deviceLabel: deviceLabel || undefined,
        baseUrl: controlUrl || undefined,
      });
      if (!res.ok) {
        if (res.accountSwitchConflict) {
          setPendingSwitch(res.accountSwitchConflict);
          return;
        }
        toast(res.error, "error");
        return;
      }
      setPassword("");
      toast("حساب کاربری ایجاد و فعال شد");
      adapter.refresh();
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function handleForgot(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await requestPasswordRecovery({
        email,
        baseUrl: controlUrl || undefined,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(res.message);
      if (res.debugToken) {
        setDevResetHint(res.debugToken);
        setResetToken(res.debugToken);
      }
      setTab("reset");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await confirmPasswordReset({
        email,
        token: resetToken,
        newPassword,
        baseUrl: controlUrl || undefined,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(res.message);
      setResetToken("");
      setNewPassword("");
      setDevResetHint(null);
      setTab("login");
    } finally {
      setBusy(false);
    }
  }

  async function handleContinueWithoutAccount() {
    await setGuestModeDismissed(true);
    toast("حالت کاملاً آفلاین بدون نیاز به حساب فعال است");
    router.push("/dashboard");
  }

  async function handleSwitchChoice(mode: "keep" | "backup_then_keep" | "cancel") {
    if (!pendingSwitch) return;
    setBusy(true);
    try {
      if (mode === "cancel") {
        await cancelPendingAccountSwitch(pendingSwitch);
        setPendingSwitch(null);
        toast("ورود لغو شد؛ حساب و داده‌های قبلی دست‌نخورده ماندند");
        return;
      }
      if (mode === "backup_then_keep") {
        const store = await getLocalClientStore();
        const backup = await store.exportJsonBackup();
        const blob = new Blob([JSON.stringify(backup, null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `myfin-backup-${new Date().toISOString().slice(0, 10)}.json`;
        anchor.click();
        URL.revokeObjectURL(url);
      }
      const res = await confirmPendingAccountSwitch(pendingSwitch);
      setPendingSwitch(null);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      setPassword("");
      toast("ورود انجام شد و تمام داده‌های محلی دستگاه حفظ شدند");
      adapter.refresh();
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshLicense() {
    setBusy(true);
    try {
      const res = await refreshLicenseAndConfig({
        baseUrl: controlUrl || undefined,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast("وضعیت حساب و لایسنس با امضای Ed25519 به‌روزرسانی شد");
      adapter.refresh();
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestVerification() {
    setBusy(true);
    try {
      const res = await requestEmailVerificationCode(controlUrl || undefined);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(res.message);
      if (res.debugCode) {
        setDevVerifyHint(res.debugCode);
        setVerifyCode(res.debugCode);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmVerification(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await confirmEmailVerificationCode({
        code: verifyCode,
        baseUrl: controlUrl || undefined,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast("ایمیل شما با موفقیت تأیید شد");
      setVerifyCode("");
      setDevVerifyHint(null);
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeactivateDevice() {
    setBusy(true);
    try {
      const res = await deactivateCurrentDeviceLicense(controlUrl || undefined);
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(res.message);
      adapter.refresh();
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      const res = await logoutAccount({ baseUrl: controlUrl || undefined });
      toast(
        res.serverNotified
          ? "خروج انجام شد؛ تمام داده‌های مالی محلی دست‌نخورده باقی ماندند"
          : "خروج آفلاین انجام شد؛ توکن‌ها پاک شدند و داده‌های محلی حفظ شدند",
      );
      adapter.refresh();
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} کپی شد`);
    } catch {
      toast("کپی در کلیپ‌بورد ممکن نشد", "error");
    }
  }

  if (loading) return null;

  const snap = licenseResult?.snapshot;
  const badge = licenseReasonLabel(snap?.reason);
  const currentPlanLabel = licenseResult?.permanent
    ? "حرفه‌ای دائمی"
    : PLAN_LABELS[snap?.plan ?? "FREE"];

  return (
    <div>
      <PageHeader
        title="حساب کاربری و لایسنس"
        subtitle="هویت متمرکز حساب و وضعیت Pro؛ تمام داده‌های مالی منحصراً در دیتابیس رمزگذاری‌شده گوشی باقی می‌مانند."
        actions={
          <Link href="/billing" className="btn ghost sm">
            <Crown size={15} />
            صفحه اشتراک و مقایسه پلن‌ها
          </Link>
        }
      />

      {pendingSwitch ? (
        <section className="card" style={{ marginBottom: 16, borderColor: "var(--warn, #e69d00)" }}>
          <div className="row" style={{ gap: 8, marginBottom: 8 }}>
            <AlertTriangle size={18} />
            <h3>هشدار حفظ داده‌های مالی محلی پیش از تغییر حساب</h3>
          </div>
          <p className="muted" style={{ fontSize: 13, lineHeight: 2 }}>
            روی این گوشی داده‌های مالی متعلق به حساب قبلی (
            <strong dir="ltr">{pendingSwitch.previousAccount?.email ?? "محلی"}</strong>) وجود دارد.
            سیستم هرگز داده‌های مالی شما را هنگام تعویض حساب حذف یا با سرور ترکیب نمی‌کند. لطفاً
            نحوه ادامه با حساب جدید (<strong dir="ltr">{pendingSwitch.nextSession.email}</strong>) را انتخاب کنید:
          </p>
          <div className="row" style={{ gap: 12, marginTop: 10, flexWrap: "wrap" }}>
            <span className="pill n">تراکنش: {pendingSwitch.financialSummary.transactions}</span>
            <span className="pill n">کیف پول: {pendingSwitch.financialSummary.wallets}</span>
            <span className="pill n">بودجه: {pendingSwitch.financialSummary.budgets}</span>
            <span className="pill n">هدف و بدهی: {pendingSwitch.financialSummary.goals + pendingSwitch.financialSummary.debts}</span>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn sm"
              disabled={busy}
              onClick={() => handleSwitchChoice("keep")}
            >
              <Database size={14} />
              حفظ داده‌های محلی و ورود با حساب جدید
            </button>
            <button
              type="button"
              className="btn ghost sm"
              disabled={busy}
              onClick={() => handleSwitchChoice("backup_then_keep")}
            >
              <Download size={14} />
              دانلود پشتیبان JSON و ادامه
            </button>
            <button
              type="button"
              className="btn ghost sm"
              disabled={busy}
              onClick={() => handleSwitchChoice("cancel")}
            >
              انصراف
            </button>
          </div>
        </section>
      ) : null}

      <div className="g2" style={{ marginBottom: 16 }}>
        <section className="card">
          {session ? (
            <>
              <div className="spread">
                <div>
                  <h3>{session.name}</h3>
                  <small dir="ltr" className="muted">
                    {session.email}
                  </small>
                </div>
                <span className={`pill ${session.emailVerified ? "g" : "y"}`}>
                  {session.emailVerified ? "ایمیل تأییدشده" : "ایمیل در انتظار تأیید"}
                </span>
              </div>

              <div className="divider" />

              <div className="row spread" style={{ marginBottom: 8 }}>
                <span className="muted">شناسه حساب (Account ID)</span>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => copyText(session.accountId, "شناسه حساب")}
                >
                  <Copy size={13} />
                  <span dir="ltr" style={{ fontFamily: "monospace", fontSize: 12 }}>
                    {session.accountId.slice(0, 12)}…
                  </span>
                </button>
              </div>
              <div className="row spread" style={{ marginBottom: 8 }}>
                <span className="muted">وضعیت احراز هویت</span>
                <span className="pill g">احراز هویت‌شده (Android Keystore)</span>
              </div>
              <div className="row spread" style={{ marginBottom: 8 }}>
                <span className="muted">وضعیت ایمیل</span>
                <span>{session.emailVerified ? "تأییدشده" : "تأییدنشده"}</span>
              </div>

              {!session.emailVerified ? (
                <div
                  style={{
                    marginTop: 12,
                    padding: 12,
                    borderRadius: 10,
                    background: "var(--bg-soft, rgba(16,26,54,0.05))",
                  }}
                >
                  <div className="spread" style={{ marginBottom: 8 }}>
                    <strong style={{ fontSize: 13 }}>تأیید ایمیل حساب</strong>
                    <button
                      type="button"
                      className="btn ghost sm"
                      disabled={busy}
                      onClick={handleRequestVerification}
                    >
                      <MailCheck size={14} />
                      ارسال کد تأیید
                    </button>
                  </div>
                  {devVerifyHint ? (
                    <p className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
                      کد محیط توسعه: <strong dir="ltr">{devVerifyHint}</strong>
                    </p>
                  ) : null}
                  <form onSubmit={handleConfirmVerification} className="row" style={{ gap: 8 }}>
                    <input
                      dir="ltr"
                      placeholder="کد ۶ رقمی"
                      value={verifyCode}
                      onChange={(e) => setVerifyCode(e.target.value)}
                      required
                    />
                    <button type="submit" className="btn sm" disabled={busy}>
                      تأیید
                    </button>
                  </form>
                </div>
              ) : null}

              <div className="divider" />

              <p className="muted" style={{ fontSize: 12, lineHeight: 1.9, marginBottom: 10 }}>
                خروج از حساب تنها توکن‌های دسترسی را از حافظه امن پاک می‌کند؛ تمامی تراکنش‌ها،
                کیف‌پول‌ها و داده‌های مالی شما در SQLite رمزگذاری‌شده گوشی باقی می‌مانند و بدون
                اینترنت نیز به کار ادامه می‌دهید.
              </p>

              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={busy}
                  onClick={handleLogout}
                >
                  <LogOut size={14} />
                  خروج از حساب (حفظ داده‌های محلی)
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="spread" style={{ marginBottom: 12 }}>
                <h3>ورود یا ساخت حساب MyFin</h3>
                <span className="pill n">حالت فعلی: آفلاین بدون حساب</span>
              </div>

              <div className="row" style={{ gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`btn sm ${tab === "login" ? "" : "ghost"}`}
                  onClick={() => setTab("login")}
                >
                  <LogIn size={14} />
                  ورود
                </button>
                <button
                  type="button"
                  className={`btn sm ${tab === "register" ? "" : "ghost"}`}
                  onClick={() => setTab("register")}
                >
                  <UserPlus size={14} />
                  ساخت حساب
                </button>
                <button
                  type="button"
                  className={`btn sm ${tab === "forgot" || tab === "reset" ? "" : "ghost"}`}
                  onClick={() => setTab("forgot")}
                >
                  <KeyRound size={14} />
                  فراموشی رمز
                </button>
              </div>

              {tab === "login" ? (
                <form onSubmit={handleLogin}>
                  <label className="fld">
                    <span>ایمیل حساب کاربری (مشترک با نسخه وب)</span>
                    <input
                      type="email"
                      dir="ltr"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </label>
                  <label className="fld">
                    <span>رمز عبور</span>
                    <input
                      type="password"
                      dir="ltr"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  <label className="fld">
                    <span>نام نمایشی دستگاه (اختیاری)</span>
                    <input
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      placeholder="مثلاً گوشی شخصی من"
                    />
                  </label>
                  <button type="submit" className="btn" disabled={busy}>
                    <LogIn size={15} />
                    ورود به حساب
                  </button>
                </form>
              ) : null}

              {tab === "register" ? (
                <form onSubmit={handleRegister}>
                  <label className="fld">
                    <span>نام و نام خانوادگی</span>
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="مثلاً علی رضایی"
                    />
                  </label>
                  <label className="fld">
                    <span>ایمیل</span>
                    <input
                      type="email"
                      dir="ltr"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </label>
                  <label className="fld">
                    <span>رمز عبور (حداقل ۸ کاراکتر)</span>
                    <input
                      type="password"
                      dir="ltr"
                      minLength={8}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  <label className="fld">
                    <span>نام دستگاه (اختیاری)</span>
                    <input
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      placeholder="مثلاً Galaxy S24"
                    />
                  </label>
                  <button type="submit" className="btn" disabled={busy}>
                    <UserPlus size={15} />
                    ایجاد حساب کاربری
                  </button>
                </form>
              ) : null}

              {tab === "forgot" ? (
                <form onSubmit={handleForgot}>
                  <label className="fld">
                    <span>ایمیل حساب</span>
                    <input
                      type="email"
                      dir="ltr"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </label>
                  <button type="submit" className="btn" disabled={busy}>
                    ارسال توکن بازیابی رمز
                  </button>
                </form>
              ) : null}

              {tab === "reset" ? (
                <form onSubmit={handleResetPassword}>
                  {devResetHint ? (
                    <p className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                      توکن محیط توسعه: <strong dir="ltr">{devResetHint}</strong>
                    </p>
                  ) : null}
                  <label className="fld">
                    <span>توکن بازیابی رمز</span>
                    <input
                      dir="ltr"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                    />
                  </label>
                  <label className="fld">
                    <span>رمز عبور جدید (حداقل ۸ کاراکتر)</span>
                    <input
                      type="password"
                      dir="ltr"
                      minLength={8}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="btn" disabled={busy}>
                    ثبت رمز عبور جدید
                  </button>
                </form>
              ) : null}

              <div className="divider" />

              <button
                type="button"
                className="btn ghost"
                style={{ width: "100%" }}
                onClick={handleContinueWithoutAccount}
              >
                <WifiOff size={15} />
                ادامه بدون حساب کاربری (کاملاً آفلاین)
              </button>
            </>
          )}
        </section>

        <section className="card">
          <div className="spread">
            <span className="row" style={{ gap: 8 }}>
              <ShieldCheck size={18} />
              <h3>وضعیت لایسنس و دستگاه</h3>
            </span>
            <span className={`pill ${badge.tone}`}>{badge.text}</span>
          </div>

          <div className="divider" />

          <div className="row spread" style={{ marginBottom: 8 }}>
            <span className="muted">پلن فعلی</span>
            <strong>{currentPlanLabel}</strong>
          </div>
          <div className="row spread" style={{ marginBottom: 8 }}>
            <span className="muted">تاریخ انقضای لایسنس</span>
            <span>
              {licenseResult?.permanent
                ? "دائمی"
                : snap?.expiresAt
                  ? formatJalali(snap.expiresAt)
                  : "—"}
            </span>
          </div>
          <div className="row spread" style={{ marginBottom: 8 }}>
            <span className="muted">آخرین اعتبارسنجی موفق</span>
            <span>{formatDateTimeFa(snap?.lastVerifiedAt)}</span>
          </div>
          <div className="row spread" style={{ marginBottom: 8 }}>
            <span className="muted">شناسه دستگاه</span>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => copyText(deviceId, "شناسه دستگاه")}
            >
              <Smartphone size={13} />
              <span dir="ltr" style={{ fontFamily: "monospace", fontSize: 11.5 }}>
                {deviceId ? `${deviceId.slice(0, 18)}…` : "—"}
              </span>
            </button>
          </div>

          {licenseResult?.warningMessage ? (
            <div className="alert" style={{ marginTop: 10, fontSize: 12.5 }}>
              {licenseResult.warningMessage}
            </div>
          ) : null}

          <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn sm"
              disabled={busy}
              onClick={handleRefreshLicense}
            >
              <RefreshCw size={14} />
              به‌روزرسانی و بررسی لایسنس
            </button>
            {session ? (
              <button
                type="button"
                className="btn ghost sm"
                disabled={busy}
                onClick={handleDeactivateDevice}
              >
                غیرفعال‌سازی این دستگاه
              </button>
            ) : null}
          </div>

          <div className="divider" />

          <label className="fld">
            <span>آدرس سرور حساب و لایسنس (فقط HTTPS)</span>
            <div className="row" style={{ gap: 8 }}>
              <input
                dir="ltr"
                value={controlUrl}
                onChange={(e) => setControlUrl(e.target.value)}
                placeholder="https://account.myfin.ir"
              />
              <button type="button" className="btn ghost sm" onClick={handleSaveServerUrl}>
                ذخیره
              </button>
            </div>
          </label>

          {profile?.devices && profile.devices.length > 0 ? (
            <>
              <div className="divider" />
              <h4 style={{ marginBottom: 8 }}>دستگاه‌های ثبت‌شده در حساب ({profile.devices.length})</h4>
              <div style={{ display: "grid", gap: 6 }}>
                {profile.devices.map((d) => (
                  <div
                    key={d.deviceId}
                    className="row spread"
                    style={{
                      fontSize: 12,
                      padding: "6px 8px",
                      borderRadius: 8,
                      background: "var(--bg-soft, rgba(16,26,54,0.04))",
                    }}
                  >
                    <span>
                      {d.label || d.platform}{" "}
                      {d.deviceId === deviceId ? (
                        <CheckCircle2 size={12} style={{ display: "inline", verticalAlign: "middle" }} />
                      ) : null}
                    </span>
                    <span dir="ltr" className="muted" style={{ fontFamily: "monospace" }}>
                      {d.revokedAt || d.deactivatedAt ? "غیرفعال" : d.deviceId.slice(0, 14) + "…"}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </section>
      </div>

      <article className="card flat">
        <h3>مرز حریم خصوصی داده‌های مالی</h3>
        <p className="muted" style={{ fontSize: 12.5, lineHeight: 2, marginTop: 6 }}>
          حساب کاربری و اشتراک Pro تنها برای احراز هویت و صدور لایسنس امضاشده Ed25519 به سرور
          متصل می‌شوند. هیچ تراکنش، کیف‌پول، بودجه، بدهی، سند یا گزارش مالی هرگز به سرور حساب
          ارسال نمی‌گردد و همیشه روی دیتابیس SQLCipher همین گوشی باقی می‌ماند.
        </p>
      </article>
    </div>
  );
}
