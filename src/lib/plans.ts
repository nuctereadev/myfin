import type { Plan } from "@/generated/prisma/enums";
import { prisma } from "./db";
import {
  PLAN_ENTITLEMENTS,
  PLAN_LABELS,
  PRO_FEATURES,
  entitlementsFor,
  hasProAccess,
  isSubscriptionUsable,
  type ActiveSubscriptionInfo,
  type Entitlements,
  type PlanName,
} from "./plan-defs";

export {
  PLAN_ENTITLEMENTS,
  PLAN_LABELS,
  PRO_FEATURES,
  entitlementsFor,
  hasProAccess,
  isSubscriptionUsable,
  type ActiveSubscriptionInfo,
  type Entitlements,
  type PlanName,
};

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
