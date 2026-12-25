import { insertRow } from "./local-fixtures";
import type { SqlDriver } from "../../src/lib/local/types";
import {
  createLocalTransactions,
  type LocalTransactions,
  type LocalTransactionsOptions,
  type TransactionEntitlements,
} from "../../src/lib/local/transactions";

export const NOW = new Date("2026-12-25T10:00:00.000Z");

export const PRO: TransactionEntitlements = {
  advancedTransactionTypes: true,
  multipleWallets: true,
  thirdPartyPurchases: true,
};

export const FREE: TransactionEntitlements = {
  advancedTransactionTypes: false,
  multipleWallets: false,
  thirdPartyPurchases: false,
};

export function atNoon(isoDate: string): number {
  return Date.parse(`${isoDate}T12:00:00.000Z`);
}

export function makeStore(
  driver: SqlDriver,
  options: Partial<LocalTransactionsOptions> = {},
): LocalTransactions {
  return createLocalTransactions({
    driver,
    now: () => NOW,
    entitlements: PRO,
    ...options,
  });
}

/**
 * Deterministic dataset that mirrors the fields the server data/action layer
 * reads: categories (built-in + custom), wallets, cards, budgets, a payment,
 * linked debts, cash/debt/transfer/legacy-payment transactions and transfers.
 */
