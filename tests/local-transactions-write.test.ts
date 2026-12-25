import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { openLocalDatabase } from "../src/lib/local/database";
import { insertRow } from "./helpers/local-fixtures";
import { LOCAL_USER_ID } from "../src/lib/local/tables";
import type { SqlValue } from "../src/lib/local/types";
import type { ActionResult } from "../src/lib/validations";
import {
  FREE,
  NOW,
  PRO,
  atNoon,
  makeStore,
  seedTransactionsFixture,
} from "./helpers/local-transaction-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-tx-write-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(dir);
  drivers.push(driver);
  await openLocalDatabase({ driver });
  return driver;
}

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function setup() {
  const driver = await freshDb();
  await seedTransactionsFixture(driver);
  return {
    driver,
    pro: makeStore(driver, { entitlements: PRO }),
    free: makeStore(driver, { entitlements: FREE }),
  };
}

async function rowById(driver: NodeSqlDriver, table: string, id: string) {
  const rows = await driver.query<Record<string, SqlValue>>(
    `SELECT * FROM "${table}" WHERE "id" = ?`,
    [id],
  );
  return rows[0];
}

function idOf(result: ActionResult): string {
  if (!result.ok) throw new Error(result.error);
  const data = result.data as { id?: string } | undefined;
  if (!data?.id) throw new Error("missing id");
  return data.id;
}

const simpleExpense = {
  title: "خرید نان",
  amount: "125000",
  type: "EXPENSE",
  category: "food",
  date: "2026-12-25",
  note: "",
};

