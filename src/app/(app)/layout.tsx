import { requireUser } from "@/lib/session";
import { getNotifications } from "@/lib/data";
import { getCategoryOptions } from "@/lib/categories";
import { getEntitlements } from "@/lib/plans";
import { getWalletOptions, getWalletOverview } from "@/lib/pro-data";
import { getEnabledFeatureKeys, type FeatureKey } from "@/lib/features";
import { formatJalaliLong } from "@/lib/format";
import { ModalProvider } from "@/components/modals/ModalProvider";
import { AppShell } from "@/components/shell/AppShell";

/**
 * Modules whose notifications disappear when the module is disabled.
 * Notification history itself is never deleted — only suppressed.
 */
const NOTIFICATION_MODULE: Record<string, FeatureKey> = {
  "pay-late": "reminders",
  "pay-soon": "reminders",
  "goal-": "goals",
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
  const [notifications, categories, { entitlements, subscription }, wallets, features, overview] =
    await Promise.all([
      getNotifications(user.id),
      getCategoryOptions(user.id),
      getEntitlements(user.id, user.role),
      getWalletOptions(user.id),
      getEnabledFeatureKeys(user.id),
      getWalletOverview(user.id),
    ]);

  const primaryWallet =
    overview.wallets.find((wallet) => wallet.isPrimary && !wallet.archivedAt) ??
    overview.wallets.find((wallet) => !wallet.archivedAt) ??
    null;

  const visibleNotifications = notifications.filter((item) =>
    notificationEnabled(features, item.id),
  );

  const subscriptionEndsAt = subscription?.endsAt
    ? formatJalaliLong(subscription.endsAt)
    : null;

  return (
    <ModalProvider
      currency={preferences.currency}
      categories={categories}
      wallets={wallets}
      advancedTransactions={entitlements.advancedTransactionTypes}
      multipleWallets={entitlements.multipleWallets}
      thirdPartyPurchases={entitlements.thirdPartyPurchases}
    >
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
        subscriptionEndsAt={subscriptionEndsAt}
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
    </ModalProvider>
  );
}
