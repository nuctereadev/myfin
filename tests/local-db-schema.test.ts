import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { openLocalDatabase } from "../src/lib/local/database";
import { MIGRATIONS, SCHEMA_VERSION } from "../src/lib/local/schema";
import { LOCAL_TABLES } from "../src/lib/local/tables";
import { countRows, seedSample } from "./helpers/local-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-localdb-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(dir);
  drivers.push(driver);
  const opened = await openLocalDatabase({ driver });
  return { driver, opened, dir };
}

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Column names mirrored from prisma/schema.prisma, in declaration order. */
const EXPECTED_COLUMNS: Record<string, string[]> = {
  user_settings: ["id", "userId", "currency", "hideBalance", "dashboardBalanceMode", "reduceMotion", "notifyPayments", "notifyWeekly", "notifyGoals", "themeName", "themeMode", "createdAt", "updatedAt"],
  user_feature: ["id", "userId", "key", "enabled", "createdAt", "updatedAt"],
  category: ["id", "userId", "name", "icon", "color", "type", "createdAt"],
  wallet_group: ["id", "userId", "name", "icon", "color", "sortOrder", "createdAt", "updatedAt"],
  wallet: ["id", "userId", "name", "type", "customType", "icon", "color", "currency", "initialBalance", "description", "accountNumber", "groupId", "isPrimary", "isHidden", "allowNegative", "creditLimit", "sortOrder", "archivedAt", "deletedAt", "createdAt", "updatedAt"],
  wallet_opening_balance: ["id", "userId", "walletId", "amount", "date", "note", "createdAt"],
  bank_account_profile: ["id", "userId", "walletId", "bankName", "accountHolderName", "accountNumber", "iban", "branchName", "accountType", "description", "createdAt", "updatedAt"],
  bank_card: ["id", "userId", "walletId", "title", "last4", "cardHolderName", "expiryMonth", "expiryYear", "cardType", "cardNetwork", "color", "isDefault", "isArchived", "archivedAt", "createdAt", "updatedAt"],
  budget: ["id", "userId", "category", "limitAmount", "allocatedAmount", "month", "periodType", "periodStart", "periodEnd", "rollover", "isRecurring", "note", "archivedAt", "createdAt", "updatedAt"],
  goal: ["id", "userId", "title", "targetAmount", "savedAmount", "targetDate", "color", "status", "priority", "monthlyTarget", "description", "archivedAt", "createdAt", "updatedAt"],
  investment: ["id", "userId", "name", "kind", "amountInvested", "currentValue", "purchasedAt", "note", "createdAt", "updatedAt"],
  task: ["id", "userId", "title", "description", "kind", "status", "priority", "recurrence", "dueDate", "dueTime", "reminderDays", "targetCount", "color", "tags", "completedAt", "lastCompletedAt", "archivedAt", "createdAt", "updatedAt"],
  payment: ["id", "userId", "title", "amount", "dueDate", "kind", "paidAt", "paidAmount", "cancelledAt", "recurring", "note", "createdAt", "updatedAt"],
  debt: ["id", "userId", "type", "title", "amount", "paidAmount", "personName", "personType", "description", "status", "createdDate", "dueDate", "walletId", "attachmentName", "attachmentUrl", "cancelledAt", "createdAt", "updatedAt"],
  wallet_reconciliation: ["id", "userId", "walletId", "calculatedBalance", "actualBalance", "difference", "status", "reason", "adjustedAmount", "documentNumber", "adjustmentTransactionId", "reversalTransactionId", "reversedAt", "confirmedAt", "note", "reconciliationDate", "createdAt", "updatedAt"],
  wallet_document_sequence: ["id", "userId", "year", "lastNumber", "updatedAt"],
  transaction: ["id", "userId", "title", "amount", "type", "kind", "category", "date", "note", "paymentId", "budgetId", "paymentSource", "walletId", "bankCardId", "linkedDebtId", "affectsCash", "affectsReports", "verifiedAt", "deletedAt", "createdAt", "updatedAt"],
  wallet_transfer: ["id", "userId", "fromWalletId", "toWalletId", "amount", "date", "note", "reference", "cancelledAt", "createdAt"],
  budget_transfer: ["id", "userId", "fromBudgetId", "toBudgetId", "amount", "note", "createdAt"],
  goal_contribution: ["id", "goalId", "userId", "amount", "direction", "note", "date", "createdAt"],
  debt_payment: ["id", "userId", "debtId", "amount", "date", "walletId", "transactionId", "note", "reversedAt", "createdAt"],
  task_completion: ["id", "taskId", "userId", "dateKey", "completedAt"],
};

