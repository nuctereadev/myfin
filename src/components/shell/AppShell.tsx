"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ChevronDown,
  Crown,
  LogOut,
  ShieldCheck,
  Menu,
  Settings,
  User as UserIcon,
  Zap,
} from "lucide-react";
import { NAV_ITEMS } from "@/lib/constants";
import type { Currency } from "@/lib/currency";
import { authClient } from "@/lib/auth-client";
import { useToast } from "@/components/providers/ToastProvider";
import { useModal } from "@/components/modals/ModalProvider";
import { NamedIcon } from "@/components/ui/Icon";
import { LogoMark } from "@/components/brand/Brand";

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
  preferences,
  notifications,
  children,
}: {
  user: { name: string; email: string; role: "USER" | "ADMIN" | "SUPER_ADMIN" };
  plan: "FREE" | "PRO";
  preferences: ShellPreferences;
  notifications: ShellNotification[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const { open } = useModal();
  const [signingOut, startSignOut] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [notifMenu, setNotifMenu] = useState(false);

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
    startSignOut(async () => {
      const result = await authClient.signOut();
      if (result.error) {
        toast("خروج از حساب انجام نشد", "error");
        return;
      }
      router.replace("/login");
      router.refresh();
    });
  }

  const initial = user.name.trim().charAt(0) || "؟";

  return (
    <>
      <div className="app">
        <aside className={`side${menuOpen ? " open" : ""}`} aria-label="منوی اصلی">
          <Link className="logo" href="/dashboard">
            <LogoMark />
            MyFin
          </Link>

          <nav className="nav">
            {NAV_ITEMS.map((item) => (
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

          <div className="gap" />

          <nav className="nav">
            {user.role !== "USER" ? (
              <Link href="/admin" className={isActive("/admin") ? "on" : undefined}>
                <ShieldCheck />
                پنل مدیریت
              </Link>
            ) : null}
            <Link
              href="/settings"
              className={isActive("/settings") ? "on" : undefined}
            >
              <Settings />
              تنظیمات
            </Link>
            <button type="button" onClick={signOut} disabled={signingOut}>
              <LogOut />
              {signingOut ? "در حال خروج…" : "خروج از حساب"}
            </button>
          </nav>

          <Link className="pro" href="/billing">
            <Crown />
            <b>{plan === "PRO" ? "اشتراک حرفه‌ای فعال" : "ارتقا به حرفه‌ای"}</b>
            <small>{plan === "PRO" ? "مدیریت اشتراک" : "امکانات بیشتر و نامحدود"}</small>
          </Link>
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
                <button type="button" onClick={signOut} disabled={signingOut}>
                  <LogOut />
                  خروج از حساب
                </button>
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

      <nav className="bottom" aria-label="ناوبری پایین">
        {NAV_ITEMS.slice(0, 2).map((item) => (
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

        {NAV_ITEMS.slice(2, 4).map((item) => (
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
  );
}
