import type { SqlDriver, LocalMigration } from "./types";
import { runMigrations, type MigrationResult } from "./migrations";

export interface OpenLocalDatabaseOptions {
  driver: SqlDriver;
  migrations?: LocalMigration[];
  /** Defaults to true: an encrypted file snapshot is taken before upgrades. */
  backupBeforeUpgrade?: boolean;
  now?: () => Date;
}

export interface LocalDatabase {
  driver: SqlDriver;
  migration: MigrationResult;
}

/**
 * Opens the local database and brings its schema up to date. When an
 * existing database must be upgraded, a file backup is written first.
 */
export async function openLocalDatabase(
  options: OpenLocalDatabaseOptions,
): Promise<LocalDatabase> {
  const { driver } = options;
  const now = options.now ?? (() => new Date());

  await driver.open();
  try {
    const migration = await runMigrations(driver, {
      migrations: options.migrations,
      onBeforeUpgrade:
        options.backupBeforeUpgrade === false
          ? undefined
          : async ({ from, to }) => {
              const stamp = now()
                .toISOString()
                .replace(/[-:.TZ]/g, "")
                .slice(0, 14);
              await driver.backup(`pre-migration-v${from}-to-v${to}-${stamp}.db`);
            },
    });
    return { driver, migration };
  } catch (error) {
    await driver.close().catch(() => undefined);
    throw error;
  }
}
