import { prisma } from "./db";
import type { PlanName } from "./plans";
import {
  FEATURES,
  buildFeatureStates,
  type FeatureKey,
  type FeaturePreferences,
  type FeatureState,
} from "./feature-defs";

/**
 * Persistence layer for Feature Management (MiAD §2).
 * Pure definitions and helpers live in `feature-defs.ts` so client
 * components never import this module (and Prisma/`pg` with it).
 */

export * from "./feature-defs";

/**
 * Reads the stored per-user feature rows and merges them with defaults.
 */
export async function getFeaturePreferences(
  userId: string,
  plan: PlanName,
): Promise<FeaturePreferences> {
  const rows = await prisma.userFeature.findMany({
    where: { userId },
    select: { key: true, enabled: true },
  });

  const stored = new Map<string, boolean>();
  for (const row of rows) stored.set(row.key, row.enabled);

  const features = buildFeatureStates(stored, plan);

  const enabled = Object.fromEntries(
    features.filter((feature) => feature.enabled).map((feature) => [feature.key, true]),
  ) as Record<FeatureKey, boolean>;

  return { features, enabled, plan };
}

/**
 * Server-side validation + persistence of a single toggle.
 * The plan lock is enforced here: a Free user cannot enable a Pro module.
 */
export async function setFeatureEnabled(
  userId: string,
  plan: PlanName,
  key: string,
  enabled: boolean,
): Promise<{ ok: true; state: FeatureState } | { ok: false; error: string }> {
  const feature = FEATURES.find((row) => row.key === key);
  if (!feature) return { ok: false, error: "امکان مورد نظر یافت نشد" };

  if (feature.requiresPro && plan !== "PRO" && enabled) {
    return { ok: false, error: "این امکان ویژه نسخه حرفه‌ای است" };
  }

  await prisma.userFeature.upsert({
    where: { userId_key: { userId, key } },
    create: { userId, key, enabled },
    update: { enabled },
  });

  return {
    ok: true,
    state: {
      key: feature.key,
      title: feature.title,
      description: feature.description,
      icon: feature.icon,
      category: feature.category,
      requiresPro: feature.requiresPro,
      href: feature.href,
      enabled,
      isDefault: false,
      lockedByPlan: feature.requiresPro && plan !== "PRO",
    },
  };
}

/**
 * Cheap map for server components (nav filtering, widget gating, notifications).
 * Falls back to defaults when no rows exist yet.
 */
export async function getEnabledFeatureKeys(
  userId: string,
): Promise<Record<string, boolean>> {
  const rows = await prisma.userFeature.findMany({
    where: { userId },
    select: { key: true, enabled: true },
  });
  const map: Record<string, boolean> = {};
  for (const feature of FEATURES) map[feature.key] = feature.defaultEnabled;
  for (const row of rows) map[row.key] = row.enabled;
  return map;
}
