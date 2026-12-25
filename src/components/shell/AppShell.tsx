"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ChevronDown,
  Crown,
  Eye,
  EyeOff,
  LogOut,
  ShieldCheck,
  Menu,
  Settings,
  User as UserIcon,
  Wallet,
  Zap,
} from "lucide-react";
import { NAV_ITEMS, PRO_NAV_ITEMS } from "@/lib/constants";
import { navItemEnabled } from "@/lib/feature-defs";
import { FloatingCalculator } from "@/components/pro/FloatingCalculator";
import { loadFloatingCalculatorState, saveFloatingCalculatorState, type FloatingCalculatorState } from "@/lib/calculator";
import { hasSeenCoach } from "@/lib/coach";
import { useCoach, type CoachStep } from "@/components/coach/CoachProvider";
import { currencyLabel, formatMoney } from "@/lib/currency";
import type { Currency } from "@/lib/currency";
import { useDataAdapter } from "@/lib/adapter/context";
import { walletDetailHref } from "@/lib/adapter/routes";
import { useToast } from "@/components/providers/ToastProvider";
import { useModal } from "@/components/modals/ModalContext";
import { NamedIcon } from "@/components/ui/Icon";
import { LogoMark } from "@/components/brand/Brand";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { useBalancePrivacy } from "@/components/providers/BalancePrivacyProvider";

export interface ShellNotification {
  id: string;
  icon: string;
  text: string;
  time: string;
  tone: "info" | "warn" | "ok";
}

export interface ShellPreferences {
  currency: Currency;
  hideBalance: boolean;
  reduceMotion: boolean;
}

