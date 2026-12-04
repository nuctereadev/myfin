import { prisma } from "./db";

/**
 * Platform-wide settings live in a small key/value table so the admin panel can
 * change behaviour (like the signup trial length) without a deploy.
 */
const TRIAL_DAYS_KEY = "trial.pro.days";
const DAY = 86_400_000;

/** Choices offered in the admin form; any value from 0 to MAX is accepted. */
export const TRIAL_DAY_PRESETS = [0, 7, 14, 30, 90] as const;
export const MAX_TRIAL_DAYS = 365;

export function normalizeTrialDays(value: unknown): number {
  const days = Math.trunc(Number(value));
  if (!Number.isFinite(days) || days <= 0) return 0;
  return Math.min(days, MAX_TRIAL_DAYS);
}

/**
 * Reads the configured trial length. Returns 0 (no trial) when the setting is
 * missing or the table has not been migrated yet, so the app keeps working.
 */
export async function getTrialDays(): Promise<number> {
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: TRIAL_DAYS_KEY },
      select: { value: true },
    });
    return normalizeTrialDays(row?.value);
  } catch (error) {
    console.error("[settings] could not read trial days", error);
    return 0;
  }
}

export async function saveTrialDays(
  days: number,
  actorId: string | null,
): Promise<void> {
  const value = String(normalizeTrialDays(days));
  await prisma.platformSetting.upsert({
    where: { key: TRIAL_DAYS_KEY },
    create: { key: TRIAL_DAYS_KEY, value, updatedBy: actorId },
    update: { value, updatedBy: actorId },
  });
}

/**
 * Grants the configured Pro trial to a brand-new account. Signup must never
 * fail because of this, so every error is contained here.
 */
export async function applySignupTrial(userId: string): Promise<void> {
  try {
    const days = await getTrialDays();
    if (days <= 0) return;

    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + days * DAY);

    const subscription = await prisma.subscription.create({
      data: {
        userId,
        plan: "PRO",
        status: "ACTIVE",
        startsAt,
        endsAt,
        source: "MANUAL",
        note: "trial",
      },
      select: { id: true },
    });

    await prisma.subscriptionEvent.create({
      data: {
        userId,
        subscriptionId: subscription.id,
        action: "TRIAL_START",
        plan: "PRO",
        startsAt,
        endsAt,
        note: `${days} روز آزمایشی`,
      },
    });
  } catch (error) {
    console.error("[trial] signup trial failed", error);
  }
}
