import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(file: string): string {
  return readFileSync(path.join(root, file), "utf8");
}

function importsOf(source: string): string[] {
  const result: string[] = [];
  const pattern = /(?:from|import)\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    if (match[1]) result.push(match[1]);
  }
  return result;
}

const LOCAL_MODULES = [
  "src/lib/local/transactions.ts",
  "src/lib/local/categories.ts",
  "src/lib/local/transaction-client.ts",
  "src/lib/local/database-client.ts",
  "src/lib/local/database.ts",
  "src/lib/local/driver.native.ts",
  "src/lib/local/reference.ts",
  "src/lib/local/reference-events.ts",
  "src/lib/local/reference-store.ts",
  "src/lib/local/reference-client.ts",
];

const CLIENT_FILES = [
  ...LOCAL_MODULES,
  "src/components/transactions/TransactionsView.tsx",
  "src/components/transactions/TransactionDetail.tsx",
  "src/components/transactions/TransactionRowActions.tsx",
  "src/components/transactions/TransactionTable.tsx",
  "src/components/forms/TransactionForm.tsx",
  "mobile/src/app/(local)/layout.tsx",
  "mobile/src/app/(local)/transactions/page.tsx",
  "src/lib/adapter/context.tsx",
  "src/lib/adapter/local-adapter.tsx",
  "src/components/modals/ModalContext.tsx",
  "src/components/modals/ModalProvider.tsx",
  "src/components/modals/TransactionModalProvider.tsx",
  "src/components/providers/BalancePrivacyProvider.tsx",
  "src/components/shell/LocalAppShell.tsx",
  "src/components/views/DashboardView.tsx",
  "src/components/views/PaymentsView.tsx",
  "src/components/views/GoalsView.tsx",
  "src/components/views/BudgetsView.tsx",
  "src/components/views/InvestmentsView.tsx",
  "src/components/views/WalletsView.tsx",
  "src/components/views/WalletDetailView.tsx",
  "src/components/views/DebtsView.tsx",
  "src/components/views/DebtDetailView.tsx",
  "src/components/views/ReconciliationView.tsx",
  "src/components/views/DocumentsView.tsx",
  "src/components/views/NetWorthView.tsx",
  "src/components/views/ReportsView.tsx",
  "src/components/views/ProReportsView.tsx",
  "src/components/views/ActivityView.tsx",
  "src/components/views/TasksView.tsx",
  "src/components/views/SettingsView.tsx",
  "src/components/views/FeaturesView.tsx",
  "src/components/views/BillingView.tsx",
];

const FORBIDDEN_SERVER_IMPORTS = [
  "@/lib/db",
  "@/lib/actions",
  "@/lib/pro-actions",
  "@/lib/task-actions",
  "@/lib/feature-actions",
  "@/lib/data",
  "@/lib/pro-data",
  "@/lib/tasks",
  "@/lib/session",
  "@/lib/auth",
  "@/lib/auth-client",
  "@/lib/envelopes",
  "@/lib/plans",
  "@/lib/features",
  "@/generated/prisma",
  "next/cache",
  "next/headers",
  "@prisma/client",
];

function isForbidden(specifier: string): boolean {
  return FORBIDDEN_SERVER_IMPORTS.some(
    (forbidden) => specifier === forbidden || specifier.startsWith(`${forbidden}/`),
  );
}

describe("local transactions architecture", () => {
  it("does not import Prisma, server actions, session or server data", () => {
    for (const file of CLIENT_FILES) {
      const source = read(file);
      for (const specifier of importsOf(source)) {
        expect(isForbidden(specifier), `${file} imports ${specifier}`).toBe(false);
        if (LOCAL_MODULES.includes(file)) {
          expect(specifier.startsWith("next/"), `${file} imports ${specifier}`).toBe(false);
          expect(specifier.startsWith("@/components/"), `${file} imports ${specifier}`).toBe(false);
          expect(specifier.startsWith("@/app/"), `${file} imports ${specifier}`).toBe(false);
        }
      }
      expect(source, file).not.toContain('"use server"');
      expect(source, file).not.toContain("'use server'");
      expect(source, file).not.toContain("revalidatePath");
      expect(source, file).not.toContain("requireUser");
    }
  });

  it("keeps local modules and transaction UI free of fetch and server refresh", () => {
    for (const file of LOCAL_MODULES) {
      const source = read(file);
      expect(source, file).not.toContain("fetch(");
      expect(source, file).not.toContain("router.refresh");
      expect(source, file).not.toMatch(/\bprisma\./);
    }
    for (const file of [
      "src/components/transactions/TransactionsView.tsx",
      "src/components/forms/TransactionForm.tsx",
      "src/components/transactions/TransactionDetail.tsx",
      "src/components/transactions/TransactionRowActions.tsx",
      "src/components/modals/ModalContext.tsx",
      "src/components/modals/TransactionModalProvider.tsx",
      "src/components/providers/BalancePrivacyProvider.tsx",
      "src/components/shell/LocalAppShell.tsx",
    ]) {
      const source = read(file);
      expect(source, file).not.toContain("@/lib/actions");
      expect(source, file).not.toContain("router.refresh");
      expect(source, file).not.toContain("fetch(");
    }
  });

  it("only depends on pure shared helpers from the local DB layer", () => {
    const shared = [
      "src/lib/validations.ts",
      "src/lib/format.ts",
      "src/lib/finance.ts",
      "src/lib/jalali.ts",
      "src/lib/ledger.ts",
      "src/lib/constants.ts",
    ];
    for (const file of shared) {
      for (const specifier of importsOf(read(file))) {
        expect(
          isForbidden(specifier) || specifier.startsWith("next/") || specifier.startsWith("react"),
          `${file} imports ${specifier}`,
        ).toBe(false);
      }
    }
  });

  it("keeps the Web server actions and Prisma transactions intact while keeping local mobile routes isolated", () => {
    const actions = read("src/lib/actions.ts");
    expect(actions).toMatch(/export async function createTransaction\b/);
    expect(actions).toMatch(/export async function updateTransaction\b/);
    expect(actions).toMatch(/export async function deleteTransaction\b/);
    const data = read("src/lib/data.ts");
    expect(data).toMatch(/export async function getTransactions\b/);
    const webPage = read("src/app/(app)/transactions/page.tsx");
    expect(webPage).toContain("requireUser");
    expect(webPage).not.toContain("@/lib/local");
    const webAdapter = read("src/lib/adapter/web-adapter.tsx");
    expect(webAdapter).not.toContain("@/lib/local");
    expect(webAdapter).not.toContain("@capacitor");
    const mobilePage = read("mobile/src/app/(local)/transactions/page.tsx");
    expect(mobilePage).not.toContain("requireUser");
    expect(mobilePage).not.toContain("@/lib/data");
    expect(mobilePage).not.toContain("@/lib/session");
  });
});
