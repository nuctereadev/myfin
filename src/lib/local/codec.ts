import { DbError, type SqlValue } from "./types";

const INTEGER_TEXT = /^-?\d+$/;

/** BigInt money is stored as decimal TEXT so no precision is lost in SQLite. */
export function moneyToDb(value: bigint): string {
  if (typeof value !== "bigint") {
    throw new DbError("invalid_money", "Money must be a bigint");
  }
  return value.toString();
}

export function moneyFromDb(value: SqlValue, column = "amount"): bigint {
  if (typeof value === "string" && INTEGER_TEXT.test(value)) {
    return BigInt(value);
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  throw new DbError("invalid_money", `Invalid money value in column ${column}`);
}

/** Dates are stored as epoch milliseconds (INTEGER). */
export function dateToDb(value: Date | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const ms = value.getTime();
  if (!Number.isFinite(ms)) {
    throw new DbError("invalid_date", "Invalid date value");
  }
  return Math.trunc(ms);
}

export function dateFromDb(value: SqlValue, column = "date"): Date | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(Math.trunc(value));
  }
  throw new DbError("invalid_date", `Invalid date value in column ${column}`);
}

export function requireDateFromDb(value: SqlValue | undefined, column = "date"): Date {
  const parsed = dateFromDb(value ?? null, column);
  if (!parsed) {
    throw new DbError("invalid_date", `Missing required date in column ${column}`);
  }
  return parsed;
}

export function optDateFromDb(value: SqlValue | undefined, column = "date"): Date | null {
  return dateFromDb(value ?? null, column);
}

export function boolToDb(value: boolean): number {
  return value ? 1 : 0;
}

export function boolFromDb(value: SqlValue, column = "flag"): boolean {
  if (value === 0 || value === 1) return value === 1;
  if (value === "0" || value === "1") return value === "1";
  throw new DbError("invalid_boolean", `Invalid boolean value in column ${column}`);
}

/** JSON columns (e.g. tags) are stored as TEXT. */
export function jsonToDb(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return JSON.stringify(value);
}

export function jsonFromDb<T>(value: SqlValue, fallback: T, column = "json"): T {
  if (value === null) return fallback;
  if (typeof value !== "string") {
    throw new DbError("invalid_json", `Invalid JSON value in column ${column}`);
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new DbError("invalid_json", `Invalid JSON value in column ${column}`);
  }
}
