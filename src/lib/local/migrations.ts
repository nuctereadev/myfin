import { DbError, type LocalMigration, type SqlDriver } from "./types";
import { MIGRATIONS, SCHEMA_VERSION } from "./schema";

export interface MigrationOptions {
  migrations?: LocalMigration[];
  /** Called once before upgrading an existing (non-empty) database. */
  onBeforeUpgrade?: (info: { from: number; to: number }) => Promise<void>;
}

export interface AppliedMigration {
  version: number;
  name: string;
}

export interface MigrationResult {
  from: number;
  to: number;
  applied: AppliedMigration[];
}

export function validateMigrations(migrations: readonly LocalMigration[]): void {
  migrations.forEach((migration, index) => {
    if (!Number.isInteger(migration.version) || migration.version < 1) {
      throw new DbError("invalid_migrations", "Migration versions must be positive integers");
    }
    if (migration.version !== index + 1) {
      throw new DbError(
        "invalid_migrations",
        `Migration versions must be contiguous from 1 (found ${migration.version} at position ${index + 1})`,
      );
    }
    if (!migration.name) {
      throw new DbError("invalid_migrations", `Migration ${migration.version} needs a name`);
    }
    if (!Array.isArray(migration.statements) || migration.statements.length === 0) {
      throw new DbError("invalid_migrations", `Migration ${migration.version} has no statements`);
    }
  });
}

/**
 * Applies pending migrations in order. Each migration runs in one transaction
 * together with the `PRAGMA user_version` update, so a failure leaves the
 * previous version intact. The database is never downgraded or wiped.
 */
export async function runMigrations(
  driver: SqlDriver,
  options: MigrationOptions = {},
): Promise<MigrationResult> {
  const migrations = options.migrations ?? MIGRATIONS;
  validateMigrations(migrations);

  const last = migrations[migrations.length - 1];
  const target = last ? last.version : 0;
  const from = await driver.getSchemaVersion();
  if (!Number.isInteger(from) || from < 0) {
    throw new DbError("invalid_schema_version", "The local database has an invalid schema version");
  }
  if (from > target) {
    throw new DbError(
      "database_newer_than_app",
      `Local database schema v${from} is newer than this app supports (v${target}). Update the app.`,
    );
  }

  const pending = migrations.filter((migration) => migration.version > from);
  if (pending.length === 0) {
    return { from, to: from, applied: [] };
  }

  if (from > 0 && options.onBeforeUpgrade) {
    await options.onBeforeUpgrade({ from, to: target });
  }

  const applied: AppliedMigration[] = [];
  for (const migration of pending) {
    try {
      await driver.transaction([
        ...migration.statements.map((sql) => ({ sql })),
        { sql: `PRAGMA user_version = ${migration.version}` },
      ]);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new DbError(
        "migration_failed",
        `Migration v${migration.version} (${migration.name}) failed: ${reason}`,
      );
    }
    const check = await driver.getSchemaVersion();
    if (check !== migration.version) {
      throw new DbError(
        "migration_failed",
        `Migration v${migration.version} (${migration.name}) did not set the schema version (got ${check})`,
      );
    }
    applied.push({ version: migration.version, name: migration.name });
  }

  return { from, to: target, applied };
}

export { SCHEMA_VERSION };
