import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(relative: string): string {
  return readFileSync(path.join(root, relative), "utf8");
}

function runtimeImports(source: string): string[] {
  const cleaned = source
    .replace(/^\s*import\s+type\b[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*export\s+type\b[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*export\s+type\s+\{[\s\S]*?\}\s*from\s+["'][^"']+["'];?\s*$/gm, "");
  const result: string[] = [];
  const pattern = /(?:from|import)\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(cleaned)) !== null) {
    if (match[1]) result.push(match[1]);
  }
  return result;
}

function resolveLocal(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = path.join(root, "src", specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(path.join(root, fromFile)), specifier);
  } else {
    return null;
  }
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return path.relative(root, candidate).split(path.sep).join("/");
    }
  }
  return null;
}

const FORBIDDEN = [
  "@/lib/db",
  "@/lib/actions",
  "@/lib/pro-actions",
  "@/lib/task-actions",
  "@/lib/feature-actions",
  "@/lib/data",
  "@/lib/session",
  "@/lib/auth",
  "@/lib/auth-client",
  "@/lib/pro-data",
  "@/lib/tasks",
  "@/lib/categories",
  "@/lib/features",
  "@/lib/plans",
  "@/lib/envelopes",
  "@/generated/prisma",
  "@prisma/client",
  "next/cache",
  "next/headers",
  "server-only",
];

function forbiddenSpecifier(specifier: string): boolean {
  return FORBIDDEN.some(
    (entry) => specifier === entry || specifier.startsWith(`${entry}/`),
  );
}

const MOBILE_PAGES = [
  "mobile/src/app/layout.tsx",
  "mobile/src/app/page.tsx",
  "mobile/src/app/(local)/layout.tsx",
  "mobile/src/app/(local)/dashboard/page.tsx",
  "mobile/src/app/(local)/transactions/page.tsx",
  "mobile/src/app/(local)/payments/page.tsx",
  "mobile/src/app/(local)/goals/page.tsx",
  "mobile/src/app/(local)/budgets/page.tsx",
  "mobile/src/app/(local)/investments/page.tsx",
  "mobile/src/app/(local)/wallets/page.tsx",
  "mobile/src/app/(local)/wallets/detail/page.tsx",
  "mobile/src/app/(local)/debts/page.tsx",
  "mobile/src/app/(local)/debts/detail/page.tsx",
  "mobile/src/app/(local)/reconciliation/page.tsx",
  "mobile/src/app/(local)/documents/page.tsx",
  "mobile/src/app/(local)/net-worth/page.tsx",
  "mobile/src/app/(local)/reports/page.tsx",
  "mobile/src/app/(local)/reports/pro/page.tsx",
  "mobile/src/app/(local)/activity/page.tsx",
  "mobile/src/app/(local)/tasks/page.tsx",
  "mobile/src/app/(local)/settings/page.tsx",
  "mobile/src/app/(local)/settings/features/page.tsx",
  "mobile/src/app/(local)/billing/page.tsx",
  "mobile/src/app/(local)/account/page.tsx",
];

const ENTRIES = [
  ...MOBILE_PAGES,
  "src/lib/adapter/local-adapter.tsx",
  "src/lib/adapter/context.tsx",
  "src/components/shell/LocalAppShell.tsx",
  "src/components/modals/ModalProvider.tsx",
  "src/components/modals/ModalContext.tsx",
  "src/components/providers/BalancePrivacyProvider.tsx",
  "src/lib/local/index.ts",
  "src/lib/local/client-store.ts",
  "src/lib/local/store.ts",
];

function collectGraph(entries: string[]) {
  const visited = new Set<string>();
  const forbidden: string[] = [];
  const unresolved: string[] = [];
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    for (const specifier of runtimeImports(read(file))) {
      if (forbiddenSpecifier(specifier)) {
        forbidden.push(`${file} -> ${specifier}`);
        continue;
      }
      if (!specifier.startsWith("@/") && !specifier.startsWith(".")) continue;
      const target = resolveLocal(file, specifier);
      if (!target) {
        unresolved.push(`${file} -> ${specifier}`);
        continue;
      }
      if (!visited.has(target)) queue.push(target);
    }
  }
  return { visited, forbidden, unresolved };
}

describe("local reference architecture", () => {
  it("has no runtime import path from any local mobile route to Prisma, server actions or server data", () => {
    const { visited, forbidden, unresolved } = collectGraph(ENTRIES);
    expect(forbidden).toEqual([]);
    expect(unresolved).toEqual([]);
    expect(visited.has("src/lib/local/transactions.ts")).toBe(true);
    expect(visited.has("src/lib/local/store.ts")).toBe(true);
    expect(visited.has("src/components/shell/AppShell.tsx")).toBe(true);
    expect(visited.has("src/components/modals/ModalProvider.tsx")).toBe(true);
    expect(visited.has("src/app/(app)/layout.tsx")).toBe(false);
    expect(visited.has("src/lib/actions.ts")).toBe(false);
    expect(visited.has("src/lib/pro-actions.ts")).toBe(false);
    expect(visited.has("src/lib/db.ts")).toBe(false);
    expect(visited.has("src/lib/data.ts")).toBe(false);
    expect(visited.has("src/lib/pro-data.ts")).toBe(false);
    for (const file of visited) {
      const source = read(file);
      expect(source, file).not.toContain('"use server"');
      expect(source, file).not.toContain("'use server'");
      expect(source, file).not.toContain("requireUser");
      expect(source, file).not.toContain("revalidatePath");
    }
  });

  it("keeps all Web (app) SSR routes intact and mobile local routes isolated for static export", () => {
    const webPages = [
      "src/app/(app)/dashboard/page.tsx",
      "src/app/(app)/transactions/page.tsx",
      "src/app/(app)/payments/page.tsx",
      "src/app/(app)/goals/page.tsx",
      "src/app/(app)/budgets/page.tsx",
      "src/app/(app)/investments/page.tsx",
      "src/app/(app)/wallets/page.tsx",
      "src/app/(app)/wallets/[id]/page.tsx",
      "src/app/(app)/debts/page.tsx",
      "src/app/(app)/debts/[id]/page.tsx",
      "src/app/(app)/reconciliation/page.tsx",
      "src/app/(app)/documents/page.tsx",
      "src/app/(app)/net-worth/page.tsx",
      "src/app/(app)/reports/page.tsx",
      "src/app/(app)/reports/pro/page.tsx",
      "src/app/(app)/activity/page.tsx",
      "src/app/(app)/tasks/page.tsx",
      "src/app/(app)/settings/page.tsx",
      "src/app/(app)/settings/features/page.tsx",
      "src/app/(app)/billing/page.tsx",
    ];
    for (const pagePath of webPages) {
      expect(existsSync(path.join(root, pagePath)), pagePath).toBe(true);
      const src = read(pagePath);
      expect(src, pagePath).toContain("requireUser");
      expect(src, pagePath).not.toContain("@/lib/local");
    }
    expect(existsSync(path.join(root, "src/app/(local)"))).toBe(false);
    for (const mobilePage of MOBILE_PAGES) {
      expect(existsSync(path.join(root, mobilePage)), mobilePage).toBe(true);
      const src = read(mobilePage);
      expect(src, mobilePage).not.toContain("@/lib/data");
      expect(src, mobilePage).not.toContain("@/lib/session");
      expect(src, mobilePage).not.toContain("requireUser");
    }
  });
});
