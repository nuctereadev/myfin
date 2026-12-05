import type { PlanName } from "./plans";

/**
 * MiAD §2 — Feature Management ("مدیریت امکانات") — pure definitions.
 *
 * This file is intentionally DB-free so it can be imported by client
 * components (AppShell) and unit tests without pulling in Prisma/`pg`.
 * Persistence lives in `features.ts`.
 *
 * Activation is a *visibility* preference only:
 *   - disabling a module never deletes its data,
 *   - disabling a module never bypasses backend entitlement checks,
 *   - entitlements (Pro/Free) are enforced separately in `plans.ts`.
 */

export type FeatureKey =
  | "multiWallets"
  | "debts"
  | "documents"
  | "reconciliation"
  | "analytics"
  | "budgets"
  | "recurring"
  | "goals"
  | "tasks"
  | "reminders"
  | "documentArchive"
  | "exports"
  | "calculator";

export type FeatureCategory = "core" | "wallets" | "planning" | "reports";

export interface FeatureDefinition {
  key: FeatureKey;
  title: string;
  /** English display name (e.g. "Floating Calculator"). */
  label?: string;
  description: string;
  icon: string;
  category: FeatureCategory;
  /** Pro-only modules require an active Pro plan as well. */
  requiresPro: boolean;
  /**
   * Default activation. Everyday essentials (income/expense, basic wallet,
   * basic overview, transaction history) are core navigation with no feature
   * key; every managed module below starts disabled so the first experience
   * stays simple.
   */
  defaultEnabled: boolean;
  /** Nav href for the "configuration shortcut". */
  href?: string;
  /** Notifications belonging to a disabled module are suppressed. */
  notificationModule?: string;
}

export const FEATURES: FeatureDefinition[] = [
  {
    key: "multiWallets",
    title: "مدیریت پیشرفته کیف پول‌ها",
    description: "چند کیف پول، گروه‌بندی، انتقال بین کیف پول‌ها و بایگانی.",
    icon: "Wallet",
    category: "wallets",
    requiresPro: true,
    defaultEnabled: false,
    href: "/wallets",
    notificationModule: "wallets",
  },
  {
    key: "debts",
    title: "بدهی و مطالبات",
    description: "ثبت بدهی، دریافت‌نامه، اقساط و پرداخت‌های جزئی.",
    icon: "HandCoins",
    category: "core",
    requiresPro: true,
    defaultEnabled: false,
    href: "/debts",
    notificationModule: "debts",
  },
  {
    key: "documents",
    title: "اسناد حسابداری و اصلاح موجودی",
    description: "سند تطبیق، اصلاح جزئی، شماره‌گذاری یکتا و مرکز اسناد.",
    icon: "ReceiptText",
    category: "wallets",
    requiresPro: true,
    defaultEnabled: false,
    href: "/documents",
    notificationModule: "documents",
  },
  {
    key: "reconciliation",
    title: "تطبیق پیشرفته موجودی",
    description: "مقایسه موجودی محاسباتی با واقعی، بررسی اختلاف و پیشنهاد اصلاح.",
    icon: "Scale",
    category: "wallets",
    requiresPro: true,
    defaultEnabled: false,
    href: "/reconciliation",
    notificationModule: "reconciliation",
  },
  {
    key: "analytics",
    title: "تحلیل‌های مالی پیشرفته",
    description: "گزارش‌های تخصصی، مقایسه دوره‌ها و ارزیابی عملکرد کیف پول‌ها.",
    icon: "LineChart",
    category: "reports",
    requiresPro: true,
    defaultEnabled: false,
    href: "/reports/pro",
    notificationModule: "analytics",
  },
  {
    key: "budgets",
    title: "مدیریت بودجه",
    description: "بودجه ماهانه/هفتگی/دسته‌ای با آستانه هشدار.",
    icon: "Target",
    category: "planning",
    requiresPro: false,
    defaultEnabled: false,
    href: "/budgets",
    notificationModule: "budgets",
  },
  {
    key: "recurring",
    title: "پرداخت‌ها و اقساط",
    description:
      "قبض، قسط و بدهی‌هایی که باید پرداخت شوند؛ با تسویه، پرداخت جزئی و تیک انجام‌شده.",
    icon: "CalendarClock",
    category: "planning",
    requiresPro: false,
    defaultEnabled: true,
    href: "/payments",
    notificationModule: "recurring",
  },
  {
    key: "goals",
    title: "اهداف مالی و پس‌انداز",
    description: "هدف پس‌انداز، درصد پیشرفت و سهم ماهانه.",
    icon: "PiggyBank",
    category: "planning",
    requiresPro: false,
    defaultEnabled: false,
    href: "/goals",
    notificationModule: "goals",
  },
  {
    key: "tasks",
    title: "تسک‌ها و یادآورها",
    description: "کارهای روزانه، کارهای تکرارشونده و اهداف ماهانه با یادآوری و پیگیری پیشرفت.",
    icon: "ListChecks",
    category: "planning",
    requiresPro: false,
    defaultEnabled: false,
    href: "/tasks",
    notificationModule: "tasks",
  },
  {
    key: "reminders",
    title: "یادآوری‌های مالی",
    description: "یادآوری سررسید بدهی، قسط و اهداف پس‌انداز.",
    icon: "Bell",
    category: "planning",
    requiresPro: false,
    defaultEnabled: false,
    notificationModule: "reminders",
  },
  {
    key: "documentArchive",
    title: "بایگانی اسناد",
    description: "پیوست فایل به تراکنش‌ها، بدهی‌ها و اسناد مالی.",
    icon: "Folder",
    category: "reports",
    requiresPro: true,
    defaultEnabled: false,
    notificationModule: "archive",
  },
  {
    key: "exports",
    title: "خروجی و پشتیبان‌گیری",
    description: "خروجی CSV، گزارش‌های مالی و پشتیبان امن داده‌ها.",
    icon: "Folder",
    category: "reports",
    requiresPro: true,
    defaultEnabled: false,
    href: "/reports",
    notificationModule: "exports",
  },
  {
    key: "calculator",
    title: "محاسبه‌گر شناور",
    label: "Floating Calculator",
    description: "محاسبه کوچک و شناور برای ارزیابی سریع مبالغ بدون تغییر داده‌های مالی.",
    icon: "Calculator",
    category: "core",
    requiresPro: true,
    defaultEnabled: false,
  },
];

