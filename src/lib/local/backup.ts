import { DbError, type SqlDriver, type SqlRow, type Statement } from "./types";
import { isLocalTable, LOCAL_TABLES } from "./tables";

export const LOCAL_BACKUP_FORMAT = "myfin-local-backup";
export const LOCAL_BACKUP_FORMAT_VERSION = 1;

export interface LocalBackup {
  format: typeof LOCAL_BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  createdAt: string;
  tables: Record<string, SqlRow[]>;
}

export interface RestoreResult {
  tables: number;
  rows: number;
  safetyBackup: LocalBackup | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Exports every local table with its exact stored values (TEXT/INTEGER). */
export async function createLocalBackup(
  driver: SqlDriver,
  now: Date = new Date(),
): Promise<LocalBackup> {
  const schemaVersion = await driver.getSchemaVersion();
  const tables: Record<string, SqlRow[]> = {};
  for (const table of LOCAL_TABLES) {
    const rows = await driver.query(`SELECT * FROM "${table}" ORDER BY rowid`);
    tables[table] = rows.map((row) => ({ ...row }));
  }
  return {
    format: LOCAL_BACKUP_FORMAT,
    formatVersion: LOCAL_BACKUP_FORMAT_VERSION,
    schemaVersion,
    createdAt: now.toISOString(),
    tables,
  };
}

/** Checks the structure of an untrusted backup object. */
export function validateLocalBackup(input: unknown): LocalBackup {
  if (!isPlainObject(input)) {
    throw new DbError("invalid_backup", "Backup must be a JSON object");
  }
  if (input.format !== LOCAL_BACKUP_FORMAT) {
    throw new DbError("invalid_backup", "Backup format is not recognized");
  }
  if (input.formatVersion !== LOCAL_BACKUP_FORMAT_VERSION) {
    throw new DbError("invalid_backup", `Unsupported backup format version: ${String(input.formatVersion)}`);
  }
  if (
    typeof input.schemaVersion !== "number" ||
    !Number.isInteger(input.schemaVersion) ||
    input.schemaVersion < 1
  ) {
    throw new DbError("invalid_backup", "Backup has an invalid schema version");
  }
  if (typeof input.createdAt !== "string" || Number.isNaN(Date.parse(input.createdAt))) {
    throw new DbError("invalid_backup", "Backup has an invalid creation date");
  }
  if (!isPlainObject(input.tables)) {
    throw new DbError("invalid_backup", "Backup has no table data");
  }
  for (const name of Object.keys(input.tables)) {
    if (!isLocalTable(name)) {
      throw new DbError("invalid_backup", `Backup contains an unknown table: ${name}`);
    }
  }
  for (const table of LOCAL_TABLES) {
    const rows = input.tables[table];
    if (!Array.isArray(rows)) {
      throw new DbError("invalid_backup", `Backup is missing table: ${table}`);
    }
    for (const row of rows) {
      if (!isPlainObject(row)) {
        throw new DbError("invalid_backup", `Backup has an invalid row in table: ${table}`);
      }
      for (const [column, value] of Object.entries(row)) {
        if (value !== null && typeof value !== "string" && typeof value !== "number") {
          throw new DbError("invalid_backup", `Backup has an invalid value in ${table}.${column}`);
        }
        if (typeof value === "number" && !Number.isFinite(value)) {
          throw new DbError("invalid_backup", `Backup has an invalid number in ${table}.${column}`);
        }
      }
    }
  }
  return input as unknown as LocalBackup;
}

/**
 * Replaces all local data with a backup in one transaction. A safety backup
 * of the current data is taken first. The schema version of the backup must
 * match the live database. Any error rolls the whole restore back.
 */
export async function restoreLocalBackup(
  driver: SqlDriver,
  input: unknown,
  options: { createSafetyBackup?: boolean } = {},
): Promise<RestoreResult> {
  const backup = validateLocalBackup(input);
  const current = await driver.getSchemaVersion();
  if (backup.schemaVersion !== current) {
    throw new DbError(
      "backup_schema_mismatch",
      `Backup schema v${backup.schemaVersion} does not match local database schema v${current}`,
    );
  }

  // Validate row columns against the real table columns before touching data.
  for (const table of LOCAL_TABLES) {
    const columns = (await driver.query(`PRAGMA table_info("${table}")`)).map((row) =>
      String(row.name),
    );
    const allowed = new Set(columns);
    for (const row of backup.tables[table] ?? []) {
      for (const column of Object.keys(row)) {
        if (!allowed.has(column)) {
          throw new DbError("invalid_backup", `Backup has an unknown column: ${table}.${column}`);
        }
      }
    }
  }

  const safetyBackup =
    options.createSafetyBackup === false ? null : await createLocalBackup(driver);

  const statements: Statement[] = [];
  for (const table of [...LOCAL_TABLES].reverse()) {
    statements.push({ sql: `DELETE FROM "${table}"` });
  }
  for (const table of LOCAL_TABLES) {
    for (const row of backup.tables[table] ?? []) {
      const columns = Object.keys(row);
      if (columns.length === 0) continue;
      statements.push({
        sql: `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        params: columns.map((c) => row[c] ?? null),
      });
    }
  }

  await driver.transaction(statements);

  let rows = 0;
  for (const table of LOCAL_TABLES) {
    const result = await driver.query(`SELECT COUNT(*) AS "count" FROM "${table}"`);
    const count = Number(result[0]?.count ?? 0);
    if (count !== (backup.tables[table] ?? []).length) {
      throw new DbError("restore_mismatch", `Restore verification failed for table: ${table}`);
    }
    rows += count;
  }

  return { tables: LOCAL_TABLES.length, rows, safetyBackup };
}
