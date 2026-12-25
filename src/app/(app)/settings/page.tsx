import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getEnabledFeatureKeys } from "@/lib/features";
import { prisma } from "@/lib/db";
import { effectiveTheme, effectiveThemeMode, type ThemeName } from "@/lib/themes";
import { SettingsView } from "@/components/views/SettingsView";

export const metadata: Metadata = {
  title: "تنظیمات",
};

export default async function SettingsPage() {
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const features = await getEnabledFeatureKeys(user.id);
  const tasksEnabled = features.tasks === true;
  const [settings, walletRows] = await Promise.all([
    prisma.userSettings.findUnique({ where: { userId: user.id } }),
    prisma.wallet.findMany({
      where: { userId: user.id, deletedAt: null, archivedAt: null },
      select: { id: true, name: true, isPrimary: true },
      orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
    }),
  ]);
  const walletIds = new Set(walletRows.map((wallet) => wallet.id));
  const initialBalanceMode =
    preferences.dashboardBalanceMode === "PRIMARY"
      ? walletRows.find((wallet) => wallet.isPrimary)?.id ??
        walletRows[0]?.id ??
        "TOTAL"
      : preferences.dashboardBalanceMode === "TOTAL" ||
          walletIds.has(preferences.dashboardBalanceMode)
        ? preferences.dashboardBalanceMode
        : "TOTAL";
  const initialThemeName = effectiveTheme(
    entitlements.plan,
    (settings?.themeName as ThemeName | undefined) ?? null,
  );
  const initialThemeMode = effectiveThemeMode(
    entitlements.plan,
    settings?.themeMode === "dark" ? "dark" : null,
  );

  return (
    <SettingsView
      initialState={{
        plan: entitlements.plan,
        tasksEnabled,
        initialThemeName,
        initialThemeMode,
        userName: user.name,
        userEmail: user.email,
        createdAt: user.createdAt.toISOString(),
        currency: preferences.currency,
        hideBalance: preferences.hideBalance,
        dashboardBalanceMode: initialBalanceMode,
        reduceMotion: preferences.reduceMotion,
        notifyPayments: preferences.notifyPayments,
        notifyWeekly: preferences.notifyWeekly,
        notifyGoals: preferences.notifyGoals,
        wallets: walletRows,
      }}
    />
  );
}