describe("local transactions create", () => {
  it("keeps schema validation messages and basic rules", async () => {
    const { driver, free } = await setup();

    expect(await free.createTransaction({ ...simpleExpense, title: "" })).toMatchObject({
      ok: false,
      fieldErrors: { title: "عنوان را وارد کنید" },
    });
    expect(await free.createTransaction({ ...simpleExpense, amount: "0" })).toMatchObject({
      ok: false,
      fieldErrors: { amount: "مبلغ باید بیشتر از صفر باشد" },
    });
    expect(
      await free.createTransaction({ ...simpleExpense, amount: "1000.5" }),
    ).toMatchObject({ ok: false, fieldErrors: { amount: "مبلغ را بدون اعشار وارد کنید" } });
    expect(
      await free.createTransaction({ ...simpleExpense, date: "2026-13-40" }),
    ).toMatchObject({ ok: false, fieldErrors: { date: "تاریخ را انتخاب کنید" } });
    expect(
      await free.createTransaction({ ...simpleExpense, category: "missing" }),
    ).toEqual({ ok: false, error: "دسته‌بندی انتخاب‌شده معتبر نیست" });
    expect(
      await free.createTransaction({
        ...simpleExpense,
        category: "food",
        type: "INCOME",
      }),
    ).toEqual({ ok: false, error: "دسته‌بندی انتخاب‌شده با نوع تراکنش هم‌خوانی ندارد" });

    const created = await free.createTransaction(simpleExpense);
    const id = idOf(created);
    const row = (await rowById(driver, "transaction", id))!;
    expect(row).toMatchObject({
      userId: LOCAL_USER_ID,
      title: "خرید نان",
      amount: "125000",
      type: "EXPENSE",
      kind: "EXPENSE",
      category: "food",
      date: atNoon("2026-12-25"),
      note: null,
      paymentSource: "OWN_WALLET",
      walletId: null,
      bankCardId: null,
      linkedDebtId: null,
      paymentId: null,
      budgetId: "b_food",
      affectsCash: 1,
      affectsReports: 1,
      verifiedAt: null,
      deletedAt: null,
      createdAt: NOW.getTime(),
      updatedAt: NOW.getTime(),
    });

    const income = await free.createTransaction({
      title: "پاداش",
      amount: "900000",
      type: "INCOME",
      category: "salary",
      date: "2026-12-25",
    });
    const incomeRow = (await rowById(driver, "transaction", idOf(income)))!;
    expect(incomeRow).toMatchObject({
      type: "INCOME",
      kind: "INCOME",
      budgetId: null,
      affectsCash: 1,
      affectsReports: 1,
    });
  });

  it("enforces plan gates, wallet ownership, ledger kinds and report flags", async () => {
    const { driver, pro, free } = await setup();

    const gated = { ...simpleExpense, walletId: "w_bank" };
    expect(await free.createTransaction(gated)).toEqual({
      ok: false,
      error: "ثبت تراکنش‌های پیشرفته مخصوص اشتراک حرفه‌ای است",
    });
    expect(
      await free.createTransaction({ ...simpleExpense, kind: "REFUND" }),
    ).toEqual({
      ok: false,
      error: "ثبت تراکنش‌های پیشرفته مخصوص اشتراک حرفه‌ای است",
    });

    const noMulti = makeStore(driver, {
      entitlements: { ...PRO, multipleWallets: false },
    });
    expect(await noMulti.createTransaction(gated)).toEqual({
      ok: false,
      error: "اتصال تراکنش به کیف پول مخصوص اشتراک حرفه‌ای است",
    });
    const noThird = makeStore(driver, {
      entitlements: { ...PRO, thirdPartyPurchases: false },
    });
    expect(
      await noThird.createTransaction({
        ...simpleExpense,
        paymentSource: "THIRD_PARTY",
        personName: "علی",
      }),
    ).toEqual({
      ok: false,
      error: "ثبت خرید پرداخت‌شده توسط شخص دیگر مخصوص اشتراک حرفه‌ای است",
    });

    expect(
      await pro.createTransaction({ ...simpleExpense, walletId: "nope" }),
    ).toEqual({ ok: false, error: "کیف پول انتخاب‌شده معتبر نیست" });
    expect(
      await pro.createTransaction({ ...simpleExpense, walletId: "w_archived" }),
    ).toEqual({ ok: false, error: "کیف پول انتخاب‌شده معتبر نیست" });
    expect(
      await pro.createTransaction({ ...simpleExpense, kind: "TRANSFER" }),
    ).toEqual({
      ok: false,
      error: "این نوع تراکنش باید از صفحه بدهی، کیف پول یا تطبیق موجودی ثبت شود",
    });
    expect(
      await pro.createTransaction({
        ...simpleExpense,
        type: "INCOME",
        category: "salary",
        paymentSource: "THIRD_PARTY",
        personName: "علی",
      }),
    ).toEqual({
      ok: false,
      error: "خرید پرداخت‌شده توسط شخص دیگر فقط برای هزینه است",
    });

    const refund = await pro.createTransaction({
      ...simpleExpense,
      kind: "REFUND",
      amount: "5000",
    });
    expect(await rowById(driver, "transaction", idOf(refund))).toMatchObject({
      kind: "REFUND",
      affectsCash: 1,
      affectsReports: 1,
    });

    const excludedExpense = await pro.createTransaction({
      ...simpleExpense,
      category: "custody_spend",
    });
    expect(await rowById(driver, "transaction", idOf(excludedExpense))).toMatchObject({
      category: "custody_spend",
      affectsCash: 1,
      affectsReports: 0,
    });
    const excludedIncome = await pro.createTransaction({
      title: "قرض گرفته شده",
      amount: "50000",
      type: "INCOME",
      category: "loan_received",
      date: "2026-12-25",
    });
    expect(await rowById(driver, "transaction", idOf(excludedIncome))).toMatchObject({
      category: "loan_received",
      affectsCash: 1,
      affectsReports: 0,
    });

    const custom = await pro.createTransaction({
      ...simpleExpense,
      category: "custom:cat_pet",
    });
    expect(await rowById(driver, "transaction", idOf(custom))).toMatchObject({
      category: "custom:cat_pet",
    });
    expect(
      await pro.createTransaction({ ...simpleExpense, category: "custom:missing" }),
    ).toEqual({ ok: false, error: "دسته‌بندی انتخاب‌شده معتبر نیست" });
  });

  it("creates third-party purchases with an automatic payable debt", async () => {
    const { driver, pro } = await setup();
    const thirdParty = {
      title: "خرید با پول علی",
      amount: "250000",
      type: "EXPENSE",
      category: "shopping",
      date: "2026-12-25",
      paymentSource: "THIRD_PARTY",
    };

    expect(await pro.createTransaction(thirdParty)).toMatchObject({
      ok: false,
      fieldErrors: { personName: "نام شخص یا سازمان پرداخت‌کننده را وارد کنید" },
    });

    const before = await pro.getWalletBalance(LOCAL_USER_ID, "w_bank");
    const created = await pro.createTransaction({
      ...thirdParty,
      personName: "علی",
      walletId: "w_bank",
    });
    const id = idOf(created);
    const tx = (await rowById(driver, "transaction", id))!;
    expect(tx).toMatchObject({
      kind: "THIRD_PARTY_PURCHASE",
      paymentSource: "THIRD_PARTY",
      affectsCash: 0,
      affectsReports: 1,
      walletId: "w_bank",
    });
    const debtId = tx.linkedDebtId as string;
    expect(debtId).toBeTruthy();
    const debt = (await rowById(driver, "debt", debtId))!;
    expect(debt).toMatchObject({
      userId: LOCAL_USER_ID,
      type: "PAYABLE",
      title: "خرید با پول علی",
      amount: "250000",
      paidAmount: "0",
      personName: "علی",
      personType: "PERSON",
      description: "خرید پرداخت‌شده توسط شخص دیگر؛ این بدهی به‌صورت خودکار ثبت شد.",
      status: "UNPAID",
      createdDate: atNoon("2026-12-25"),
      walletId: "w_bank",
    });
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(before);
  });

  it("enforces the wallet cash guard and allows credit/negative wallets", async () => {
    const { driver, pro } = await setup();
    const expenseOn = (walletId: string, amount: string) => ({
      ...simpleExpense,
      amount,
      walletId,
    });

    expect(
      await pro.createTransaction(expenseOn("w_cash", "400000")),
    ).toEqual({
      ok: false,
      error:
        "موجودی کیف پول «نقدی» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.",
    });
    expect(
      await pro.createTransaction(expenseOn("w_bank", "12810000")),
    ).toEqual({
      ok: false,
      error:
        "موجودی کیف پول «کارت بانکی» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.",
    });

    const cashExpense = await pro.createTransaction(expenseOn("w_cash", "100000"));
    expect(cashExpense.ok).toBe(true);
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_cash")).toBe(200_000n);

    const cashIncome = await pro.createTransaction({
      title: "درآمد نقدی",
      amount: "50000",
      type: "INCOME",
      category: "salary",
      date: "2026-12-25",
      walletId: "w_cash",
    });
    expect(cashIncome.ok).toBe(true);
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_cash")).toBe(250_000n);

    const creditExpense = await pro.createTransaction(expenseOn("w_credit", "1000000"));
    expect(creditExpense.ok).toBe(true);
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_credit")).toBe(-1_000_000n);

    const negativeAllowed = await pro.createTransaction(expenseOn("w_neg", "500000"));
    expect(negativeAllowed.ok).toBe(true);
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_neg")).toBe(-400_000n);

    const rows = await driver.query<{ amount: string }>(
      `SELECT "amount" FROM "transaction" WHERE "id" = ?`,
      [idOf(cashExpense)],
    );
    expect(rows[0]?.amount).toBe("100000");
  });

  it("links budgets and bank cards with the same validation rules", async () => {
    const { driver, pro } = await setup();
    const payload = {
      ...simpleExpense,
      walletId: "w_bank",
      bankCardId: "card_ok",
      amount: "1000",
    };
    const withCard = await pro.createTransaction(payload);
    const tx = (await rowById(driver, "transaction", idOf(withCard)))!;
    expect(tx.bankCardId).toBe("card_ok");
    expect(tx.budgetId).toBe("b_food");

    const archivedBudget = await pro.createTransaction({
      ...payload,
      category: "shopping",
      bankCardId: "card_ok",
    });
    expect((await rowById(driver, "transaction", idOf(archivedBudget)))!.budgetId).toBeNull();

    const expiredBudget = await pro.createTransaction({
      ...payload,
      category: "personal",
      bankCardId: "card_ok",
    });
    expect((await rowById(driver, "transaction", idOf(expiredBudget)))!.budgetId).toBeNull();

    const wrongWallet = { ...payload, bankCardId: "card_cash" };
    expect(await pro.createTransaction(wrongWallet)).toEqual({
      ok: false,
      error: "کارت انتخاب‌شده متعلق به این کیف پول نیست",
    });
    expect(await pro.createTransaction({ ...payload, bankCardId: "nope" })).toEqual({
      ok: false,
      error: "کارت انتخاب‌شده معتبر نیست",
    });
    expect(await pro.createTransaction({ ...payload, bankCardId: "card_arch" })).toEqual({
      ok: false,
      error: "کارت بایگانی‌شده برای تراکنش جدید قابل انتخاب نیست",
    });
    const withoutWallet: Record<string, unknown> = { ...payload, bankCardId: "card_ok" };
    delete withoutWallet.walletId;
    expect(await pro.createTransaction(withoutWallet)).toEqual({
      ok: false,
      error: "کارت انتخاب‌شده متعلق به این کیف پول نیست",
    });
  });

  it("keeps BigInt precision and emits local change events", async () => {
    const { driver } = await setup();
    const changes: { type: string; id: string }[] = [];
    const pro = makeStore(driver, {
      entitlements: PRO,
      onChange: (change) => changes.push(change),
    });

    const huge = await pro.createTransaction({
      title: "درآمد بزرگ",
      amount: "999999999999",
      type: "INCOME",
      category: "salary",
      date: "2026-12-25",
    });
    const id = idOf(huge);
    const row = (await rowById(driver, "transaction", id))!;
    expect(typeof row.amount).toBe("string");
    expect(row.amount).toBe("999999999999");
    expect(changes).toEqual([{ type: "created", id }]);
    const list = await pro.getTransactions(LOCAL_USER_ID, { q: "درآمد بزرگ" });
    expect(list.rows[0]?.amount).toBe(999999999999);

    await insertRow(driver, "wallet", {
      id: "w_big",
      name: "کیف بزرگ",
      type: "BANK",
      initialBalance: "9007199254740993",
      allowNegative: 0,
      createdAt: 5000,
    });
    const small = await pro.createTransaction({
      title: "یک واحد",
      amount: "1",
      type: "INCOME",
      category: "salary",
      date: "2026-12-25",
      walletId: "w_big",
    });
    expect(small.ok).toBe(true);
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_big")).toBe(9007199254740994n);
  });
});

