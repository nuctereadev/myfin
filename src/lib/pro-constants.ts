import type { DebtDisplayStatus } from "./ledger";

export const WALLET_TYPES = {
  BANK: { label: "حساب بانکی", icon: "Landmark", color: "#2563EB" },
  CASH: { label: "کیف نقدی", icon: "Wallet", color: "#10B981" },
  SAVINGS: { label: "پس‌انداز", icon: "PiggyBank", color: "#14B8A6" },
  EMERGENCY: { label: "صندوق اضطراری", icon: "ShieldCheck", color: "#F59E0B" },
  BUSINESS: { label: "حساب کسب‌وکار", icon: "Briefcase", color: "#6D5EF0" },
  INVESTMENT: { label: "حساب سرمایه‌گذاری", icon: "TrendingUp", color: "#0EA5E9" },
  CREDIT_CARD: { label: "کارت اعتباری", icon: "CreditCard", color: "#F05270" },
  DIGITAL: { label: "کیف پول دیجیتال", icon: "Smartphone", color: "#7C6CF0" },
  OTHER: { label: "سایر", icon: "MoreHorizontal", color: "#78839B" },
  CUSTOM: { label: "کیف پول سفارشی", icon: "Wallet", color: "#78839B" },
} as const;

export type WalletTypeKey = keyof typeof WALLET_TYPES;

export const WALLET_TYPE_KEYS = Object.keys(WALLET_TYPES) as WalletTypeKey[];

export function walletMeta(type: string) {
  return WALLET_TYPES[type as WalletTypeKey] ?? WALLET_TYPES.OTHER;
}

/** Curated icons users can pick for their own wallet card. */
export const WALLET_ICON_OPTIONS = [
  "Wallet",
  "Landmark",
  "PiggyBank",
  "ShieldCheck",
  "Briefcase",
  "TrendingUp",
  "CreditCard",
  "Smartphone",
  "Coins",
  "Building2",
  "Gem",
  "Banknote",
  "CircleDollarSign",
  "MoreHorizontal",
] as const;

export const WALLET_COLOR_OPTIONS = [
  "#2563EB",
  "#10B981",
  "#14B8A6",
  "#F59E0B",
  "#6D5EF0",
  "#0EA5E9",
  "#F05270",
  "#7C6CF0",
  "#78839B",
  "#EC4899",
] as const;

export const WALLET_GROUP_ICON_OPTIONS = [
  "Wallet",
  "PiggyBank",
  "Briefcase",
  "TrendingUp",
  "ShoppingBag",
  "Users",
  "Building2",
  "MoreHorizontal",
] as const;

/** Effective display metadata, honoring a custom type label and user styling. */
export function walletDisplayMeta(
  type: string,
  customType?: string | null,
  icon?: string | null,
  color?: string | null,
) {
  const base = walletMeta(type);
  return {
    label: type === "CUSTOM" && customType ? customType : base.label,
    icon: icon || base.icon,
    color: color || base.color,
  };
}

export const DEBT_STATUS_LABELS: Record<DebtDisplayStatus, string> = {
  UNPAID: "پرداخت‌نشده",
  PARTIALLY_PAID: "پرداخت جزئی",
  PAID: "تسویه‌شده",
  OVERDUE: "سررسید گذشته",
  CANCELLED: "لغو‌شده",
};

export const DEBT_STATUS_PILL: Record<DebtDisplayStatus, string> = {
  UNPAID: "n",
  PARTIALLY_PAID: "b",
  PAID: "g",
  OVERDUE: "r",
  CANCELLED: "n",
};

export const DEBT_STATUS_COLOR: Record<DebtDisplayStatus, string> = {
  UNPAID: "#F59E0B",
  PARTIALLY_PAID: "#2563EB",
  PAID: "#10B981",
  OVERDUE: "#F05270",
  CANCELLED: "#78839B",
};

export const DEBT_TYPE_LABELS = {
  PAYABLE: "بدهی من",
  RECEIVABLE: "طلب من",
} as const;

export const PAYMENT_SOURCE_LABELS = {
  OWN_WALLET: "از کیف پول من",
  THIRD_PARTY: "شخص دیگری پرداخت کرد",
  BORROWED: "با پول قرضی",
  OTHER: "منبع دیگر",
} as const;

export const RECONCILIATION_STATUS_LABELS = {
  PENDING: "در انتظار بررسی",
  VERIFIED: "تأیید‌شده",
  ADJUSTED: "اصلاح‌شده",
  PARTIALLY_ADJUSTED: "اصلاح جزئی",
  DISMISSED: "رد‌شده",
} as const;

export const TRANSACTION_KIND_LABELS: Record<string, string> = {
  INCOME: "درآمد",
  EXPENSE: "هزینه",
  TRANSFER: "انتقال",
  DEBT_GIVEN: "طلب (پول داده‌شده)",
  DEBT_RECEIVED: "بدهی (پول گرفته‌شده)",
  DEBT_REPAYMENT: "بازپرداخت بدهی",
  RECEIVABLE_COLLECTION: "وصول طلب",
  THIRD_PARTY_PURCHASE: "خرید شخص دیگر",
  REFUND: "برگشت وجه",
  ADJUSTMENT: "اصلاح موجودی",
};

export function transactionKindLabel(kind: string): string {
  return TRANSACTION_KIND_LABELS[kind] ?? kind;
}

export const WALLET_TYPE_PILL: Record<string, string> = {
  BANK: "b",
  CASH: "g",
  SAVINGS: "g",
  EMERGENCY: "r",
  BUSINESS: "b",
  INVESTMENT: "b",
  CREDIT_CARD: "r",
  DIGITAL: "b",
  OTHER: "n",
  CUSTOM: "n",
};
