import { requireUser } from "@/lib/session";
import { getNotifications } from "@/lib/data";
import { getCategoryOptions } from "@/lib/categories";
import { getEntitlements } from "@/lib/plans";
import { ModalProvider } from "@/components/modals/ModalProvider";
import { AppShell } from "@/components/shell/AppShell";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, preferences } = await requireUser();
  const [notifications, categories, { subscription }] = await Promise.all([
    getNotifications(user.id),
    getCategoryOptions(user.id),
    getEntitlements(user.id, user.role),
  ]);

  return (
    <ModalProvider currency={preferences.currency} categories={categories}>
      <AppShell
        user={{ name: user.name, email: user.email, role: user.role }}
        plan={subscription?.plan ?? "FREE"}
        preferences={{
          currency: preferences.currency,
          hideBalance: preferences.hideBalance,
          reduceMotion: preferences.reduceMotion,
        }}
        notifications={notifications}
      >
        {children}
      </AppShell>
    </ModalProvider>
  );
}