describe("local transactions update", () => {
  it("updates fields, keeps server guards and free/advanced rules", async () => {
    const { driver, pro, free } = await setup();
    const payload = {
      title: "Coffee morning 2",
      amount: "150000",
      type: "EXPENSE",
      category: "food",
      date: "2026-12-22",
      note: "new note",
    };
    const result = await pro.updateTransaction("t_month_food", payload);
    expect(result).toEqual({ ok: true });
    const row = (await rowById(driver, "transaction", "t_month_food"))!;
    expect(row).toMatchObject({
      title: "Coffee morning 2",
      amount: "150000",
      type: "EXPENSE",
      kind: "EXPENSE",
      category: "food",
      date: atNoon("2026-12-22"),
      note: "new note",
      budgetId: "b_food",
      walletId: "w_bank",
      createdAt: 1000,
      updatedAt: NOW.getTime(),
    });
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(12_760_000n);
    const listed = await pro.getTransactions(LOCAL_USER_ID, { q: "Coffee morning 2" });
    expect(listed.rows).toHaveLength(1);
    expect(listed.rows[0]).toMatchObject({
      id: "t_month_food",
      title: "Coffee morning 2",
      amount: 150000,
      date: new Date(atNoon("2026-12-22")).toISOString(),
      note: "new note",
    });

    expect(
      await pro.updateTransaction("missing", payload),
    ).toEqual({ ok: false, error: "این تراکنش پیدا نشد" });
    expect(
      await pro.updateTransaction("t_deleted", payload),
    ).toEqual({ ok: false, error: "این تراکنش پیدا نشد" });
    expect(
      await pro.updateTransaction("t_transfer", {
        ...simpleExpense,
        date: "2026-12-21",
      }),
    ).toEqual({
      ok: false,
      error: "این تراکنش سیستمی است و باید از صفحه بدهی، کیف پول یا تطبیق موجودی مدیریت شود",
    });
    expect(await pro.updateTransaction("t_month_food", { ...payload, title: "" })).toMatchObject({
      ok: false,
      fieldErrors: { title: "عنوان را وارد کنید" },
    });

    expect(await free.updateTransaction("t_month_food", payload)).toEqual({
      ok: false,
      error: "ویرایش تراکنش‌های پیشرفته مخصوص اشتراک حرفه‌ای است",
    });
    expect(
      await free.updateTransaction("t_last_year", {
        title: "پارسال ۲",
        amount: "95000",
        type: "EXPENSE",
        category: "food",
        date: "2025-12-02",
        note: "",
      }),
    ).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", "t_last_year")).toMatchObject({
      title: "پارسال ۲",
      amount: "95000",
      date: atNoon("2025-12-02"),
    });
  });

  it("guards wallet balances, moves between wallets and toggles report flags", async () => {
    const { driver, pro, free } = await setup();
    const base = {
      title: "نان سنگک",
      type: "EXPENSE",
      category: "food",
      date: "2026-11-20",
      note: "",
    };

    expect(
      await pro.updateTransaction("t_3m_food", { ...base, amount: "400000" }),
    ).toEqual({
      ok: false,
      error:
        "موجودی کیف پول «نقدی» برای این عملیات کافی نیست. ثبت موجودی منفی برای این کیف پول غیرفعال است.",
    });
    expect(
      await pro.updateTransaction("t_3m_food", { ...base, amount: "250000" }),
    ).toEqual({ ok: true });
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_cash")).toBe(100_000n);

    expect(
      await pro.updateTransaction("t_3m_food", {
        ...base,
        amount: "250000",
        walletId: "w_bank",
      }),
    ).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", "t_3m_food")).toMatchObject({
      walletId: "w_bank",
      amount: "250000",
    });
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_cash")).toBe(350_000n);
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(12_460_000n);

    expect(
      await pro.updateTransaction("t_month_food", {
        title: "درآمد اصلاح‌شده",
        amount: "100000",
        type: "INCOME",
        category: "salary",
        date: "2026-12-24",
        note: "",
      }),
    ).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", "t_month_food")).toMatchObject({
      type: "INCOME",
      kind: "INCOME",
      budgetId: null,
      affectsCash: 1,
      affectsReports: 1,
      walletId: "w_bank",
    });
    expect(await pro.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(12_760_000n);

    expect(
      await free.updateTransaction("t_last_year", {
        title: "پارسال",
        amount: "90000",
        type: "EXPENSE",
        category: "custody_spend",
        date: "2025-12-01",
        note: "",
      }),
    ).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", "t_last_year")).toMatchObject({
      category: "custody_spend",
      affectsCash: 1,
      affectsReports: 0,
    });
  });

  it("syncs legacy payment rows on update and delete", async () => {
    const { driver, free } = await setup();
    const base = {
      title: "پرداخت قسط",
      type: "EXPENSE",
      category: "bills",
      date: "2026-12-16",
      note: "",
    };

    expect(await free.updateTransaction("t_payment", { ...base, amount: "400000" })).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", "t_payment")).toMatchObject({ amount: "400000" });
    expect(await rowById(driver, "payment", "pay_1")).toMatchObject({
      paidAmount: "100000",
      paidAt: null,
    });

    expect(await free.updateTransaction("t_payment", { ...base, amount: "1000000" })).toEqual({ ok: true });
    expect(await rowById(driver, "payment", "pay_1")).toMatchObject({
      paidAmount: "700000",
      paidAt: null,
    });

    expect(await free.updateTransaction("t_payment", { ...base, amount: "1300000" })).toEqual({ ok: true });
    expect(await rowById(driver, "payment", "pay_1")).toMatchObject({
      paidAmount: "1000000",
      paidAt: NOW.getTime(),
    });

    expect(await free.updateTransaction("t_payment", { ...base, amount: "900000" })).toEqual({ ok: true });
    expect(await rowById(driver, "payment", "pay_1")).toMatchObject({
      paidAmount: "600000",
      paidAt: null,
    });

    expect(await free.deleteTransaction("t_payment")).toEqual({ ok: true });
    expect(await rowById(driver, "payment", "pay_1")).toMatchObject({
      paidAmount: "0",
      paidAt: null,
    });
    expect(await rowById(driver, "transaction", "t_payment")).toMatchObject({
      deletedAt: NOW.getTime(),
      updatedAt: NOW.getTime(),
    });
  });

  it("keeps linked payable debts in sync on third-party updates", async () => {
    const { driver, pro } = await setup();
    const created = await pro.createTransaction({
      title: "خرید اول",
      amount: "250000",
      type: "EXPENSE",
      category: "shopping",
      date: "2026-12-25",
      paymentSource: "THIRD_PARTY",
      personName: "علی",
    });
    const txId = idOf(created);
    const debtId = (await rowById(driver, "transaction", txId))!.linkedDebtId as string;

    expect(
      await pro.updateTransaction(txId, {
        title: "خرید ویرایش‌شده",
        amount: "350000",
        type: "EXPENSE",
        category: "shopping",
        date: "2026-12-25",
        paymentSource: "THIRD_PARTY",
        personName: "حسن",
      }),
    ).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", txId)).toMatchObject({
      title: "خرید ویرایش‌شده",
      amount: "350000",
      kind: "THIRD_PARTY_PURCHASE",
      paymentSource: "THIRD_PARTY",
      affectsCash: 0,
      linkedDebtId: debtId,
    });
    expect(await rowById(driver, "debt", debtId)).toMatchObject({
      title: "خرید ویرایش‌شده",
      amount: "350000",
      personName: "حسن",
      status: "UNPAID",
    });

    await driver.execute(
      `UPDATE "debt" SET "paidAmount" = '100000', "status" = 'PARTIALLY_PAID' WHERE "id" = ?`,
      [debtId],
    );
    const part = {
      title: "خرید ویرایش‌شده",
      type: "EXPENSE",
      category: "shopping",
      date: "2026-12-25",
      paymentSource: "THIRD_PARTY",
      personName: "حسن",
    };
    expect(
      await pro.updateTransaction(txId, { ...part, amount: "50000" }),
    ).toEqual({
      ok: false,
      error: "مبلغ جدید از مبلغ پرداخت‌شده بابت بدهی کمتر است",
    });
    expect(
      await pro.updateTransaction(txId, { ...part, amount: "400000" }),
    ).toEqual({ ok: true });
    expect(await rowById(driver, "debt", debtId)).toMatchObject({
      amount: "400000",
      paidAmount: "100000",
      status: "PARTIALLY_PAID",
    });
    expect(
      await pro.updateTransaction(txId, {
        title: "خرید ویرایش‌شده",
        amount: "400000",
        type: "EXPENSE",
        category: "shopping",
        date: "2026-12-25",
        paymentSource: "OWN_WALLET",
      }),
    ).toEqual({
      ok: false,
      error:
        "این تراکنش بدهی مرتبط دارد که بخشی از آن پرداخت شده است؛ ابتدا از صفحه بدهی‌ها استفاده کنید",
    });

    const second = await pro.createTransaction({
      title: "خرید دوم",
      amount: "100000",
      type: "EXPENSE",
      category: "shopping",
      date: "2026-12-25",
      paymentSource: "THIRD_PARTY",
      personName: "رضا",
    });
    const secondId = idOf(second);
    const secondDebtId = (await rowById(driver, "transaction", secondId))!
      .linkedDebtId as string;
    expect(
      await pro.updateTransaction(secondId, {
        title: "خرید دوم",
        amount: "100000",
        type: "EXPENSE",
        category: "shopping",
        date: "2026-12-25",
        paymentSource: "OWN_WALLET",
      }),
    ).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", secondId)).toMatchObject({
      kind: "EXPENSE",
      paymentSource: "OWN_WALLET",
      affectsCash: 1,
      linkedDebtId: null,
    });
    expect(await rowById(driver, "debt", secondDebtId)).toMatchObject({
      status: "CANCELLED",
      cancelledAt: NOW.getTime(),
    });

    expect(
      await pro.updateTransaction("t_last_year", {
        title: "پارسال",
        amount: "90000",
        type: "EXPENSE",
        category: "food",
        date: "2025-12-01",
        paymentSource: "THIRD_PARTY",
        personName: "سعید",
      }),
    ).toEqual({ ok: true });
    const converted = (await rowById(driver, "transaction", "t_last_year"))!;
    expect(converted).toMatchObject({
      kind: "THIRD_PARTY_PURCHASE",
      paymentSource: "THIRD_PARTY",
      affectsCash: 0,
      affectsReports: 1,
    });
    const convertedDebtId = converted.linkedDebtId as string;
    expect(await rowById(driver, "debt", convertedDebtId)).toMatchObject({
      personName: "سعید",
      amount: "90000",
      paidAmount: "0",
      status: "UNPAID",
    });

    expect(
      await pro.updateTransaction("t_year_travel", {
        title: "بلیط",
        amount: "70000",
        type: "EXPENSE",
        category: "travel",
        date: "2026-05-01",
        paymentSource: "THIRD_PARTY",
      }),
    ).toEqual({
      ok: false,
      error: "نام شخص یا سازمان پرداخت‌کننده را وارد کنید",
    });
    expect(
      await pro.updateTransaction("t_month_food", {
        ...simpleExpense,
        date: "2026-12-24",
        kind: "TRANSFER",
      }),
    ).toEqual({
      ok: false,
      error: "این نوع تراکنش باید از صفحه بدهی، کیف پول یا تطبیق موجودی ثبت شود",
    });
  });
});

