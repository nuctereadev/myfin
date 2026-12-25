import { investmentMeta, type InvestmentKind } from "@/lib/constants";
import type { CategorySlice } from "@/lib/finance";
import { parseDateInput } from "@/lib/format";
import { toSafeNumber } from "@/lib/ledger";
import { fieldErrorsOf, investmentSchema, type ActionResult } from "@/lib/validations";
import { dateToDb, moneyFromDb, moneyToDb, requireDateFromDb } from "./codec";
import { LOCAL_USER_ID } from "./tables";
import type { SqlDriver, SqlRow } from "./types";

export interface LocalInvestmentDto {
  id: string;
  name: string;
  kind: InvestmentKind;
  amountInvested: number;
  currentValue: number;
  profit: number;
  profitPercent: number | null;
  purchasedAt: string;
  note: string | null;
}

export interface LocalInvestmentsData {
  investments: LocalInvestmentDto[];
  totalInvested: number;
  totalValue: number;
  totalProfit: number;
  totalProfitPercent: number | null;
  allocation: CategorySlice[];
}

interface InvestmentRowDb extends SqlRow {
  id: string;
  name: string;
  kind: string;
  amountInvested: string;
  currentValue: string;
  purchasedAt: number;
  note: string | null;
}

export interface LocalInvestmentsStoreOptions {
  driver: SqlDriver;
  userId?: string;
  now?: () => Date;
  onChange?: (scope: string) => void;
}

function fail(error: string): ActionResult {
  return { ok: false, error };
}

function invalid(fieldErrors: Record<string, string>): ActionResult {
  return { ok: false, error: "اطلاعات وارد شده معتبر نیست", fieldErrors };
}

export function createLocalInvestmentsStore(options: LocalInvestmentsStoreOptions) {
  const { driver } = options;
  const userId = options.userId ?? LOCAL_USER_ID;
  const now = options.now ?? (() => new Date());
  const notify = (scope: string) => options.onChange?.(scope);

  return {
    async list(): Promise<LocalInvestmentsData> {
      const rows = await driver.query<InvestmentRowDb>(
        `SELECT * FROM "investment"
         WHERE "userId" = ?
         ORDER BY "purchasedAt" DESC, "createdAt" DESC`,
        [userId],
      );

      const investments: LocalInvestmentDto[] = rows.map((row) => {
        const amountInvested = toSafeNumber(moneyFromDb(row.amountInvested, "amountInvested"));
        const currentValue = toSafeNumber(moneyFromDb(row.currentValue, "currentValue"));
        const profit = currentValue - amountInvested;
        return {
          id: row.id,
          name: row.name,
          kind: row.kind as InvestmentKind,
          amountInvested,
          currentValue,
          profit,
          profitPercent: amountInvested > 0 ? (profit / amountInvested) * 100 : null,
          purchasedAt: requireDateFromDb(row.purchasedAt, "purchasedAt").toISOString(),
          note: row.note,
        };
      });

      const totalInvested = investments.reduce((acc, i) => acc + i.amountInvested, 0);
      const totalValue = investments.reduce((acc, i) => acc + i.currentValue, 0);

      const byKind = new Map<string, number>();
      for (const inv of investments) {
        byKind.set(inv.kind, (byKind.get(inv.kind) ?? 0) + inv.currentValue);
      }

      const allocation: CategorySlice[] = [...byKind.entries()]
        .map(([kind, amount]) => {
          const meta = investmentMeta(kind as InvestmentKind);
          return {
            key: kind,
            label: meta.label,
            color: meta.color,
            amount,
            percent: totalValue > 0 ? (amount / totalValue) * 100 : 0,
          };
        })
        .sort((a, b) => b.amount - a.amount);

      return {
        investments,
        totalInvested,
        totalValue,
        totalProfit: totalValue - totalInvested,
        totalProfitPercent:
          totalInvested > 0 ? ((totalValue - totalInvested) / totalInvested) * 100 : null,
        allocation,
      };
    },

    async create(input: unknown): Promise<ActionResult> {
      const parsed = investmentSchema.safeParse(input);
      if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
      const purchasedAt = parseDateInput(parsed.data.purchasedAt);
      if (!purchasedAt) return invalid({ purchasedAt: "تاریخ خرید معتبر نیست" });

      const nowMs = now().getTime();
      await driver.execute(
        `INSERT INTO "investment" (
           "id", "userId", "name", "kind", "amountInvested", "currentValue",
           "purchasedAt", "note", "createdAt", "updatedAt"
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          userId,
          parsed.data.name,
          parsed.data.kind,
          moneyToDb(BigInt(parsed.data.amountInvested)),
          moneyToDb(BigInt(parsed.data.currentValue)),
          dateToDb(purchasedAt),
          parsed.data.note ?? null,
          nowMs,
          nowMs,
        ],
      );
      notify("investments");
      return { ok: true };
    },

    async update(id: string, input: unknown): Promise<ActionResult> {
      const parsed = investmentSchema.safeParse(input);
      if (!parsed.success) return invalid(fieldErrorsOf(parsed.error));
      const purchasedAt = parseDateInput(parsed.data.purchasedAt);
      if (!purchasedAt) return invalid({ purchasedAt: "تاریخ خرید معتبر نیست" });

      const nowMs = now().getTime();
      const result = await driver.execute(
        `UPDATE "investment"
         SET "name" = ?, "kind" = ?, "amountInvested" = ?, "currentValue" = ?,
             "purchasedAt" = ?, "note" = ?, "updatedAt" = ?
         WHERE "id" = ? AND "userId" = ?`,
        [
          parsed.data.name,
          parsed.data.kind,
          moneyToDb(BigInt(parsed.data.amountInvested)),
          moneyToDb(BigInt(parsed.data.currentValue)),
          dateToDb(purchasedAt),
          parsed.data.note ?? null,
          nowMs,
          id,
          userId,
        ],
      );
      if (result.changes === 0) return fail("این سرمایه‌گذاری پیدا نشد");
      notify("investments");
      return { ok: true };
    },

    async remove(id: string): Promise<ActionResult> {
      const result = await driver.execute(
        `DELETE FROM "investment" WHERE "id" = ? AND "userId" = ?`,
        [id, userId],
      );
      if (result.changes === 0) return fail("این سرمایه‌گذاری پیدا نشد");
      notify("investments");
      return { ok: true };
    },
  };
}

export type LocalInvestmentsStore = ReturnType<typeof createLocalInvestmentsStore>;
