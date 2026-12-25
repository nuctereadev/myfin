"use client";

import { useEffect, useState, type ReactNode } from "react";
import { notificationEnabled } from "@/lib/local/reference";
import { getLocalClientStore, subscribeLocalStore } from "@/lib/local/client-store";
import { initLocalLicenseProvider } from "@/lib/licensing/client-store";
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
  const [snapshot, setSnapshot] = useState<ShellSnapshot | null>(null);
  const [profileName, setProfileName] = useState<string>("کاربر محلی");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    initLocalLicenseProvider();
    let active = true;
    let unsubscribe: (() => void) | null = null;
    let loading = false;
    let rerun = false;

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
    refresh();

    return () => {
      active = false;
      unsubscribe?.();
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
            user={{ name: profileName, email: "", role: "USER" }}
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
            {children}
          </AppShell>
        </BalancePrivacyProvider>
      </ModalProvider>
    </LocalAdapterProvider>
  );
}
