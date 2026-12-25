"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { KeyRound, LogIn, UserPlus, WifiOff } from "lucide-react";
import { notificationEnabled } from "@/lib/local/reference";
import { getLocalClientStore, subscribeLocalStore } from "@/lib/local/client-store";
import { initLocalLicenseProvider } from "@/lib/licensing/client-store";
import {
  isGuestModeDismissed,
  readAuthSession,
  refreshLicenseAndConfig,
  setGuestModeDismissed,
  subscribeAuthChange,
  type LocalAuthSession,
} from "@/lib/licensing/account-client";
import type { LocalStore } from "@/lib/local/store";
import { ModalProvider } from "@/components/modals/ModalProvider";
import { LocalAdapterProvider, readLocalProfileName } from "@/lib/adapter/local-adapter";
import { BalancePrivacyProvider } from "@/components/providers/BalancePrivacyProvider";
import { ThemeApplier } from "@/components/providers/ThemeApplier";
import { AppShell } from "@/components/shell/AppShell";

type ShellSnapshot = Awaited<ReturnType<LocalStore["getShellSnapshot"]>>;

/**
 * Local shell for Android/offline routes: reads everything from on-device
 * encrypted SQLite, upgrades on local store events, and hosts all feature modals
 * without touching Prisma or server actions.
 */
export function LocalAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<ShellSnapshot | null>(null);
  const [profileName, setProfileName] = useState<string>("کاربر محلی");
  const [authSession, setAuthSession] = useState<LocalAuthSession | null>(null);
  const [guestMode, setGuestMode] = useState<boolean>(true);
  const [authLoaded, setAuthLoaded] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    initLocalLicenseProvider();
    let active = true;
    let unsubscribe: (() => void) | null = null;
    let unsubscribeAuth: (() => void) | null = null;
    let loading = false;
    let rerun = false;

    const loadAuth = async (silentSync = false) => {
      const [sess, dismissed] = await Promise.all([
        readAuthSession(),
        isGuestModeDismissed(),
      ]);
      if (!active) return;
      setAuthSession(sess);
      setGuestMode(dismissed);
      setAuthLoaded(true);

      if (silentSync && sess) {
        void refreshLicenseAndConfig().catch(() => undefined);
      }
    };

    const refresh = () => {
      if (loading) {
        rerun = true;
        return;
      }
      loading = true;
      setProfileName(readLocalProfileName());
      getLocalClientStore()
        .then((store) => store.getShellSnapshot())
        .then((next) => {
          if (active) setSnapshot(next);
        })
        .catch((cause) => {
          if (active) {
            setError(
              cause instanceof Error
                ? cause.message
                : "پایگاه داده محلی در این دستگاه در دسترس نیست",
            );
          }
        })
        .finally(() => {
          loading = false;
          if (rerun && active) {
            rerun = false;
            refresh();
          }
        });
    };

    unsubscribe = subscribeLocalStore(() => {
      refresh();
    });
    unsubscribeAuth = subscribeAuthChange(() => {
      void loadAuth(false);
    });
    void loadAuth(true);
    refresh();

    return () => {
      active = false;
      unsubscribe?.();
      unsubscribeAuth?.();
    };
  }, []);

  if (error) {
    return (
      <div className="page">
        <div className="card flat">
          <p className="muted" style={{ padding: 16 }}>
            {error}
          </p>
        </div>
      </div>
    );
  }
  if (!snapshot) return null;

  const notifications = snapshot.notifications.filter((item) =>
    notificationEnabled(snapshot.features, item.id),
  );

  const isAccountRoute = pathname === "/account" || pathname === "/account/";
  const showFirstLaunchOnboarding =
    authLoaded && !authSession && !guestMode && !isAccountRoute;

  const displayName = authSession?.name || profileName;
  const displayEmail = authSession?.email || "";

  return (
    <LocalAdapterProvider>
      <ThemeApplier
        theme={snapshot.settings.themeName}
        mode={snapshot.settings.themeMode}
      />
      <ModalProvider
        currency={snapshot.settings.currency}
        categories={snapshot.categories}
        wallets={snapshot.walletOptions}
        advancedTransactions={snapshot.entitlements.advancedTransactionTypes}
        multipleWallets={snapshot.entitlements.multipleWallets}
        thirdPartyPurchases={snapshot.entitlements.thirdPartyPurchases}
      >
        <BalancePrivacyProvider
          initialHidden={snapshot.settings.hideBalance}
          persist={async (next) => {
            const store = await getLocalClientStore();
            await store.settings.setHideBalance(next);
          }}
        >
          <AppShell
            user={{
              name: displayName,
              email: displayEmail,
              role: authSession?.role ?? "USER",
            }}
            plan={snapshot.entitlements.plan}
            features={snapshot.features}
            preferences={{
              currency: snapshot.settings.currency,
              hideBalance: snapshot.settings.hideBalance,
              reduceMotion: snapshot.settings.reduceMotion,
            }}
            notifications={notifications}
            cashBalance={snapshot.cashBalance}
            primaryWallet={snapshot.primaryWallet}
          >
            {showFirstLaunchOnboarding ? (
              <section
                className="card"
                style={{
                  maxWidth: 560,
                  margin: "24px auto",
                  padding: 24,
                }}
                aria-label="خوش‌آمدگویی و انتخاب حالت حساب"
              >
                <h2>به MyFin خوش آمدید</h2>
                <p className="muted" style={{ fontSize: 13.5, lineHeight: 2, marginTop: 8 }}>
                  تمامی اطلاعات مالی شما به‌صورت کاملاً محلی و رمزگذاری‌شده در گوشی ذخیره
                  می‌شوند. برای همگام‌سازی اشتراک Pro می‌توانید وارد حساب شوید یا مستقیماً
                  به‌صورت آفلاین شروع کنید:
                </p>
                <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
                  <Link href="/account?mode=login" className="btn">
                    <LogIn size={16} />
                    ورود به حساب کاربری
                  </Link>
                  <Link href="/account?mode=register" className="btn ghost">
                    <UserPlus size={16} />
                    ساخت حساب کاربری جدید
                  </Link>
                  <Link href="/account?mode=forgot" className="btn ghost">
                    <KeyRound size={16} />
                    فراموشی رمز عبور
                  </Link>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      void setGuestModeDismissed(true);
                    }}
                  >
                    <WifiOff size={16} />
                    ادامه بدون حساب کاربری (کاملاً آفلاین)
                  </button>
                </div>
              </section>
            ) : (
              children
            )}
          </AppShell>
        </BalancePrivacyProvider>
      </ModalProvider>
    </LocalAdapterProvider>
  );
}