describe("local transactions delete", () => {
  it("soft deletes, keeps the row and restores wallet balances", async () => {
    const { driver, free } = await setup();
    expect(await free.deleteTransaction("t_duplicate_title")).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", "t_duplicate_title")).toMatchObject({
      deletedAt: NOW.getTime(),
      updatedAt: NOW.getTime(),
    });
    expect((await free.getTransactions(LOCAL_USER_ID)).total).toBe(11);
    expect(
      (await free.getTransactions(LOCAL_USER_ID, { q: "coffee" })).rows.map(
        (row) => row.id,
      ),
    ).toEqual(["t_month_food"]);
    expect(await free.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(12_720_000n);
    expect(await free.deleteTransaction("t_duplicate_title")).toEqual({
      ok: false,
      error: "این تراکنش پیدا نشد",
    });
    expect(await free.deleteTransaction("missing")).toEqual({
      ok: false,
      error: "این تراکنش پیدا نشد",
    });
  });

  it("rejects system kinds and open debts but allows settled debts", async () => {
    const { driver, pro } = await setup();
    expect(await pro.deleteTransaction("t_transfer")).toEqual({
      ok: false,
      error:
        "این تراکنش سیستمی است؛ برای برگشت آن از صفحه بدهی، کیف پول یا تطبیق موجودی استفاده کنید",
    });
    expect(await pro.deleteTransaction("t_third_party_open")).toEqual({
      ok: false,
      error: "این تراکنش به یک بدهی باز متصل است؛ ابتدا بدهی را تسویه یا لغو کنید",
    });
    expect(await pro.deleteTransaction("t_third_party_paid")).toEqual({ ok: true });
    expect(await rowById(driver, "transaction", "t_third_party_paid")).toMatchObject({
      deletedAt: NOW.getTime(),
    });
    expect(await rowById(driver, "debt", "debt_paid")).toMatchObject({
      status: "PAID",
    });
  });

  it("emits delete events and sends audit entries to the injected sink", async () => {
    const { driver } = await setup();
    const changes: { type: string; id: string }[] = [];
    const logs: { action: string; targetId: string; note?: string; before?: unknown }[] = [];
    const store = makeStore(driver, {
      entitlements: PRO,
      onChange: (change) => changes.push(change),
      logActivity: (entry) => {
        logs.push(entry);
      },
    });
    expect(await store.deleteTransaction("t_refund")).toEqual({ ok: true });
    expect(changes).toEqual([{ type: "deleted", id: "t_refund" }]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action: "transaction.deleted",
      targetId: "t_refund",
      note: "حذف نرم؛ سابقه مالی حفظ می‌شود",
      before: { id: "t_refund", amount: 30000n, kind: "REFUND" },
    });
    expect(await store.getWalletBalance(LOCAL_USER_ID, "w_bank")).toBe(12_740_000n);
  });
});
