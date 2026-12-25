import { CATEGORIES, CATEGORY_KEYS, type TransactionType } from "@/lib/constants";
import type { SqlDriver, SqlRow } from "./types";

export interface CategoryOption {
  key: string;
  label: string;
  icon: string;
  color: string;
  type: TransactionType;
  custom: boolean;
  excludeFromReports?: boolean;
}

export const CUSTOM_PREFIX = "custom:";

export function customCategoryKey(id: string): string {
  return `${CUSTOM_PREFIX}${id}`;
}

export function builtinCategoryOptions(): CategoryOption[] {
  return CATEGORY_KEYS.map((key) => ({
    key,
    label: CATEGORIES[key].label,
    icon: CATEGORIES[key].icon,
    color: CATEGORIES[key].color,
    type: CATEGORIES[key].type,
    custom: false,
    excludeFromReports: CATEGORIES[key].excludeFromReports,
  }));
}

export function buildCategoryOptions(
  custom: { id: string; name: string; icon: string; color: string; type: string }[],
): CategoryOption[] {
  return [
    ...builtinCategoryOptions(),
    ...custom.map((category) => ({
      key: customCategoryKey(category.id),
      label: category.name,
      icon: category.icon,
      color: category.color,
      type: category.type as TransactionType,
      custom: true,
      excludeFromReports: undefined,
    })),
  ];
}

interface CategoryRow extends SqlRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: string;
}

/** Local replacement for getCategoryOptions (same order and output shape). */
export async function getLocalCategoryOptions(
  driver: SqlDriver,
  userId: string,
): Promise<CategoryOption[]> {
  const custom = await driver.query<CategoryRow>(
    `SELECT "id", "name", "icon", "color", "type" FROM "category" WHERE "userId" = ? ORDER BY "createdAt" ASC`,
    [userId],
  );
  return buildCategoryOptions(custom);
}

export async function getLocalCategoryMap(
  driver: SqlDriver,
  userId: string,
): Promise<Map<string, CategoryOption>> {
  const options = await getLocalCategoryOptions(driver, userId);
  return new Map(options.map((option) => [option.key, option]));
}

export function resolveCategory(
  map: Map<string, CategoryOption>,
  key: string,
): CategoryOption {
  return (
    map.get(key) ?? {
      key,
      label: "سایر موارد",
      icon: "MoreHorizontal",
      color: "#78839B",
      type: "EXPENSE",
      custom: false,
    }
  );
}

export function isAllowedCategoryKey(
  key: string,
  options: CategoryOption[],
): boolean {
  return options.some((option) => option.key === key);
}
