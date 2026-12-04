export type CategoryKey =
  | "income"
  | "shopping"
  | "food"
  | "services"
  | "transport"
  | "entertainment"
  | "health"
  | "other";

export type TransactionType = "INCOME" | "EXPENSE";

export interface CategoryMeta {
  label: string;
  icon: string;
  color: string;
  type: TransactionType;
}

export const CATEGORIES: Record<CategoryKey, CategoryMeta> = {
  income: { label: "درآمد", icon: "ArrowDownLeft", color: "#10B981", type: "INCOME" },
  shopping: { label: "خرید و وسایل", icon: "ShoppingBag", color: "#2563EB", type: "EXPENSE" },
  food: { label: "خوراک و نوشیدنی", icon: "Utensils", color: "#F59E0B", type: "EXPENSE" },
  services: { label: "خدمات و اینترنت", icon: "Wifi", color: "#14B8A6", type: "EXPENSE" },
  transport: { label: "حمل‌ونقل", icon: "Car", color: "#0EA5E9", type: "EXPENSE" },
  entertainment: { label: "سرگرمی", icon: "Gamepad2", color: "#7C6CF0", type: "EXPENSE" },
  health: { label: "سلامت", icon: "HeartPulse", color: "#EC4899", type: "EXPENSE" },
  other: { label: "سایر موارد", icon: "MoreHorizontal", color: "#78839B", type: "EXPENSE" },
};

export const CATEGORY_KEYS = Object.keys(CATEGORIES) as CategoryKey[];

export const INCOME_CATEGORIES = CATEGORY_KEYS.filter((k) => CATEGORIES[k].type === "INCOME");
export const EXPENSE_CATEGORIES = CATEGORY_KEYS.filter((k) => CATEGORIES[k].type === "EXPENSE");

export function isCategoryKey(value: string): value is CategoryKey {
  return Object.prototype.hasOwnProperty.call(CATEGORIES, value);
}

export function categoryMeta(key: string): CategoryMeta {
  return isCategoryKey(key)
    ? CATEGORIES[key]
    : { label: "سایر موارد", icon: "MoreHorizontal", color: "#78839B", type: "EXPENSE" };
}

export interface InvestmentKindMeta {
  label: string;
  icon: string;
  color: string;
}

export const INVESTMENT_KINDS = {
  GOLD: { label: "طلا", icon: "Coins", color: "#F59E0B" },
  STOCK: { label: "سهام", icon: "LineChart", color: "#2563EB" },
  CRYPTO: { label: "ارز دیجیتال", icon: "Bitcoin", color: "#7C6CF0" },
  DEPOSIT: { label: "سپرده بانکی", icon: "Landmark", color: "#14B8A6" },
  OTHER: { label: "سایر", icon: "Wallet", color: "#78839B" },
} as const satisfies Record<string, InvestmentKindMeta>;

export type InvestmentKind = keyof typeof INVESTMENT_KINDS;

export const INVESTMENT_KIND_KEYS = Object.keys(INVESTMENT_KINDS) as InvestmentKind[];

export function investmentMeta(kind: InvestmentKind): InvestmentKindMeta {
  return INVESTMENT_KINDS[kind] ?? INVESTMENT_KINDS.OTHER;
}

export const PAYMENT_KINDS = {
  BILL: { label: "قبض و پرداخت", icon: "ReceiptText" },
  DEBT: { label: "بدهی", icon: "HandCoins" },
  INSTALLMENT: { label: "قسط", icon: "CalendarClock" },
  SUBSCRIPTION: { label: "اشتراک", icon: "ReceiptText" },
  RECEIVABLE: { label: "طلب از دیگران", icon: "HandCoins" },
} as const;

export type PaymentKind = keyof typeof PAYMENT_KINDS;

export const NAV_ITEMS = [
  { href: "/dashboard", label: "داشبورد", icon: "LayoutDashboard" },
  { href: "/transactions", label: "تراکنش‌ها", icon: "ArrowLeftRight" },
  { href: "/payments", label: "پرداخت‌ها", icon: "CalendarClock" },
  { href: "/tasks", label: "تسک‌ها", icon: "ListChecks" },
  { href: "/goals", label: "اهداف مالی", icon: "Target" },
  { href: "/budgets", label: "بودجه‌بندی", icon: "PieChart" },
  { href: "/investments", label: "سرمایه‌گذاری", icon: "TrendingUp" },
  { href: "/reports", label: "گزارش‌ها", icon: "BarChart3" },
] as const;

/** Pro-only navigation, rendered only for Pro/admin users. */
export const PRO_NAV_ITEMS = [
  { href: "/wallets", label: "کیف پول‌ها", icon: "Wallet" },
  { href: "/debts", label: "بدهی و طلب", icon: "HandCoins" },
  { href: "/net-worth", label: "ارزش خالص", icon: "TrendingUp" },
  { href: "/reconciliation", label: "تطبیق موجودی", icon: "Scale" },
  { href: "/documents", label: "اسناد حسابداری", icon: "ReceiptText" },
  { href: "/reports/pro", label: "گزارش پیشرفته", icon: "BarChart3" },
  { href: "/activity", label: "تاریخچه فعالیت", icon: "History" },
] as const;

export const GOAL_COLORS = [
  "#6D5EF0",
  "#2563EB",
  "#10B981",
  "#F59E0B",
  "#F05270",
  "#14B8A6",
] as const;

export const PAGE_SIZE = 20;
