import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { prisma } from "./db";
import type { Currency } from "@/generated/prisma/enums";

export type UserRole = "USER" | "ADMIN" | "SUPER_ADMIN";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: UserRole;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: Date;
}

export interface UserPreferences {
  currency: Currency;
  hideBalance: boolean;
  /** "PRIMARY", "TOTAL", or an explicit active wallet id. */
  dashboardBalanceMode: string;
  reduceMotion: boolean;
  notifyPayments: boolean;
  notifyWeekly: boolean;
  notifyGoals: boolean;
}

export interface UserContext {
  user: CurrentUser;
  preferences: UserPreferences;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  currency: "TOMAN",
  hideBalance: false,
  dashboardBalanceMode: "PRIMARY",
  reduceMotion: false,
  notifyPayments: true,
  notifyWeekly: false,
  notifyGoals: true,
};

export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

/** Signed-in user with preferences, or null. */
export const getOptionalUser = cache(async (): Promise<UserContext | null> => {
  const session = await getSession();
  if (!session?.user) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      role: true,
      status: true,
      createdAt: true,
      settings: true,
    },
  });

  if (!user || user.status !== "ACTIVE") return null;

  const settings = user.settings;
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      role: user.role as UserRole,
      status: user.status,
      createdAt: user.createdAt,
    },
    preferences: settings
      ? {
          currency: settings.currency,
          hideBalance: settings.hideBalance,
          dashboardBalanceMode: settings.dashboardBalanceMode || "PRIMARY",
          reduceMotion: settings.reduceMotion,
          notifyPayments: settings.notifyPayments,
          notifyWeekly: settings.notifyWeekly,
          notifyGoals: settings.notifyGoals,
        }
      : DEFAULT_PREFERENCES,
  };
});

/** Signed-in user or redirect to the login page. */
export async function requireUser(): Promise<UserContext> {
  const context = await getOptionalUser();
  if (!context) redirect("/login");
  return context;
}

/** Admin area guard. Authorization is re-checked from the database row. */
export async function requireAdmin(): Promise<UserContext> {
  const context = await requireUser();
  if (context.user.role !== "ADMIN" && context.user.role !== "SUPER_ADMIN") {
    redirect("/dashboard");
  }
  return context;
}

export async function requireSuperAdmin(): Promise<UserContext> {
  const context = await requireAdmin();
  if (context.user.role !== "SUPER_ADMIN") redirect("/admin");
  return context;
}
