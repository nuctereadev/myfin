import { requireUser } from "@/lib/session";
import { getNotifications } from "@/lib/data";
import { ModalProvider } from "@/components/modals/ModalProvider";
import { AppShell } from "@/components/shell/AppShell";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, preferences } = await requireUser();
  const notifications = await getNotifications(user.id);

  return (
    <ModalProvider currency={preferences.currency}>
      <AppShell
        user={{ name: user.name, email: user.email }}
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
