import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  DbError,
  type BackupFileInfo,
  type DbStatus,
  type ExecuteResult,
  type SqlDriver,
  type SqlParams,
  type SqlRow,
  type Statement,
} from "./types";

export interface MyFinDbPlugin {
  open(): Promise<{ open: boolean; encrypted: boolean }>;
  close(): Promise<void>;
  query(options: { sql: string; params: SqlParams }): Promise<{ rows: SqlRow[] }>;
  execute(options: { sql: string; params: SqlParams }): Promise<ExecuteResult>;
  transaction(options: { statements: Statement[] }): Promise<void>;
  backup(options: { fileName: string }): Promise<BackupFileInfo>;
  restore(options: { fileName: string }): Promise<void>;
  status(): Promise<DbStatus>;
  getDeviceId(): Promise<{ deviceId: string }>;
  getSecureItem(options: { key: string }): Promise<{ value: string | null }>;
  setSecureItem(options: { key: string; value: string }): Promise<void>;
  removeSecureItem(options: { key: string }): Promise<void>;
  clearSecureNamespace(options: { prefix: string }): Promise<{ removed: number }>;
}

/**
 * Native Android plugin (see android/.../MyFinDbPlugin.java). The SQLCipher
 * passphrase is created, stored and used only inside native code; it never
 * crosses this bridge and is never written to JavaScript storage or logs.
 */
export const MyFinDb = registerPlugin<MyFinDbPlugin>("MyFinDb");

export class NativeSqlDriver implements SqlDriver {
  async open(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      throw new DbError(
        "native_unavailable",
        "The encrypted local database is available only in the Android app",
      );
    }
    await MyFinDb.open();
  }

  async close(): Promise<void> {
    await MyFinDb.close();
  }

  async query<T extends SqlRow = SqlRow>(sql: string, params: SqlParams = []): Promise<T[]> {
    const result = await MyFinDb.query({ sql, params });
    return result.rows.map((row) => ({ ...row })) as T[];
  }

  async execute(sql: string, params: SqlParams = []): Promise<ExecuteResult> {
    return MyFinDb.execute({ sql, params });
  }

  async transaction(statements: Statement[]): Promise<void> {
    await MyFinDb.transaction({
      statements: statements.map((statement) => ({
        sql: statement.sql,
        params: statement.params ?? [],
      })),
    });
  }

  async getSchemaVersion(): Promise<number> {
    const rows = await this.query("PRAGMA user_version");
    const value = rows[0]?.user_version;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new DbError("invalid_schema_version", "Could not read the local schema version");
    }
    return value;
  }

  async setSchemaVersion(version: number): Promise<void> {
    if (!Number.isInteger(version) || version < 0) {
      throw new DbError("invalid_schema_version", "Schema version must be a non-negative integer");
    }
    await this.execute(`PRAGMA user_version = ${version}`);
  }

  async backup(fileName: string): Promise<BackupFileInfo> {
    return MyFinDb.backup({ fileName });
  }

  async restore(fileName: string): Promise<void> {
    await MyFinDb.restore({ fileName });
  }

  async status(): Promise<DbStatus> {
    return MyFinDb.status();
  }
}

export function createNativeSqlDriver(): SqlDriver {
  return new NativeSqlDriver();
}
