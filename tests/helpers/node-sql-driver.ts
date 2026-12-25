import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import {
  DbError,
  type BackupFileInfo,
  type DbStatus,
  type ExecuteResult,
  type SqlDriver,
  type SqlParams,
  type SqlRow,
  type Statement,
} from "../../src/lib/local/types";

function runStatement(db: DatabaseSync, sql: string, params: SqlParams): void {
  if (params.length === 0) {
    db.exec(sql);
    return;
  }
  db.prepare(sql).run(...params);
}

/**
 * Test-only driver over Node's built-in SQLite. It has the same SQL contract
 * as the Android driver but no encryption (Node has no Android Keystore).
 * File backup/restore copies the database file in the test backup folder.
 */
export class NodeSqlDriver implements SqlDriver {
  private db: DatabaseSync | null = null;
  private readonly file: string;
  readonly backupDir: string;

  constructor(readonly rootDir: string, fileName = "myfin.db") {
    mkdirSync(rootDir, { recursive: true });
    this.backupDir = path.join(rootDir, "backups");
    mkdirSync(this.backupDir, { recursive: true });
    this.file = path.join(rootDir, fileName);
  }

  private requireDb(): DatabaseSync {
    if (!this.db) throw new DbError("db_closed", "Database is not open");
    return this.db;
  }

  async open(): Promise<void> {
    if (this.db) return;
    this.db = new DatabaseSync(this.file);
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec("PRAGMA journal_mode = WAL");
  }

  async close(): Promise<void> {
    if (!this.db) return;
    this.db.close();
    this.db = null;
  }

  async query<T extends SqlRow = SqlRow>(sql: string, params: SqlParams = []): Promise<T[]> {
    const stmt = this.requireDb().prepare(sql);
    const rows = stmt.all(...params) as Record<string, unknown>[];
    return rows.map((row) => ({ ...row })) as T[];
  }

  async execute(sql: string, params: SqlParams = []): Promise<ExecuteResult> {
    const db = this.requireDb();
    if (params.length === 0) {
      db.exec(sql);
      return { changes: 0, lastInsertRowId: 0 };
    }
    const result = db.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
  }

  async transaction(statements: Statement[]): Promise<void> {
    const db = this.requireDb();
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const statement of statements) {
        runStatement(db, statement.sql, statement.params ?? []);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  async getSchemaVersion(): Promise<number> {
    const rows = await this.query("PRAGMA user_version");
    return Number(rows[0]?.user_version ?? 0);
  }

  async setSchemaVersion(version: number): Promise<void> {
    await this.execute(`PRAGMA user_version = ${version}`);
  }

  async backup(fileName: string): Promise<BackupFileInfo> {
    this.requireDb().exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const safeName = path.basename(fileName);
    const target = path.join(this.backupDir, safeName);
    copyFileSync(this.file, target);
    return { fileName: safeName, bytes: statSync(target).size };
  }

  async restore(fileName: string): Promise<void> {
    const safeName = path.basename(fileName);
    const source = path.join(this.backupDir, safeName);
    if (!existsSync(source)) {
      throw new DbError("backup_not_found", `Backup file not found: ${safeName}`);
    }
    await this.close();
    try {
      copyFileSync(source, this.file);
      for (const suffix of ["-wal", "-shm"]) {
        const sidecar = `${this.file}${suffix}`;
        if (existsSync(sidecar)) rmSync(sidecar);
      }
    } finally {
      await this.open();
    }
  }

  async status(): Promise<DbStatus> {
    return {
      open: this.db !== null,
      encrypted: false,
      schemaVersion: this.db ? await this.getSchemaVersion() : 0,
      fileName: path.basename(this.file),
    };
  }
}
