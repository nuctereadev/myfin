import { requireUser } from "@/lib/session";
import { getNotifications } from "@/lib/data";
import { getCategoryOptions } from "@/lib/categories";
import { getEntitlements } from "@/lib/plans";
import { getWalletOptions, getWalletOverview } from "@/lib/pro-data";
import { getEnabledFeatureKeys, type FeatureKey } from "@/lib/features";
import { ModalProvider } from "@/components/modals/ModalProvider";
import { WebAdapterProvider } from "@/lib/adapter/web-adapter";
import { AppShell } from "@/components/shell/AppShell";
import { ServerBalancePrivacyProvider } from "@/components/providers/ServerBalancePrivacyProvider";

/**
 * Modules whose notifications disappear when the module is disabled.
 * Notification history itself is never deleted — only suppressed.
 */
const NOTIFICATION_MODULE: Record<string, FeatureKey> = {
  "pay-late": "reminders",
  "pay-soon": "reminders",
  "goal-": "goals",
  "task-": "tasks",
};

function notificationEnabled(
  enabled: Record<string, boolean>,
  id: string,
): boolean {
  for (const [prefix, key] of Object.entries(NOTIFICATION_MODULE)) {
    if (id.startsWith(prefix)) return enabled[key] !== false;
  }
  return true;
}

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, preferences } = await requireUser();
  const [notifications, categories, { entitlements }, wallets, features, overview] =
    await Promise.all([
      getNotifications(user.id),
      getCategoryOptions(user.id),
      getEntitlements(user.id, user.role),
      getWalletOptions(user.id),
      getEnabledFeatureKeys(user.id),
      getWalletOverview(user.id),
    ]);

  // Legacy cash without a wallet stays the default until it is moved into a
  // wallet; otherwise the first active wallet is the fallback default.
  const primaryWallet =
    overview.wallets.find((wallet) => wallet.isPrimary && !wallet.archivedAt) ??
    (overview.unassignedCash === 0
      ? overview.wallets.find((wallet) => !wallet.archivedAt) ?? null
      : null);

  const visibleNotifications = notifications.filter((item) =>
    notificationEnabled(features, item.id),
  );

  // Accounts without a wallet (legacy transactions only) still have a real
  // cash balance: fall back to the wallet overview total instead of showing
  // "no balance recorded".
  const cashBalance = primaryWallet
    ? null
    : overview.unassignedCash !== 0
      ? overview.unassignedCash
      : overview.totalCash;

  return (
    <WebAdapterProvider>
    <ModalProvider
      currency={preferences.currency}
      categories={categories}
      wallets={wallets}
      advancedTransactions={entitlements.advancedTransactionTypes}
      multipleWallets={entitlements.multipleWallets}
      thirdPartyPurchases={entitlements.thirdPartyPurchases}
    >
      <ServerBalancePrivacyProvider initialHidden={preferences.hideBalance}>
      <AppShell
        user={{ name: user.name, email: user.email, role: user.role }}
        plan={entitlements.plan}
        features={features}
        preferences={{
          currency: preferences.currency,
          hideBalance: preferences.hideBalance,
          reduceMotion: preferences.reduceMotion,
        }}
        notifications={visibleNotifications}
        cashBalance={cashBalance}
        primaryWallet={
          primaryWallet
            ? {
                id: primaryWallet.id,
                name: primaryWallet.name,
                balance: primaryWallet.balance,
                currency: primaryWallet.currency,
              }
            : null
        }
      >
        {children}
      </AppShell>
      </ServerBalancePrivacyProvider>
    </ModalProvider>
    </WebAdapterProvider>
  );
}