export const FEATURE_MAP: Record<FeatureKey, FeatureDefinition> = Object.fromEntries(
  FEATURES.map((feature) => [feature.key, feature]),
) as Record<FeatureKey, FeatureDefinition>;

export interface FeatureState {
  key: FeatureKey;
  title: string;
  /** English display name (e.g. "Floating Calculator"). */
  label?: string;
  description: string;
  icon: string;
  category: FeatureCategory;
  requiresPro: boolean;
  href?: string;
  /** User toggle result: on when stored value or default says so. */
  enabled: boolean;
  /** No stored row yet — the default applies. */
  isDefault: boolean;
  /** Feature is gated by plan and the user is not Pro right now. */
  lockedByPlan: boolean;
}

export interface FeaturePreferences {
  features: FeatureState[];
  /** Keys currently enabled (effective value). */
  enabled: Record<FeatureKey, boolean>;
  plan: PlanName;
}

/**
 * Pure merge of stored rows with defaults — kept DB-free so it is unit
 * testable. Missing rows mean "use the default", so first login stays simple.
 */
export function buildFeatureStates(
  stored: ReadonlyMap<string, boolean>,
  plan: PlanName,
): FeatureState[] {
  return FEATURES.map((feature) => {
    const has = stored.has(feature.key);
    const value = has ? (stored.get(feature.key) as boolean) : feature.defaultEnabled;
    return {
      key: feature.key,
      title: feature.title,
      label: feature.label,
      description: feature.description,
      icon: feature.icon,
      category: feature.category,
      requiresPro: feature.requiresPro,
      href: feature.href,
      enabled: value,
      isDefault: !has,
      lockedByPlan: feature.requiresPro && plan !== "PRO",
    };
  });
}

/** True when a module is enabled *and* unlocked for this plan. */
export function isFeatureUsable(
  state: { enabled: boolean; lockedByPlan: boolean },
): boolean {
  return state.enabled && !state.lockedByPlan;
}

/**
 * Maps a navigation href to the feature key that controls its visibility.
 * Hrefs without an entry are always visible (core navigation).
 */
export const NAV_FEATURE: Record<string, FeatureKey> = {
  "/wallets": "multiWallets",
  "/debts": "debts",
  "/documents": "documents",
  "/reconciliation": "reconciliation",
  "/budgets": "budgets",
  "/goals": "goals",
  "/payments": "recurring",
  "/tasks": "tasks",
  "/reports/pro": "analytics",
};

/** Cheap lookup for clients/servers that already hold the enabled map. */
export function navItemEnabled(
  enabled: Record<string, boolean>,
  href: string,
): boolean {
  const key = NAV_FEATURE[href];
  if (!key) return true;
  return enabled[key] !== false;
}
