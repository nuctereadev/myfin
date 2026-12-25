export type SqlValue = string | number | null;
export type SqlParams = SqlValue[];
export type SqlRow = Record<string, SqlValue>;

export interface ExecuteResult {
  changes: number;
  lastInsertRowId: number;
}

export interface Statement {
  sql: string;
  params?: SqlParams;
}

export interface BackupFileInfo {
  fileName: string;
  bytes: number;
}

export interface DbStatus {
  open: boolean;
  encrypted: boolean;
  schemaVersion: number;
  fileName: string;
}

export interface LocalMigration {
  version: number;
  name: string;
  statements: string[];
}

/**
 * Contract for the local database connection. The Android driver keeps the
 * SQLCipher key inside native code; callers only send SQL and parameters.
 */
export interface SqlDriver {
  open(): Promise<void>;
  close(): Promise<void>;
  query<T extends SqlRow = SqlRow>(sql: string, params?: SqlParams): Promise<T[]>;
  execute(sql: string, params?: SqlParams): Promise<ExecuteResult>;
  transaction(statements: Statement[]): Promise<void>;
  getSchemaVersion(): Promise<number>;
  setSchemaVersion(version: number): Promise<void>;
  /** Creates an encrypted file snapshot in the app backup folder. */
  backup(fileName: string): Promise<BackupFileInfo>;
  /** Replaces the live database with a snapshot after integrity checks. */
  restore(fileName: string): Promise<void>;
  status(): Promise<DbStatus>;
}

export class DbError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "DbError";
    this.code = code;
  }
}
