import { prisma } from "./db";
import {
  CATEGORIES,
  CATEGORY_KEYS,
  type TransactionType,
} from "./constants";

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

export async function getCategoryOptions(userId: string): Promise<CategoryOption[]> {
  const custom = await prisma.category.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });

  const builtin = CATEGORY_KEYS.map((key) => ({
    key,
    label: CATEGORIES[key].label,
    icon: CATEGORIES[key].icon,
    color: CATEGORIES[key].color,
    type: CATEGORIES[key].type,
    custom: false,
    excludeFromReports: CATEGORIES[key].excludeFromReports,
  }));

  return [
    ...builtin,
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

export async function getCategoryMap(
  userId: string,
): Promise<Map<string, CategoryOption>> {
  const options = await getCategoryOptions(userId);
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

/** Only the owner's custom categories (plus built-ins) are accepted. */
export function isAllowedCategoryKey(
  key: string,
  options: CategoryOption[],
): boolean {
  return options.some((option) => option.key === key);
}
