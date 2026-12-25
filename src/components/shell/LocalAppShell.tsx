"use client";

import { useEffect, useState, type ReactNode } from "react";
import { notificationEnabled } from "@/lib/local/reference";
import {
  getLocalReferenceClient,
  setLocalHideBalanceAction,
  type LocalReferenceSnapshot,
} from "@/lib/local/reference-client";
import type { LocalReferenceStore } from "@/lib/local/reference-store";
import { TransactionModalProvider } from "@/components/modals/TransactionModalProvider";
import { LocalAdapterProvider } from "@/lib/adapter/local-adapter";
import { BalancePrivacyProvider } from "@/components/providers/BalancePrivacyProvider";
import { AppShell } from "@/components/shell/AppShell";

/**
 * Local shell for routes that no longer read Prisma on the server. Every
 * reference value comes from local SQLite and refreshes on local events.
 */
export function LocalAppShell({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<LocalReferenceSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    getLocalReferenceClient()
      .then((client: LocalReferenceStore) => {
        if (!active) return;
        const apply = () => {
          const next = client.getSnapshot();
          if (active && next) setSnapshot(next);
        };
        unsubscribe = client.subscribe(apply);
        apply();
      })
      .catch((cause) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "پایگاه داده محلی در این دستگاه در دسترس نیست",
          );
        }
      });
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
    <TransactionModalProvider
      currency={snapshot.settings.currency}
      categories={snapshot.categories}
      wallets={snapshot.walletOptions}
      advancedTransactions={snapshot.entitlements.advancedTransactionTypes}
      multipleWallets={snapshot.entitlements.multipleWallets}
      thirdPartyPurchases={snapshot.entitlements.thirdPartyPurchases}
    >
      <BalancePrivacyProvider
        initialHidden={snapshot.settings.hideBalance}
        persist={(next) => setLocalHideBalanceAction(next)}
      >
        <AppShell
          user={{ name: "کاربر محلی", email: "", role: "USER" }}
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
    </TransactionModalProvider>
    </LocalAdapterProvider>
  );
}
