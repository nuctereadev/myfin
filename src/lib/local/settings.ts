import {
  FEATURES,
  buildFeatureStates,
  type FeatureKey,
  type FeaturePreferences,
  type FeatureState,
} from "@/lib/feature-defs";
import { effectiveTheme, effectiveThemeMode, type ThemeMode, type ThemeName } from "@/lib/themes";
import {
  categorySchema,
  fieldErrorsOf,
  preferencesSchema,
  themePreferenceSchema,
  type ActionResult,
} from "@/lib/validations";
import type { Entitlements, PlanName } from "@/lib/plan-defs";
import { boolFromDb, boolToDb } from "./codec";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";
import { DEFAULT_LOCAL_SETTINGS, mapSettingsRow, type LocalSettings } from "./reference";

export interface LocalSettingsStoreOptions {
  driver: SqlDriver;
  userId?: string;
  now?: () => Date;
  getEntitlements?: () => Promise<Entitlements> | Entitlements;
  onChange?: (scope: string) => void;
}

export interface LocalThemeState {
  themeName: ThemeName;
  themeMode: ThemeMode;
  storedThemeName: ThemeName;
  storedThemeMode: ThemeMode;
}

interface SettingsFullRow extends SqlRow {
  id: string;
  currency: string;
  hideBalance: number;
  dashboardBalanceMode: string;
  reduceMotion: number;
  notifyPayments: number;
  notifyWeekly: number;
  notifyGoals: number;
  themeName: string;
  themeMode: string;
}

function fail(error: string): ActionResult {
  return { ok: false, error };
}

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "اطلاعات وارد شده معتبر نیست", fieldErrors };
}

async function ensureSettingsRow(
  driver: SqlDriver,
  userId: string,
  nowMs: number,
): Promise<SettingsFullRow> {
  const existing = await driver.query<SettingsFullRow>(
    `SELECT "id", "currency", "hideBalance", "dashboardBalanceMode", "reduceMotion",
            "notifyPayments", "notifyWeekly", "notifyGoals", "themeName", "themeMode"
     FROM "user_settings"
     WHERE "userId" = ?
     LIMIT 1`,
    [userId],
  );
  if (existing[0]) return existing[0];

  const id = crypto.randomUUID();
  await driver.execute(
    `INSERT OR IGNORE INTO "user_settings" (
       "id", "userId", "currency", "hideBalance", "dashboardBalanceMode",
       "reduceMotion", "notifyPayments", "notifyWeekly", "notifyGoals",
       "themeName", "themeMode", "createdAt", "updatedAt"
     ) VALUES (?, ?, 'TOMAN', 0, 'PRIMARY', 0, 1, 0, 1, 'ocean', 'light', ?, ?)`,
    [id, userId, nowMs, nowMs],
  );
  const rows = await driver.query<SettingsFullRow>(
    `SELECT "id", "currency", "hideBalance", "dashboardBalanceMode", "reduceMotion",
            "notifyPayments", "notifyWeekly", "notifyGoals", "themeName", "themeMode"
     FROM "user_settings"
     WHERE "userId" = ?
     LIMIT 1`,
    [userId],
  );
  if (!rows[0]) {
    throw new Error("Could not initialize local user settings");
  }
  return rows[0];
}

