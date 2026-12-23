export type CategoryKey =
  // Original keys stay in place so history stored before this change keeps resolving.
  | "income"
  | "shopping"
  | "food"
  | "services"
  | "transport"
  | "entertainment"
  | "health"
  | "other"
  // Additional income categories.
  | "salary"
  | "business"
  | "investment_profit"
  | "rent_income"
  | "gift_income"
  | "custody"
  | "loan_received"
  | "other_income"
  // Additional expense categories.
  | "groceries"
  | "restaurant"
  | "bills"
  | "rent"
  | "fuel"
  | "education"
  | "clothing"
  | "personal"
  | "gifts"
  | "travel"
  | "installments"
  | "subscriptions"
  | "custody_spend"
  | "loan_repayment";

export type TransactionType = "INCOME" | "EXPENSE";

export interface CategoryMeta {
  label: string;
  icon: string;
  color: string;
  type: TransactionType;
  /**
   * Money that enters the wallet but is not real income (custody money for
   * purchases, loans received). It changes cash but stays out of reports.
   */
  excludeFromReports?: boolean;
}

export const CATEGORIES: Record<CategoryKey, CategoryMeta> = {
  // ---- Income ("income" first: it is the default for income type) ----
  income: { label: "درآمد", icon: "ArrowDownLeft", color: "#10B981", type: "INCOME" },
  salary: { label: "حقوق و دستمزد", icon: "Briefcase", color: "#059669", type: "INCOME" },
  business: { label: "فروش و کسب‌وکار", icon: "Store", color: "#0D9488", type: "INCOME" },
  investment_profit: { label: "سود سرمایه‌گذاری", icon: "TrendingUp", color: "#2563EB", type: "INCOME" },
  rent_income: { label: "اجاره ملک", icon: "Building2", color: "#7C3AED", type: "INCOME" },
  gift_income: { label: "هدیه و کمک", icon: "Gift", color: "#DB2777", type: "INCOME" },
  custody: {
    label: "پول امانی خرید",
    icon: "HandCoins",
    color: "#D97706",
    type: "INCOME",
    excludeFromReports: true,
  },
  loan_received: {
    label: "قرض",
    icon: "Landmark",
    color: "#64748B",
    type: "INCOME",
    excludeFromReports: true,
  },
  other_income: { label: "سایر درآمدها", icon: "CircleDollarSign", color: "#0891B2", type: "INCOME" },

  // ---- Expenses ("shopping" first: it is the default for expense type) ----
  shopping: { label: "خرید و وسایل", icon: "ShoppingBag", color: "#2563EB", type: "EXPENSE" },
  groceries: { label: "خواربار", icon: "ShoppingBasket", color: "#22C55E", type: "EXPENSE" },
  food: { label: "خوراک و نوشیدنی", icon: "Utensils", color: "#F59E0B", type: "EXPENSE" },
  restaurant: { label: "کافه و رستوران", icon: "Coffee", color: "#D97706", type: "EXPENSE" },
  services: { label: "خدمات و اینترنت", icon: "Wifi", color: "#14B8A6", type: "EXPENSE" },
  bills: { label: "قبوض و شارژ", icon: "ReceiptText", color: "#0EA5E9", type: "EXPENSE" },
  rent: { label: "اجاره و مسکن", icon: "Home", color: "#8B5CF6", type: "EXPENSE" },
  transport: { label: "حمل‌ونقل", icon: "Car", color: "#0EA5E9", type: "EXPENSE" },
  fuel: { label: "سوخت و بنزین", icon: "Fuel", color: "#F97316", type: "EXPENSE" },
  entertainment: { label: "سرگرمی", icon: "Gamepad2", color: "#7C6CF0", type: "EXPENSE" },
  health: { label: "سلامت", icon: "HeartPulse", color: "#EC4899", type: "EXPENSE" },
  education: { label: "آموزش", icon: "GraduationCap", color: "#3B82F6", type: "EXPENSE" },
  clothing: { label: "پوشاک", icon: "Shirt", color: "#EC4899", type: "EXPENSE" },
  personal: { label: "آرایشی و بهداشتی", icon: "Sparkles", color: "#F472B6", type: "EXPENSE" },
  gifts: { label: "هدیه و مناسبت", icon: "Gift", color: "#E11D48", type: "EXPENSE" },
  travel: { label: "سفر", icon: "Plane", color: "#06B6D4", type: "EXPENSE" },
  installments: { label: "قسط و وام", icon: "CreditCard", color: "#A855F7", type: "EXPENSE" },
  subscriptions: { label: "اشتراک و نرم‌افزار", icon: "Smartphone", color: "#6366F1", type: "EXPENSE" },
  other: { label: "سایر موارد", icon: "MoreHorizontal", color: "#78839B", type: "EXPENSE" },
  custody_spend: {
    label: "خرج از پول امانی",
    icon: "Banknote",
    color: "#D97706",
    type: "EXPENSE",
    excludeFromReports: true,
  },
  loan_repayment: {
    label: "بازپرداخت قرض",
    icon: "Landmark",
    color: "#64748B",
    type: "EXPENSE",
    excludeFromReports: true,
  },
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

/** Short type label shown next to a transaction; excluded rows are not income/expense. */
export function categoryTypeLabel(
  type: TransactionType,
  excludeFromReports?: boolean,
): string {
  if (!excludeFromReports) return type === "INCOME" ? "درآمد" : "هزینه";
  return type === "INCOME" ? "ورود پول" : "خروج پول";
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
