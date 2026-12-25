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
  "@/lib/data",
  "@/lib/session",
  "@/lib/auth",
  "@/lib/pro-data",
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

const ENTRIES = [
  "mobile/src/app/layout.tsx",
  "mobile/src/app/(local)/layout.tsx",
  "mobile/src/app/(local)/transactions/page.tsx",
  "src/lib/adapter/local-adapter.tsx",
  "src/lib/adapter/context.tsx",
  "src/components/shell/LocalAppShell.tsx",
  "src/components/modals/TransactionModalProvider.tsx",
  "src/components/modals/ModalContext.tsx",
  "src/components/providers/BalancePrivacyProvider.tsx",
  "src/lib/local/reference-client.ts",
  "src/lib/local/reference-store.ts",
  "src/lib/local/reference.ts",
  "src/lib/local/reference-events.ts",
  "src/lib/local/transaction-client.ts",
  "src/lib/local/transactions.ts",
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
  it("has no runtime import path from local routes to Prisma, server actions or server data", () => {
    const { visited, forbidden, unresolved } = collectGraph(ENTRIES);
    expect(forbidden).toEqual([]);
    expect(unresolved).toEqual([]);
    expect(visited.has("src/lib/local/transactions.ts")).toBe(true);
    expect(visited.has("src/lib/local/reference.ts")).toBe(true);
    expect(visited.has("src/components/shell/AppShell.tsx")).toBe(true);
    expect(visited.has("src/components/modals/TransactionModalProvider.tsx")).toBe(true);
    // The full server-backed modal host and server layout are not in this path.
    expect(visited.has("src/components/modals/ModalProvider.tsx")).toBe(false);
    expect(visited.has("src/app/(app)/layout.tsx")).toBe(false);
    expect(visited.has("src/lib/actions.ts")).toBe(false);
    expect(visited.has("src/lib/db.ts")).toBe(false);
    expect(visited.has("src/lib/data.ts")).toBe(false);
    for (const file of visited) {
      const source = read(file);
      expect(source, file).not.toContain('"use server"');
      expect(source, file).not.toContain("'use server'");
      expect(source, file).not.toContain("requireUser");
      expect(source, file).not.toContain("revalidatePath");
    }
  });

  it("keeps the Web transactions route intact and uses the mobile local layout for offline export", () => {
    expect(existsSync(path.join(root, "src/app/(app)/transactions/page.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "src/app/(local)"))).toBe(false);
    expect(existsSync(path.join(root, "mobile/src/app/(local)/layout.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "mobile/src/app/(local)/transactions/page.tsx"))).toBe(true);
    const page = read("mobile/src/app/(local)/transactions/page.tsx");
    expect(page).not.toContain("@/lib/data");
    expect(page).not.toContain("@/lib/session");
    expect(page).not.toContain("requireUser");
  });
});