export function createLocalSettingsStore(options: LocalSettingsStoreOptions) {
  const { driver } = options;
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = options.now ?? (() => new Date());
  const resolveEntitlements =
    options.getEntitlements ?? (async () => (await import("./entitlements")).resolveLocalEntitlements(null));
  const notify = (scope: string) => options.onChange?.(scope);

  return {
    async getSettings(): Promise<LocalSettings & LocalThemeState> {
      const rows = await driver.query<SettingsFullRow>(
        `SELECT "id", "currency", "hideBalance", "dashboardBalanceMode", "reduceMotion",
                "notifyPayments", "notifyWeekly", "notifyGoals", "themeName", "themeMode"
         FROM "user_settings"
         WHERE "userId" = ?
         LIMIT 1`,
        [userId],
      );
      const row = rows[0];
      const base = mapSettingsRow(row as unknown as Parameters<typeof mapSettingsRow>[0]);
      const ent = await resolveEntitlements();
      const storedThemeName = ((row?.themeName as ThemeName) ?? "ocean");
      const storedThemeMode = ((row?.themeMode as ThemeMode) ?? "light");
      return {
        ...base,
        storedThemeName,
        storedThemeMode,
        themeName: effectiveTheme(ent.plan, storedThemeName),
        themeMode: effectiveThemeMode(ent.plan, storedThemeMode),
      };
    },

    async updatePreferences(input: unknown): Promise<ActionResult> {
      const parsed = preferencesSchema.safeParse(input);
      if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

      const mode = parsed.data.dashboardBalanceMode;
      if (mode !== "TOTAL" && mode !== "PRIMARY") {
        const wallet = await driver.query<{ id: string }>(
          `SELECT "id" FROM "wallet"
           WHERE "id" = ? AND "userId" = ? AND "deletedAt" IS NULL AND "archivedAt" IS NULL
           LIMIT 1`,
          [mode, userId],
        );
        if (!wallet[0]) return fail("کیف پول انتخاب‌شده معتبر نیست");
      }

      const nowMs = now().getTime();
      await ensureSettingsRow(driver, userId, nowMs);
      await driver.execute(
        `UPDATE "user_settings"
         SET "currency" = ?, "hideBalance" = ?, "dashboardBalanceMode" = ?,
             "reduceMotion" = ?, "notifyPayments" = ?, "notifyWeekly" = ?,
             "notifyGoals" = ?, "updatedAt" = ?
         WHERE "userId" = ?`,
        [
          parsed.data.currency,
          boolToDb(parsed.data.hideBalance),
          parsed.data.dashboardBalanceMode,
          boolToDb(parsed.data.reduceMotion),
          boolToDb(parsed.data.notifyPayments),
          boolToDb(parsed.data.notifyWeekly),
          boolToDb(parsed.data.notifyGoals),
          nowMs,
          userId,
        ],
      );
      notify("settings");
      return { ok: true };
    },

    async setHideBalance(hidden: boolean): Promise<ActionResult> {
      if (typeof hidden !== "boolean") return fail("مقدار نامعتبر است");
      const nowMs = now().getTime();
      await ensureSettingsRow(driver, userId, nowMs);
      await driver.execute(
        `UPDATE "user_settings" SET "hideBalance" = ?, "updatedAt" = ? WHERE "userId" = ?`,
        [boolToDb(hidden), nowMs, userId],
      );
      notify("settings");
      return { ok: true };
    },

    async updateThemePreference(input: unknown): Promise<ActionResult> {
      const parsed = themePreferenceSchema.safeParse(input);
      if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

      const entitlements = await resolveEntitlements();
      if (entitlements.plan !== "PRO" && parsed.data.themeName !== "ocean") {
        return fail("تم‌های ویژه فقط برای نسخه حرفه‌ای قابل استفاده هستند");
      }

      const nowMs = now().getTime();
      await ensureSettingsRow(driver, userId, nowMs);
      if (entitlements.plan === "PRO") {
        await driver.execute(
          `UPDATE "user_settings" SET "themeName" = ?, "themeMode" = ?, "updatedAt" = ? WHERE "userId" = ?`,
          [parsed.data.themeName, parsed.data.themeMode, nowMs, userId],
        );
      } else {
        // Keep any previously saved Pro palette untouched while lapsed.
        await driver.execute(
          `UPDATE "user_settings" SET "themeMode" = ?, "updatedAt" = ? WHERE "userId" = ?`,
          [parsed.data.themeMode, nowMs, userId],
        );
      }
      notify("settings");
      return { ok: true };
    },

    async getFeaturePreferences(planOverride?: PlanName): Promise<FeaturePreferences> {
      const ent = await resolveEntitlements();
      const plan = planOverride ?? ent.plan;
      const rows = await driver.query<{ key: string; enabled: number }>(
        `SELECT "key", "enabled" FROM "user_feature" WHERE "userId" = ?`,
        [userId],
      );
      const stored = new Map<string, boolean>();
      for (const row of rows) {
        stored.set(row.key, boolFromDb(row.enabled, "enabled"));
      }
      const features = buildFeatureStates(stored, plan);
      const enabled = Object.fromEntries(
        features.filter((feature) => feature.enabled).map((feature) => [feature.key, true]),
      ) as Record<FeatureKey, boolean>;
      return { features, enabled, plan };
    },

    async setFeatureEnabled(
      key: string,
      enabled: boolean,
    ): Promise<{ ok: true; state: FeatureState } | { ok: false; error: string }> {
      const ent = await resolveEntitlements();
      const feature = FEATURES.find((row) => row.key === key);
      if (!feature) return { ok: false, error: "امکان مورد نظر یافت نشد" };
      if (feature.requiresPro && ent.plan !== "PRO" && enabled) {
        return { ok: false, error: "این امکان ویژه نسخه حرفه‌ای است" };
      }

      const nowMs = now().getTime();
      const existing = await driver.query<{ id: string }>(
        `SELECT "id" FROM "user_feature" WHERE "userId" = ? AND "key" = ? LIMIT 1`,
        [userId, key],
      );
      if (existing[0]) {
        await driver.execute(
          `UPDATE "user_feature" SET "enabled" = ?, "updatedAt" = ? WHERE "id" = ?`,
          [boolToDb(enabled), nowMs, existing[0].id],
        );
      } else {
        await driver.execute(
          `INSERT INTO "user_feature" ("id", "userId", "key", "enabled", "createdAt", "updatedAt")
           VALUES (?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), userId, key, boolToDb(enabled), nowMs, nowMs],
        );
      }
      notify("features");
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
          lockedByPlan: feature.requiresPro && ent.plan !== "PRO",
        },
      };
    },

    async createCategory(input: unknown): Promise<ActionResult> {
      const ent = await resolveEntitlements();
      if (!ent.customCategories) {
        return fail("دسته‌بندی سفارشی مخصوص اشتراک حرفه‌ای است");
      }
      const parsed = categorySchema.safeParse(input);
      if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));

      const nowMs = now().getTime();
      try {
        await driver.execute(
          `INSERT INTO "category" ("id", "userId", "name", "icon", "color", "type", "createdAt")
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            userId,
            parsed.data.name,
            parsed.data.icon ?? "MoreHorizontal",
            parsed.data.color ?? "#78839B",
            parsed.data.type,
            nowMs,
          ],
        );
      } catch {
        return fail("دسته‌ای با این نام از قبل وجود دارد");
      }
      notify("categories");
      return { ok: true };
    },

    async deleteCategory(id: string): Promise<ActionResult> {
      const result = await driver.execute(
        `DELETE FROM "category" WHERE "id" = ? AND "userId" = ?`,
        [id, userId],
      );
      if (result.changes === 0) return fail("این دسته پیدا نشد");
      notify("categories");
      return { ok: true };
    },
  };
}

export type LocalSettingsStore = ReturnType<typeof createLocalSettingsStore>;
export { DEFAULT_LOCAL_SETTINGS };
