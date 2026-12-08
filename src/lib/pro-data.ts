import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

import {
  cashDelta,
  debtDisplayStatus,
  debtRemaining,
  isLargeDifference,
  netWorth,
  netDebtPosition,
  remainingAdjustment,
  toBigInt,
  toSafeNumber,
  walletBalance,
  walletRole,
  walletTotals,
  type DebtDisplayStatus,
  type WalletRole,
} from "./ledger";
import {
  endOfJalaliMonth,
  shiftJalaliMonth,
  startOfJalaliMonth,
  toJalali,
} from "./jalali";
import { jalaliMonthName, parseDateInput } from "./format";
import type { MonthSeriesPoint } from "./finance";
import { getCategoryMap, resolveCategory } from "./categories";

const DAY = 86_400_000;

export interface BankCardDto {
  id: string;
  walletId: string;
  last4: string;
  isDefault: boolean;
  isArchived: boolean;
}

export interface BankAccountProfileDto {
  bankName: string;
  accountNumberMasked: string | null;
  iban: string | null;
}

export interface WalletDto {
  id: string;
  name: string;
  type: string;
  customType: string | null;
  icon: string | null;
  color: string | null;
  currency: string;
  initialBalance: number;
  balance: number;
  /** Outstanding credit-card debt (never part of available cash). */
  outstanding: number;
  description: string | null;
  accountNumber: string | null;
  groupId: string | null;
  groupName: string | null;
  isPrimary: boolean;
  isHidden: boolean;
  allowNegative: boolean;
  creditLimit: number | null;
  sortOrder: number;
  role: WalletRole;
  archivedAt: string | null;
  createdAt: string;
  transactionCount: number;
  bankProfile: BankAccountProfileDto | null;
  cardCount: number;
  cards: BankCardDto[];
}

export interface WalletGroupDto {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  walletCount: number;
  bankProfile: BankAccountProfileDto | null;
  cardCount: number;
  cards: BankCardDto[];
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function getWalletOverview(userId: string) {
  // This function uses raw SQL to fetch wallet data with bank profile and cards
  return prisma.$queryRaw`
    SELECT
      w.id,
      w.name,
      w.type,
      w.customType,
      w.icon,
      w.color,
      w.currency,
      w.initialBalance,
      w.balance,
      w.outstanding,
      w.description,
      w.accountNumber,
      w.groupId,
      w.groupName,
      w.isPrimary,
      w.isHidden,
      w.allowNegative,
      w.creditLimit,
      w.sortOrder,
      w.role,
      w.archivedAt,
      w.createdAt,
      (SELECT COUNT(*) FROM "transaction" t WHERE t."walletId" = w.id AND t.deletedAt IS NULL) AS transactionCount,
      (SELECT jsonb_agg(jsonb_build_object(
        'id', c.id,
        'last4', c.last4,
        'isDefault', c.isDefault,
        'isArchived', c.isArchived
      )) FILTER (WHERE c.id IS NOT NULL) AS bank_cards
      FROM "bank_card" c
      WHERE c."walletId" = w.id
    )::jsonb AS bank_cards_raw
    FROM "wallet" w
    WHERE w."userId" = ${userId}
    ORDER BY w."sortOrder" ASC, w.createdAt ASC
  `;
}

export interface FinanceOverview {
  wallets: Array<{
    id: string;
    name: string;
    type: string;
    customType: string | null;
    icon: string | null;
    color: string | null;
    currency: string;
    initialBalance: number;
    balance: number;
    outstanding: number;
    description: string | null;
    accountNumber: string | null;
    groupId: string | null;
    groupName: string | null;
    isPrimary: boolean;
    isHidden: boolean;
    allowNegative: boolean;
    creditLimit: number | null;
    sortOrder: number;
    role: WalletRole;
    archivedAt: string | null;
    createdAt: string;
    transactionCount: number;
    bankProfile: {
      bankName: string | null;
      accountNumberMasked: string | null;
      iban: string | null;
    } | null;
    cardCount: number;
    cards: Array<{
      id: string;
      last4: string;
      isDefault: boolean;
      isArchived: boolean;
    }>;
  }>;
  groups: Array<{
    id: string;
    name: string;
    color: string | null;
    icon: string | null;
    walletCount: number;
  }>;
  unassignedCash: number;
  totalCash: number;
  totalBank: number;
  totalSavings: number;
  totalInvestments: number;
  totalAssets: number;
  totalLiabilities: number;
  activeCount: number;
  archivedCount: number;
  primaryWalletId: string | null;
}