export async function seedTransactionsFixture(driver: SqlDriver): Promise<void> {
  await insertRow(driver, "category", {
    id: "cat_food_custom",
    name: "خوراک",
    icon: "Utensils",
    color: "#F59E0B",
    type: "EXPENSE",
    createdAt: 1000,
  });
  await insertRow(driver, "category", {
    id: "cat_pet",
    name: "حیوان خانگی",
    icon: "HeartPulse",
    color: "#EC4899",
    type: "EXPENSE",
    createdAt: 2000,
  });

  await insertRow(driver, "wallet", {
    id: "w_bank",
    name: "کارت بانکی",
    type: "BANK",
    initialBalance: "10000000",
    isPrimary: 1,
    allowNegative: 0,
    createdAt: 1000,
  });
  await insertRow(driver, "wallet", {
    id: "w_cash",
    name: "نقدی",
    type: "CASH",
    initialBalance: "500000",
    allowNegative: 0,
    createdAt: 1001,
  });
  await insertRow(driver, "wallet", {
    id: "w_credit",
    name: "اعتباری",
    type: "CREDIT_CARD",
    initialBalance: "0",
    allowNegative: 0,
    createdAt: 1002,
  });
  await insertRow(driver, "wallet", {
    id: "w_neg",
    name: "اجازه منفی",
    type: "CASH",
    initialBalance: "100000",
    allowNegative: 1,
    createdAt: 1003,
  });
  await insertRow(driver, "wallet", {
    id: "w_archived",
    name: "بایگانی",
    type: "BANK",
    initialBalance: "1000",
    archivedAt: 100,
    createdAt: 1004,
  });

  await insertRow(driver, "bank_card", {
    id: "card_ok",
    walletId: "w_bank",
    title: "کارت اصلی",
    last4: "1234",
    isArchived: 0,
    createdAt: 1000,
  });
  await insertRow(driver, "bank_card", {
    id: "card_arch",
    walletId: "w_bank",
    title: "کارت بایگانی",
    last4: "9999",
    isArchived: 1,
    archivedAt: 100,
    createdAt: 1001,
  });
  await insertRow(driver, "bank_card", {
    id: "card_cash",
    walletId: "w_cash",
    title: "کارت نقدی",
    last4: "5555",
    isArchived: 0,
    createdAt: 1002,
  });

  await insertRow(driver, "budget", {
    id: "b_food",
    category: "food",
    limitAmount: "5000000",
    allocatedAmount: "5000000",
    month: "1405-10",
    periodType: "MONTHLY",
    periodEnd: null,
    archivedAt: null,
    createdAt: 1000,
  });
  await insertRow(driver, "budget", {
    id: "b_archived",
    category: "shopping",
    limitAmount: "1000",
    month: "1405-10",
    periodType: "MONTHLY",
    archivedAt: 100,
    createdAt: 2000,
  });
  await insertRow(driver, "budget", {
    id: "b_expired",
    category: "personal",
    limitAmount: "1000",
    month: "1405-09",
    periodType: "MONTHLY",
    periodEnd: Date.parse("2026-12-01T12:00:00.000Z"),
    createdAt: 500,
  });

  await insertRow(driver, "payment", {
    id: "pay_1",
    title: "قسط",
    amount: "1000000",
    paidAmount: "0",
    dueDate: atNoon("2026-12-30"),
    kind: "BILL",
    createdAt: 1,
  });
  await insertRow(driver, "debt", {
    id: "debt_open",
    type: "PAYABLE",
    title: "بدهی باز",
    amount: "1000000",
    paidAmount: "0",
    personName: "علی",
    status: "UNPAID",
    createdDate: 1,
    createdAt: 1,
  });
  await insertRow(driver, "debt", {
    id: "debt_paid",
    type: "PAYABLE",
    title: "بدهی تسویه",
    amount: "500000",
    paidAmount: "500000",
    personName: "رضا",
    status: "PAID",
    createdDate: 1,
    createdAt: 1,
  });

  const baseTx = {
    userId: "local",
    paymentSource: "OWN_WALLET",
    affectsCash: 1,
    affectsReports: 1,
    kind: "EXPENSE",
  };

  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_month_food",
    title: "Coffee morning",
    amount: "200000",
    type: "EXPENSE",
    category: "food",
    date: atNoon("2026-12-24"),
    note: "With Milk",
    walletId: "w_bank",
    budgetId: "b_food",
    createdAt: 1000,
    updatedAt: 1000,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_month_salary",
    title: "حقوق آذر",
    amount: "3000000",
    type: "INCOME",
    kind: "INCOME",
    category: "salary",
    date: atNoon("2026-12-23"),
    note: null,
    walletId: "w_bank",
    createdAt: 1001,
    updatedAt: 1001,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_3m_food",
    title: "نان سنگک",
    amount: "50000",
    type: "EXPENSE",
    category: "food",
    date: atNoon("2026-11-20"),
    note: "از نانوایی",
    walletId: "w_cash",
    createdAt: 1002,
    updatedAt: 1002,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_year_travel",
    title: "بلیط",
    amount: "70000",
    type: "EXPENSE",
    category: "travel",
    date: atNoon("2026-05-01"),
    note: null,
    walletId: null,
    createdAt: 1003,
    updatedAt: 1003,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_last_year",
    title: "پارسال",
    amount: "90000",
    type: "EXPENSE",
    category: "food",
    date: atNoon("2025-12-01"),
    note: null,
    walletId: null,
    createdAt: 1004,
    updatedAt: 1004,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_duplicate_title",
    title: "coffee COLD",
    amount: "10000",
    type: "EXPENSE",
    category: "food",
    date: atNoon("2026-12-24"),
    note: null,
    walletId: "w_bank",
    createdAt: 1005,
    updatedAt: 1005,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_deleted",
    title: "حذف شده",
    amount: "40000",
    type: "EXPENSE",
    category: "food",
    date: atNoon("2026-12-23"),
    note: null,
    walletId: "w_bank",
    createdAt: 1006,
    updatedAt: 1006,
    deletedAt: 2000,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_transfer",
    title: "انتقال",
    amount: "120000",
    type: "EXPENSE",
    kind: "TRANSFER",
    category: "other",
    date: atNoon("2026-12-21"),
    note: null,
    walletId: "w_bank",
    affectsReports: 0,
    createdAt: 1007,
    updatedAt: 1007,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_third_party_open",
    title: "خرید با پول علی",
    amount: "300000",
    type: "EXPENSE",
    kind: "THIRD_PARTY_PURCHASE",
    category: "shopping",
    date: atNoon("2026-12-20"),
    note: null,
    paymentSource: "THIRD_PARTY",
    walletId: "w_bank",
    linkedDebtId: "debt_open",
    affectsCash: 0,
    createdAt: 1008,
    updatedAt: 1008,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_third_party_paid",
    title: "خرید با پول رضا",
    amount: "500000",
    type: "EXPENSE",
    kind: "THIRD_PARTY_PURCHASE",
    category: "shopping",
    date: atNoon("2026-12-19"),
    note: null,
    paymentSource: "THIRD_PARTY",
    linkedDebtId: "debt_paid",
    affectsCash: 0,
    createdAt: 1009,
    updatedAt: 1009,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_excluded",
    title: "خرج امانی",
    amount: "80000",
    type: "EXPENSE",
    category: "custody_spend",
    date: atNoon("2026-12-18"),
    note: null,
    walletId: "w_bank",
    affectsReports: 0,
    createdAt: 1010,
    updatedAt: 1010,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_refund",
    title: "بازگشت وجه",
    amount: "30000",
    type: "EXPENSE",
    kind: "REFUND",
    category: "food",
    date: atNoon("2026-12-17"),
    note: null,
    walletId: "w_bank",
    createdAt: 1011,
    updatedAt: 1011,
  });
  await insertRow(driver, "transaction", {
    ...baseTx,
    id: "t_payment",
    title: "پرداخت قسط",
    amount: "300000",
    type: "EXPENSE",
    category: "bills",
    date: atNoon("2026-12-16"),
    note: null,
    paymentId: "pay_1",
    walletId: null,
    createdAt: 1012,
    updatedAt: 1012,
  });

  await insertRow(driver, "wallet_transfer", {
    id: "wt_in",
    fromWalletId: "w_cash",
    toWalletId: "w_bank",
    amount: "200000",
    date: atNoon("2026-12-15"),
    cancelledAt: null,
  });
  await insertRow(driver, "wallet_transfer", {
    id: "wt_out",
    fromWalletId: "w_bank",
    toWalletId: "w_cash",
    amount: "50000",
    date: atNoon("2026-12-14"),
    cancelledAt: null,
  });
  await insertRow(driver, "wallet_transfer", {
    id: "wt_cancelled",
    fromWalletId: "w_bank",
    toWalletId: "w_cash",
    amount: "999999",
    date: atNoon("2026-12-13"),
    cancelledAt: 123,
  });
}
