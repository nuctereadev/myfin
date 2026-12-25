import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeSqlDriver } from "./helpers/node-sql-driver";
import { openLocalDatabase } from "../src/lib/local/database";
import { runMigrations, validateMigrations } from "../src/lib/local/migrations";
import { MIGRATIONS, SCHEMA_VERSION } from "../src/lib/local/schema";
import { DbError, type LocalMigration } from "../src/lib/local/types";
import { countRows, insertRow } from "./helpers/local-fixtures";

const drivers: NodeSqlDriver[] = [];
const dirs: string[] = [];

function makeDriver() {
  const dir = mkdtempSync(path.join(tmpdir(), "myfin-localdb-"));
  dirs.push(dir);
  const driver = new NodeSqlDriver(dir);
  drivers.push(driver);
  return { driver, dir };
}

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const v1: LocalMigration = {
  version: 1,
  name: "create_probe",
  statements: ['CREATE TABLE "probe" ("id" TEXT NOT NULL PRIMARY KEY, "name" TEXT)'],
};
const v2: LocalMigration = {
  version: 2,
  name: "add_probe_note",
  statements: ['ALTER TABLE "probe" ADD COLUMN "note" TEXT'],
};
const v3: LocalMigration = {
  version: 3,
  name: "probe_index",
  statements: ['CREATE INDEX "idx_probe_name" ON "probe" ("name")'],
};

describe("migration runner", () => {
  it("is idempotent: a second run applies nothing", async () => {
    const { driver } = makeDriver();
    const first = await openLocalDatabase({ driver });
    expect(first.migration.from).toBe(0);
    expect(first.migration.to).toBe(SCHEMA_VERSION);
    expect(first.migration.applied).toHaveLength(1);

    const second = await openLocalDatabase({ driver });
    expect(second.migration).toEqual({ from: SCHEMA_VERSION, to: SCHEMA_VERSION, applied: [] });
  });

  it("rolls back a failed migration completely", async () => {
    const { driver } = makeDriver();
    await driver.open();
    const broken: LocalMigration[] = [
      {
        version: 1,
        name: "broken",
        statements: ['CREATE TABLE "probe" ("id" TEXT PRIMARY KEY)', "THIS IS NOT VALID SQL"],
      },
    ];
    await expect(runMigrations(driver, { migrations: broken })).rejects.toMatchObject({
      code: "migration_failed",
    });
    expect(await driver.getSchemaVersion()).toBe(0);
    expect(await driver.query(`SELECT name FROM sqlite_master WHERE name = 'probe'`)).toEqual([]);
  });

  it("refuses to open a database created by a newer app version", async () => {
    const { driver } = makeDriver();
    await driver.open();
    await driver.setSchemaVersion(SCHEMA_VERSION + 5);
    await expect(runMigrations(driver)).rejects.toMatchObject({ code: "database_newer_than_app" });
    expect(await driver.getSchemaVersion()).toBe(SCHEMA_VERSION + 5);
  });

  it("rejects invalid migration lists", () => {
    expect(() => validateMigrations([{ ...v1, version: 2 }])).toThrowError(DbError);
    expect(() => validateMigrations([v1, v3])).toThrowError(DbError);
    expect(() => validateMigrations([{ version: 1, name: "", statements: ["SELECT 1"] }])).toThrowError(
      DbError,
    );
    expect(() => validateMigrations([{ version: 1, name: "empty", statements: [] }])).toThrowError(
      DbError,
    );
    expect(MIGRATIONS.every((m, i) => m.version === i + 1)).toBe(true);
  });

  it("takes a file backup before upgrading an existing database and keeps its data", async () => {
    const { driver } = makeDriver();
    const created = await openLocalDatabase({ driver, migrations: [v1] });
    expect(created.migration.applied.map((m) => m.version)).toEqual([1]);
    expect(readdirSync(driver.backupDir)).toEqual([]);
    await insertRow(driver, "probe", { id: "p1", name: "before-upgrade" });

    const upgraded = await openLocalDatabase({
      driver,
      migrations: [v1, v2],
      now: () => new Date("2026-12-25T10:07:16.000Z"),
    });
    expect(upgraded.migration).toEqual({
      from: 1,
      to: 2,
      applied: [{ version: 2, name: "add_probe_note" }],
    });
    expect(readdirSync(driver.backupDir)).toEqual(["pre-migration-v1-to-v2-20261225100716.db"]);
    expect(await driver.getSchemaVersion()).toBe(2);

    const rows = await driver.query(`SELECT "id", "name", "note" FROM "probe"`);
    expect(rows).toEqual([{ id: "p1", name: "before-upgrade", note: null }]);

    const next = await openLocalDatabase({ driver, migrations: [v1, v2, v3] });
    expect(next.migration.applied).toEqual([{ version: 3, name: "probe_index" }]);
  });

  it("skips the pre-upgrade backup when disabled", async () => {
    const { driver } = makeDriver();
    await openLocalDatabase({ driver, migrations: [v1] });
    const upgraded = await openLocalDatabase({
      driver,
      migrations: [v1, v2],
      backupBeforeUpgrade: false,
    });
    expect(upgraded.migration).toEqual({ from: 1, to: 2, applied: [{ version: 2, name: "add_probe_note" }] });
    expect(readdirSync(driver.backupDir)).toEqual([]);
  });

  it("does not upgrade when the pre-upgrade backup fails", async () => {
    const { driver } = makeDriver();
    await openLocalDatabase({ driver, migrations: [v1] });
    await insertRow(driver, "probe", { id: "p1", name: "keep-me" });
    driver.backup = async () => {
      throw new DbError("disk_full", "No space left on device");
    };
    await expect(openLocalDatabase({ driver, migrations: [v1, v2] })).rejects.toMatchObject({
      code: "disk_full",
    });
    // The failed open closed the connection; reopening at v1 proves nothing changed.
    await expect(openLocalDatabase({ driver, migrations: [v1] })).resolves.toMatchObject({
      migration: { from: 1, to: 1, applied: [] },
    });
    expect(await driver.getSchemaVersion()).toBe(1);
    expect(await countRows(driver, "probe")).toBe(1);
  });
});
