import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { openLocalDatabase } from "../src/lib/local/database";
import {
  createLocalBackup,
  LOCAL_BACKUP_FORMAT,
  LOCAL_BACKUP_FORMAT_VERSION,
  restoreLocalBackup,
  validateLocalBackup,
} from "../src/lib/local/backup";
import {
  boolFromDb,
  boolToDb,
  dateFromDb,
  dateToDb,
  jsonFromDb,
  jsonToDb,
  moneyFromDb,
  moneyToDb,
} from "../src/lib/local/codec";
import { LOCAL_TABLES } from "../src/lib/local/tables";
import { DbError, type SqlRow } from "../src/lib/local/types";
import { deleteAllRows, seedSample, tableCounts } from "./helpers/local-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

async function freshDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-localdb-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(dir);
  drivers.push(driver);
  await openLocalDatabase({ driver });
  return { driver, dir };
}

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function total(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

describe("local backup and restore", () => {
  it("exports every table with exact values and restores them in one transaction", async () => {
    const { driver } = await freshDb();
    await seedSample(driver);

    const before = await createLocalBackup(driver, new Date("2026-01-01T00:00:00.000Z"));
    const beforeCounts = await tableCounts(driver);
    expect(before.format).toBe(LOCAL_BACKUP_FORMAT);
    expect(before.formatVersion).toBe(LOCAL_BACKUP_FORMAT_VERSION);
    expect(Object.keys(before.tables).sort()).toEqual([...LOCAL_TABLES].sort());
    expect(beforeCounts.transaction).toBe(2);

    await deleteAllRows(driver);
    expect(total(await tableCounts(driver))).toBe(0);

    const result = await restoreLocalBackup(driver, clone(before));
    expect(result.rows).toBe(total(beforeCounts));
    expect(result.tables).toBe(LOCAL_TABLES.length);
    expect(result.safetyBackup).not.toBeNull();
    expect(result.safetyBackup?.tables.transaction).toEqual([]);

    const after = await createLocalBackup(driver);
    expect(after.tables).toEqual(before.tables);
    const big = after.tables.transaction?.find((row) => row.id === "tx2");
    expect(big?.amount).toBe("123456789012345678901234567890");
    expect(Date.now()).toBeGreaterThan(0);
  });

  it("can restore over existing data and keeps a safety copy of that data", async () => {
    const { driver } = await freshDb();
    await seedSample(driver);
    const backup = await createLocalBackup(driver);

    await driver.execute('DELETE FROM "wallet_transfer"');
    const current = await createLocalBackup(driver);
    expect(current.tables.wallet_transfer).toEqual([]);

    const result = await restoreLocalBackup(driver, clone(backup));
    expect(result.safetyBackup?.tables.wallet_transfer).toEqual([]);
    expect((await createLocalBackup(driver)).tables).toEqual(backup.tables);
  });

  it("rejects malformed or incompatible backups without changing data", async () => {
    const { driver } = await freshDb();
    await seedSample(driver);
    const before = await createLocalBackup(driver);
    const beforeCounts = await tableCounts(driver);

    expect(() => validateLocalBackup(null)).toThrowError(DbError);
    expect(() => validateLocalBackup("text")).toThrowError(DbError);
    await expect(restoreLocalBackup(driver, {})).rejects.toMatchObject({ code: "invalid_backup" });

    const wrongSchema = clone(before);
    wrongSchema.schemaVersion = before.schemaVersion + 1;
    await expect(restoreLocalBackup(driver, wrongSchema)).rejects.toMatchObject({
      code: "backup_schema_mismatch",
    });

    const unknownTable = clone(before) as unknown as { tables: Record<string, SqlRow[]> };
    unknownTable.tables.injected = [];
    await expect(restoreLocalBackup(driver, unknownTable)).rejects.toMatchObject({
      code: "invalid_backup",
    });

    const unknownColumn = clone(before);
    const unknownColumnRow = unknownColumn.tables.category?.[0];
    if (!unknownColumnRow) throw new Error("category fixture missing");
    unknownColumnRow.evil = "1";
    await expect(restoreLocalBackup(driver, unknownColumn)).rejects.toMatchObject({
      code: "invalid_backup",
    });

    const badValue = clone(before) as unknown as { tables: Record<string, Record<string, unknown>[]> };
    const badValueRow = badValue.tables.category?.[0];
    if (!badValueRow) throw new Error("category fixture missing");
    badValueRow.name = { nested: true };
    await expect(restoreLocalBackup(driver, badValue)).rejects.toMatchObject({
      code: "invalid_backup",
    });

    const missingTable = clone(before) as unknown as { tables: Record<string, unknown> };
    delete missingTable.tables.task;
    await expect(restoreLocalBackup(driver, missingTable)).rejects.toMatchObject({
      code: "invalid_backup",
    });

    expect(await tableCounts(driver)).toEqual(beforeCounts);
  });

  it("rolls back the whole restore when a row breaks a foreign key", async () => {
    const { driver } = await freshDb();
    await seedSample(driver);
    const before = await createLocalBackup(driver);
    const broken = clone(before);
    const brokenTx = broken.tables.transaction?.[0];
    if (!brokenTx) throw new Error("transaction fixture missing");
    brokenTx.walletId = "missing-wallet";

    await expect(restoreLocalBackup(driver, broken)).rejects.toThrow();
    expect((await createLocalBackup(driver)).tables).toEqual(before.tables);
  });

  it("round-trips an encrypted-file-style snapshot through the driver", async () => {
    const { driver } = await freshDb();
    await seedSample(driver);
    const beforeCounts = await tableCounts(driver);

    const info = await driver.backup("snap.db");
    expect(info.fileName).toBe("snap.db");
    expect(info.bytes).toBeGreaterThan(0);

    await deleteAllRows(driver);
    expect(total(await tableCounts(driver))).toBe(0);

    await driver.restore("snap.db");
    expect(await tableCounts(driver)).toEqual(beforeCounts);
    await expect(driver.restore("missing.db")).rejects.toMatchObject({ code: "backup_not_found" });

    const status = await driver.status();
    expect(status.open).toBe(true);
    expect(status.schemaVersion).toBe(1);
  });
});

describe("local value codec", () => {
  it("keeps money precision beyond Number.MAX_SAFE_INTEGER", () => {
    const values = [0n, 1n, -1n, 1250000n, 9007199254740993n, 123456789012345678901234567890n];
    for (const value of values) {
      expect(moneyFromDb(moneyToDb(value))).toBe(value);
    }
    expect(() => moneyFromDb("12.5")).toThrowError(DbError);
    expect(() => moneyFromDb("abc")).toThrowError(DbError);
    expect(() => moneyFromDb(null)).toThrowError(DbError);
  });

  it("converts dates, booleans and JSON without loss", () => {
    const date = new Date("2026-12-25T10:07:16.295Z");
    expect(dateFromDb(dateToDb(date))?.getTime()).toBe(date.getTime());
    expect(dateToDb(null)).toBeNull();
    expect(dateFromDb(null)).toBeNull();
    expect(() => dateToDb(new Date(Number.NaN))).toThrowError(DbError);

    expect(boolToDb(true)).toBe(1);
    expect(boolFromDb(0)).toBe(false);
    expect(boolFromDb(1)).toBe(true);
    expect(() => boolFromDb("yes")).toThrowError(DbError);

    expect(jsonFromDb(jsonToDb(["مالی", "ماهانه"]), [])).toEqual(["مالی", "ماهانه"]);
    expect(jsonFromDb(null, [])).toEqual([]);
    expect(() => jsonFromDb("{bad", [])).toThrowError(DbError);
  });
});
