import type { Plan } from "@/generated/prisma/enums";
import { prisma } from "./db";

export type PlanName = "FREE" | "PRO";

export interface Entitlements {
  plan: PlanName;
  /** null means unlimited. */
  budgets: number | null;
  goals: number | null;
  historyMonths: number;
  customCategories: boolean;
  recurringBudgets: boolean;
  rollover: boolean;
  budgetTransfers: boolean;
  partialPayments: boolean;
  advancedReports: boolean;
  exports: boolean;
  insights: boolean;
}

/**
 * The single source of truth for plan entitlements. Server actions and pages
 * read from here; nothing else should hardcode feature limits.
 */
export const PLAN_ENTITLEMENTS: Record<PlanName, Entitlements> = {
  FREE: {
    plan: "FREE",
    budgets: 5,
    goals: 3,
    historyMonths: 6,
    customCategories: false,
    recurringBudgets: false,
    rollover: false,
    budgetTransfers: false,
    partialPayments: false,
    advancedReports: false,
    exports: false,
    insights: false,
  },
  PRO: {
    plan: "PRO",
    budgets: null,
    goals: null,
    historyMonths: 60,
    customCategories: true,
    recurringBudgets: true,
    rollover: true,
    budgetTransfers: true,
    partialPayments: true,
    advancedReports: true,
    exports: true,
    insights: true,
  },
};

export const PLAN_LABELS: Record<PlanName, string> = {
  FREE: "رایگان",
  PRO: "حرفه‌ای",
};

export interface ActiveSubscriptionInfo {
  plan: PlanName;
  status: "ACTIVE" | "GRACE" | "EXPIRED" | "CANCELED";
  startsAt: Date | null;
  endsAt: Date | null;
  source: "MANUAL" | "GATEWAY";
}

/** Admins get Pro tooling for support and platform management. */
export function entitlementsFor(plan: PlanName): Entitlements {
  return PLAN_ENTITLEMENTS[plan];
}

export function isSubscriptionUsable(subscription: {
  status: string;
  endsAt: Date | null;
}, now = new Date()): boolean {
  if (subscription.status !== "ACTIVE" && subscription.status !== "GRACE") return false;
  if (!subscription.endsAt) return true;
  return subscription.endsAt.getTime() > now.getTime();
}

export async function getActiveSubscription(
  userId: string,
  now = new Date(),
): Promise<ActiveSubscriptionInfo | null> {
  const rows = await prisma.subscription.findMany({
    where: {
      userId,
      status: { in: ["ACTIVE", "GRACE"] },
    },
    orderBy: { startsAt: "desc" },
    take: 5,
  });

  const usable = rows.find((row) => isSubscriptionUsable(row, now));
  if (!usable) return null;

  return {
    plan: usable.plan as PlanName,
    status: usable.status,
    startsAt: usable.startsAt,
    endsAt: usable.endsAt,
    source: usable.source,
  };
}

export async function getEntitlements(
  userId: string,
  role: "USER" | "ADMIN" | "SUPER_ADMIN",
): Promise<{ entitlements: Entitlements; subscription: ActiveSubscriptionInfo | null }> {
  // Admins can use Pro tooling for support, but their *subscription* stays an
  // independent fact: it is only PRO when a real Subscription row exists.
  const subscription = await getActiveSubscription(userId);

  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return { entitlements: PLAN_ENTITLEMENTS.PRO, subscription };
  }

  const plan: PlanName = subscription?.plan ?? "FREE";
  return { entitlements: PLAN_ENTITLEMENTS[plan], subscription };
}

export function planOf(user: { role: string }, subscription: { plan: PlanName } | null): Plan {
  if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") return "PRO";
  return subscription?.plan ?? "FREE";
}

export const PRO_FEATURES: { label: string; free: string; pro: string }[] = [
  { label: "تعداد بودجه‌های فعال", free: "۵", pro: "نامحدود" },
  { label: "تعداد اهداف فعال", free: "۳", pro: "نامحدود" },
  { label: "تاریخچه گزارش‌ها", free: "۶ ماه", pro: "۶۰ ماه" },
  { label: "دسته‌بندی سفارشی", free: "—", pro: "✓" },
  { label: "بودجه تکرارشونده و انتقال باقی‌مانده", free: "—", pro: "✓" },
  { label: "انتقال پول بین بودجه‌ها", free: "—", pro: "✓" },
  { label: "پرداخت مرحله‌ای", free: "—", pro: "✓" },
  { label: "گزارش‌ها و نمودارهای پیشرفته", free: "—", pro: "✓" },
  { label: "خروجی CSV", free: "—", pro: "✓" },
];