export function AppShell({
  user,
  plan,
  features,
  primaryWallet,
  cashBalance,
  preferences,
  notifications,
  children,
}: {
  user: { name: string; email: string; role: "USER" | "ADMIN" | "SUPER_ADMIN" };
  plan: "FREE" | "PRO";
  /** Effective per-user module activation (defaults already merged in). */
  features?: Record<string, boolean>;
  primaryWallet: {
    id: string;
    name: string;
    balance: number;
    currency: string;
  } | null;
  /**
   * Cash balance shown when the account has no wallet yet (legacy data).
   * `null` means the wallet balance is the source of truth.
   */
  cashBalance: number | null;
  preferences: ShellPreferences;
  notifications: ShellNotification[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const adapter = useDataAdapter();
  const { toast } = useToast();
  const { open } = useModal();
  const [signingOut, startSignOut] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [notifMenu, setNotifMenu] = useState(false);
  // Start collapsed so the calculator never covers the page (or the mobile
  // sidebar) on first paint; desktop users get the full panel after mount.
  const [floatingCalc, setFloatingCalc] = useState<FloatingCalculatorState>({
    open: false,
    edge: null,
    position: null,
  });
  // Persisting must wait until the stored state has been applied; otherwise the
  // save effect writes the pre-hydration default and — under React StrictMode's
  // double effect invocation — that stale default gets re-read as the truth.
  const [calcHydrated, setCalcHydrated] = useState(false);
  const { hidden: hideWalletBalance, toggle: toggleHideBalance } = useBalancePrivacy();
  const currency = preferences.currency;
  const { startTour } = useCoach();
  const coachStartedRef = useRef(false);

  useEffect(() => {
    const stored = loadFloatingCalculatorState();
    if (stored) {
      setFloatingCalc({
        open: stored.open,
        edge: stored.edge,
        position: stored.position,
      });
    } else if (window.innerWidth > 900) {
      // On wide screens the panel is useful out of the box; on phones it stays
      // as a compact edge tab until the user asks for it.
      setFloatingCalc({ open: true, edge: null, position: null });
    }
    setCalcHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!calcHydrated) return;
    saveFloatingCalculatorState(floatingCalc);
  }, [calcHydrated, floatingCalc]);

  useEffect(() => {
    setMenuOpen(false);
    setUserMenu(false);
    setNotifMenu(false);
  }, [pathname]);

  useEffect(() => {
    document.body.classList.toggle("reduce-motion", preferences.reduceMotion);
    return () => document.body.classList.remove("reduce-motion");
  }, [preferences.reduceMotion]);

  useEffect(() => {
    if (!userMenu && !notifMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".dwrap")) return;
      setUserMenu(false);
      setNotifMenu(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [userMenu, notifMenu]);

  function isActive(href: string) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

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

  const initial = user.name.trim().charAt(0) || "؟";

  // Feature Management only reshapes the Pro experience; Free stays untouched.
  // Tasks are the exception: they are off for everyone until enabled from
  // Settings → تسک‌ها و یادآورها, so both plans honor that one switch.
  const visibleNav = (
    plan === "PRO" && features
      ? NAV_ITEMS.filter((item) => navItemEnabled(features, item.href))
      : NAV_ITEMS
  ).filter((item) => item.href !== "/tasks" || features?.tasks === true);
  const visibleProNav =
    plan === "PRO" && features
      ? PRO_NAV_ITEMS.filter((item) => navItemEnabled(features, item.href))
      : PRO_NAV_ITEMS;

  // Pro-only floating calculator (MiAD "Floating Calculator").
  const calculatorEnabled = plan === "PRO" && features?.calculator === true;

  // First-activation spotlight tour for the floating calculator. The tab is
  // easy to miss, so the tour blurs the page and walks the user through opening
  // (and, on phones, dragging/docking) the widget — once, ever.
  useEffect(() => {
    if (!calculatorEnabled || !calcHydrated || coachStartedRef.current) return;
    coachStartedRef.current = true;
    if (hasSeenCoach("calculator")) return;
    const steps: CoachStep[] = floatingCalc.open
      ? [
          {
            target: ".fc-panel",
            title: "محاسبه‌گر شناور",
            description:
              "این محاسبه‌گر شناور است؛ آن را از نوار بالایی بگیرید و بکشید تا جابه‌جا شود. برای جمع‌کردن، آن را به لبهٔ صفحه بکشید و برای بستن از دکمهٔ × استفاده کنید.",
          },
        ]
      : [
          {
            target: ".fc-tab",
            waitForClick: true,
            title: "محاسبه‌گر شناور",
            description:
              "برای باز کردن محاسبه‌گر، روی این دکمهٔ کنار صفحه بزنید.",
          },
          {
            target: ".fc-panel",
            title: "محاسبه‌گر شناور",
            description:
              "این محاسبه‌گر شناور است؛ آن را بگیرید و بکشید تا جابه‌جا شود. برای جمع‌کردن، آن را به لبهٔ صفحه بکشید.",
          },
        ];
    startTour({ id: "calculator", steps });
  }, [calculatorEnabled, calcHydrated, floatingCalc.open, startTour]);

  return (
    <>
      <div className="app">
        <aside className={`side${menuOpen ? " open" : ""}`} aria-label="منوی اصلی">
          <div className="side-scroll">
            <Link className="logo" href="/dashboard">
              <LogoMark />
              MyFin
            </Link>

            <nav className="nav">
              {visibleNav.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={isActive(item.href) ? "on" : undefined}
                >
                  <NamedIcon name={item.icon} />
                  {item.label}
                </Link>
              ))}
            </nav>

            {plan === "PRO" && visibleProNav.length > 0 ? (
              <>
                <div className="nav-sep">ابزارهای حرفه‌ای</div>
                <nav className="nav">
                  {visibleProNav.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={isActive(item.href) ? "on" : undefined}
                    >
                      <NamedIcon name={item.icon} />
                      {item.label}
                    </Link>
                  ))}
                </nav>
              </>
            ) : null}

            <div className="gap" />

            <nav className="nav">
              {user.role !== "USER" ? (
                <Link href="/admin" className={isActive("/admin") ? "on" : undefined}>
                  <ShieldCheck />
                  پنل مدیریت
                </Link>
              ) : null}
              {adapter.mode === "local" ? (
                <Link
                  href="/account"
                  className={isActive("/account") ? "on" : undefined}
                >
                  <UserIcon />
                  حساب کاربری و لایسنس
                </Link>
              ) : null}
              <Link
                href="/settings"
                className={isActive("/settings") ? "on" : undefined}
              >
                <Settings />
                تنظیمات
              </Link>
              {adapter.signOut ? (
                <button type="button" onClick={signOut} disabled={signingOut}>
                  <LogOut />
                  {signingOut ? "در حال خروج…" : "خروج از حساب"}
                </button>
              ) : null}
            </nav>
          </div>

          <section className="side-account" aria-label="کیف پول و اشتراک">
            <div className="side-account-wallet">
              {primaryWallet || cashBalance !== null ? (
                <>
                  {primaryWallet ? (
                    <button
                      type="button"
                      className="side-account-main"
                      onClick={() =>
                        router.push(walletDetailHref(primaryWallet.id, adapter.mode))
                      }
                      title="مشاهده جزئیات کیف پول"
                    >
                      <span className="side-account-label">
                        <Wallet size={12} aria-hidden="true" />
                        <span>{primaryWallet.name}</span>
                      </span>
                      <span
                        className="side-account-amount"
                        aria-label={hideWalletBalance ? "موجودی پنهان است" : undefined}
                      >
                        <b
                          dir="ltr"
                          className={hideWalletBalance ? "blurred" : undefined}
                          aria-hidden={hideWalletBalance || undefined}
                        >
                          {formatMoney(primaryWallet.balance, currency)}
                        </b>
                        <em>{currencyLabel(currency)}</em>
                      </span>
                    </button>
                  ) : (
                    <div className="side-account-main">
                      <span className="side-account-label">
                        <Wallet size={12} aria-hidden="true" />
                        <span>موجودی نقدی</span>
                      </span>
                      <span
                        className="side-account-amount"
                        aria-label={hideWalletBalance ? "موجودی پنهان است" : undefined}
                      >
                        <b
                          dir="ltr"
                          className={hideWalletBalance ? "blurred" : undefined}
                          aria-hidden={hideWalletBalance || undefined}
                        >
                          {formatMoney(cashBalance ?? 0, currency)}
                        </b>
                        <em>{currencyLabel(currency)}</em>
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    className="side-account-eye"
                    onClick={toggleHideBalance}
                    aria-label={hideWalletBalance ? "نمایش موجودی" : "مخفی کردن موجودی"}
                  >
                    {hideWalletBalance ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </>
              ) : (
                <div className="side-account-empty">موجودی فعلی ثبت نشده است</div>
              )}
            </div>

            <div className="side-account-plan">
              <div className="side-account-plan-row">
                <span className={`side-account-badge ${plan === "PRO" ? "pro" : "free"}`}>
                  {plan === "PRO" ? <Crown size={11} aria-hidden="true" /> : null}
                  {plan === "PRO" ? "حرفه‌ای" : "رایگان"}
                </span>
                <Link
                  className={`side-account-action ${plan === "PRO" ? "quiet" : "primary"}`}
                  href="/billing"
                  aria-label={plan === "PRO" ? "مدیریت اشتراک" : "ارتقا به حرفه‌ای"}
                >
                  {plan === "PRO" ? "مدیریت اشتراک" : "ارتقا به حرفه‌ای"}
                </Link>
              </div>
            </div>
          </section>
        </aside>

        <div
          className={`scrim${menuOpen ? " open" : ""}`}
          onClick={() => setMenuOpen(false)}
        />

        <main className="main">
          <header className="top">
            <button
              className="ib mob"
              onClick={() => setMenuOpen(true)}
              aria-label="منو"
            >
              <Menu />
            </button>

            <Link className="mlogo" href="/dashboard">
              <LogoMark />
              MyFin
            </Link>

            <div className="dwrap user">
              <button
                className="who"
                onClick={() => {
                  setUserMenu((value) => !value);
                  setNotifMenu(false);
                }}
                aria-haspopup="true"
                aria-expanded={userMenu}
              >
                <span className="av">{initial}</span>
                <b>{user.name}</b>
                <ChevronDown />
              </button>
              <div className={`dd${userMenu ? " open" : ""}`}>
                {user.role !== "USER" ? (
                  <Link href="/admin">
                    <ShieldCheck />
                    پنل مدیریت
                  </Link>
                ) : null}
                <Link href="/settings">
                  <UserIcon />
                  پروفایل
                </Link>
                <Link href="/settings">
                  <Settings />
                  تنظیمات
                </Link>
                {adapter.signOut ? (
                  <button type="button" onClick={signOut} disabled={signingOut}>
                    <LogOut />
                    خروج از حساب
                  </button>
                ) : null}
              </div>
            </div>

            <div className="dwrap">
              <button
                className="ib bell"
                aria-label="اعلان‌ها"
                aria-haspopup="true"
                aria-expanded={notifMenu}
                onClick={() => {
                  setNotifMenu((value) => !value);
                  setUserMenu(false);
                }}
              >
                <Bell />
                {notifications.length > 0 ? <span className="dot" /> : null}
              </button>
              <div className={`dd notif-dd${notifMenu ? " open" : ""}`}>
                <h4>اعلان‌ها</h4>
                <div className="notif-list">
                  {notifications.length === 0 ? (
                    <div className="dd-empty">
                      <Bell />
                      <span>هیچ اعلانی ندارید</span>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <p key={item.id}>
                        <NamedIcon name={item.icon} />
                        <span>
                          {item.text}
                          <small>{item.time}</small>
                        </span>
                      </p>
                    ))
                  )}
                </div>
              </div>
            </div>
          </header>

          <div className="page" key={pathname}>
            {children}
          </div>
        </main>
      </div>

      {calculatorEnabled ? (
        <FloatingCalculator
          open={floatingCalc.open}
          edge={floatingCalc.edge}
          position={floatingCalc.position}
          onClose={(edge, position) =>
            setFloatingCalc({ open: false, edge, position })
          }
          onRestore={() =>
            setFloatingCalc((current) => ({ ...current, open: true }))
          }
          onPositionChange={(position) =>
            setFloatingCalc((current) =>
              current.open ? { ...current, position } : current,
            )
          }
          onEdgeChange={(edge) =>
            setFloatingCalc((current) => ({ ...current, edge }))
          }
        />
      ) : null}

      <nav className="bottom" aria-label="ناوبری پایین">
        {visibleNav.slice(0, 2).map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={isActive(item.href) ? "on" : undefined}
          >
            <NamedIcon name={item.icon} />
            {item.label}
          </Link>
        ))}

        <button
          type="button"
          className="fab"
          aria-label="ثبت تراکنش"
          onClick={() => open({ kind: "transaction" })}
        >
          <Zap />
        </button>

        {visibleNav.slice(2, 4).map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={isActive(item.href) ? "on" : undefined}
          >
            <NamedIcon name={item.icon} />
            {item.label}
          </Link>
        ))}
      </nav>

      {adapter.mode === "web" ? <InstallPrompt /> : null}
    </>
  );
}