describe("local database schema", () => {
  it("migrates a fresh database to the latest schema and creates no backup", async () => {
    const { driver, opened } = await freshDb();
    const tables = (
      await driver.query(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
      )
    ).map((row) => String(row.name));
    expect(tables).toEqual([...LOCAL_TABLES].sort());
    expect(await driver.getSchemaVersion()).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(MIGRATIONS[MIGRATIONS.length - 1]?.version);
    expect(opened.migration.applied).toEqual([{ version: 1, name: "initial_local_schema" }]);
    expect(readdirSync(driver.backupDir)).toEqual([]);
  });

  it("matches every Prisma model column in every local table", async () => {
    const { driver } = await freshDb();
    expect(Object.keys(EXPECTED_COLUMNS).sort()).toEqual([...LOCAL_TABLES].sort());
    for (const table of LOCAL_TABLES) {
      const columns = (await driver.query(`PRAGMA table_info("${table}")`)).map((row) =>
        String(row.name),
      );
      expect(columns, table).toEqual(EXPECTED_COLUMNS[table]);
    }
  });

  it("stores money as TEXT, dates as INTEGER and flags as INTEGER", async () => {
    const { driver } = await freshDb();
    const typeOf = async (table: string, column: string) => {
      const rows = await driver.query(`PRAGMA table_info("${table}")`);
      return rows.find((row) => row.name === column)?.type;
    };
    const textColumns: [string, string][] = [
      ["transaction", "amount"],
      ["payment", "amount"],
      ["payment", "paidAmount"],
      ["wallet", "initialBalance"],
      ["wallet", "creditLimit"],
      ["budget", "limitAmount"],
      ["goal", "targetAmount"],
      ["debt", "amount"],
      ["debt_payment", "amount"],
      ["wallet_transfer", "amount"],
      ["wallet_reconciliation", "difference"],
      ["investment", "currentValue"],
      ["task", "tags"],
    ];
    for (const [table, column] of textColumns) {
      expect(await typeOf(table, column), `${table}.${column}`).toBe("TEXT");
    }
    const dateColumns: [string, string][] = [
      ["transaction", "date"],
      ["transaction", "createdAt"],
      ["payment", "dueDate"],
      ["debt", "createdDate"],
      ["wallet", "archivedAt"],
      ["task", "dueDate"],
    ];
    for (const [table, column] of dateColumns) {
      expect(await typeOf(table, column), `${table}.${column}`).toBe("INTEGER");
    }
    const flagColumns: [string, string][] = [
      ["transaction", "affectsCash"],
      ["wallet", "isPrimary"],
      ["budget", "rollover"],
      ["bank_card", "isDefault"],
      ["user_settings", "hideBalance"],
    ];
    for (const [table, column] of flagColumns) {
      expect(await typeOf(table, column), `${table}.${column}`).toBe("INTEGER");
    }
  });

  it("keeps data after the connection is closed and reopened", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "myfin-localdb-"));
    dirs.push(dir);
    const first = new NodeSqlDriver(dir);
    drivers.push(first);
    await openLocalDatabase({ driver: first });
    await seedSample(first);
    const counts = {
      transaction: await countRows(first, "transaction"),
      wallet: await countRows(first, "wallet"),
    };
    await first.close();

    const second = new NodeSqlDriver(dir);
    drivers.push(second);
    const reopened = await openLocalDatabase({ driver: second });
    expect(reopened.migration.applied).toEqual([]);
    expect(await countRows(second, "transaction")).toBe(counts.transaction);
    expect(await countRows(second, "wallet")).toBe(counts.wallet);
    const tx = await second.query(`SELECT "amount", "note" FROM "transaction" WHERE "id" = ?`, ["tx2"]);
    expect(tx[0]?.amount).toBe("123456789012345678901234567890");
    expect(tx[0]?.note).toContain("نقل قول");
  });
});
