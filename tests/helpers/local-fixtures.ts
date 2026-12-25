import { LOCAL_TABLES } from "../../src/lib/local/tables";
import type { SqlDriver, SqlValue } from "../../src/lib/local/types";

export async function insertRow(
  driver: SqlDriver,
  table: string,
  row: Record<string, SqlValue>,
): Promise<void> {
  const columns = Object.keys(row);
  await driver.execute(
    `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    columns.map((c) => row[c] ?? null),
  );
}

export async function deleteAllRows(driver: SqlDriver): Promise<void> {
  await driver.transaction(
    [...LOCAL_TABLES].reverse().map((table) => ({ sql: `DELETE FROM "${table}"` })),
  );
}

export async function countRows(driver: SqlDriver, table: string): Promise<number> {
  const rows = await driver.query(`SELECT COUNT(*) AS "count" FROM "${table}"`);
  return Number(rows[0]?.count ?? 0);
}

export async function tableCounts(driver: SqlDriver): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of LOCAL_TABLES) {
    counts[table] = await countRows(driver, table);
  }
  return counts;
}

/** One realistic row (or more) in every local table, with valid relations. */
export async function seedSample(driver: SqlDriver): Promise<void> {
  await insertRow(driver, "user_settings", {
    id: "us1",
    currency: "TOMAN",
    hideBalance: 1,
    dashboardBalanceMode: "TOTAL",
    reduceMotion: 0,
    notifyPayments: 1,
    notifyWeekly: 0,
    notifyGoals: 1,
    themeName: "ocean",
    themeMode: "dark",
  });
  await insertRow(driver, "user_feature", { id: "uf1", key: "tasks", enabled: 1 });
  await insertRow(driver, "category", {
    id: "c1",
    name: "خوراک",
    icon: "Utensils",
    color: "#F59E0B",
    type: "EXPENSE",
  });
  await insertRow(driver, "wallet_group", { id: "wg1", name: "بانک‌ها", sortOrder: 1 });
  await insertRow(driver, "wallet", {
    id: "w1",
    name: "کارت اصلی",
    type: "BANK",
    groupId: "wg1",
    initialBalance: "150000000",
    isPrimary: 1,
    allowNegative: 0,
    creditLimit: null,
  });
  await insertRow(driver, "wallet_opening_balance", {
    id: "wob1",
    walletId: "w1",
    amount: "150000000",
    note: "موجودی اولیه",
  });
  await insertRow(driver, "bank_account_profile", {
    id: "bap1",
    walletId: "w1",
    bankName: "بانک ملت",
    iban: "IR120120000000001234567890",
  });
  await insertRow(driver, "bank_card", {
    id: "bc1",
    walletId: "w1",
    title: "کارت ملت",
    last4: "1234",
    cardType: "DEBIT",
    isDefault: 1,
  });
  await insertRow(driver, "budget", {
    id: "b1",
    category: "خوراک",
    limitAmount: "5000000",
    month: "1405-10",
    periodType: "MONTHLY",
  });
  await insertRow(driver, "goal", {
    id: "g1",
    title: "پس‌انداز",
    targetAmount: "500000000",
    savedAmount: "100000000",
  });
  await insertRow(driver, "investment", {
    id: "i1",
    name: "طلا",
    kind: "GOLD",
    amountInvested: "10000000",
    currentValue: "11500000",
    purchasedAt: 1767561600000,
  });
  await insertRow(driver, "task", {
    id: "t1",
    title: "پرداخت قبض",
    tags: '["مالی","ماهانه"]',
    priority: "HIGH",
  });
  await insertRow(driver, "payment", {
    id: "p1",
    title: "اجاره",
    amount: "90000000",
    dueDate: 1767650000000,
    kind: "BILL",
  });
  await insertRow(driver, "debt", {
    id: "d1",
    type: "RECEIVABLE",
    title: "قرض به دوست",
    amount: "20000000",
    paidAmount: "7000000",
    personName: "سارا",
    walletId: "w1",
    status: "PARTIALLY_PAID",
  });
  await insertRow(driver, "wallet_reconciliation", {
    id: "wr1",
    walletId: "w1",
    calculatedBalance: "100",
    actualBalance: "90",
    difference: "-10",
    status: "PENDING",
  });
  await insertRow(driver, "wallet_document_sequence", { id: "wds1", year: 1405, lastNumber: 3 });
  await insertRow(driver, "transaction", {
    id: "tx1",
    title: "خرید نان",
    amount: "1250000",
    type: "EXPENSE",
    kind: "EXPENSE",
    category: "خوراک",
    date: 1767650000000,
    paymentId: "p1",
    budgetId: "b1",
    paymentSource: "OWN_WALLET",
    walletId: "w1",
    bankCardId: "bc1",
    linkedDebtId: "d1",
    affectsCash: 1,
    affectsReports: 1,
  });
  await insertRow(driver, "transaction", {
    id: "tx2",
    title: "درآمد ماه",
    amount: "123456789012345678901234567890",
    type: "INCOME",
    kind: "INCOME",
    category: "حقوق",
    date: 1767650000001,
    note: "متن تست \"نقل قول\" و 'تک‌کوتیشن'",
  });
  await insertRow(driver, "wallet_transfer", {
    id: "wt1",
    fromWalletId: "w1",
    toWalletId: "w1",
    amount: "5000000",
    date: 1767650000002,
  });
  await insertRow(driver, "budget_transfer", {
    id: "bt1",
    fromBudgetId: "b1",
    toBudgetId: "b1",
    amount: "1000000",
  });
  await insertRow(driver, "goal_contribution", {
    id: "gc1",
    goalId: "g1",
    amount: "10000000",
    direction: "DEPOSIT",
    date: 1767650000003,
  });
  await insertRow(driver, "debt_payment", {
    id: "dp1",
    debtId: "d1",
    amount: "7000000",
    walletId: "w1",
    transactionId: "tx1",
    date: 1767650000004,
  });
  await insertRow(driver, "task_completion", { id: "tc1", taskId: "t1", dateKey: "1405-10-05" });
}
