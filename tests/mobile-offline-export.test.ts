import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function walkFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      walkFiles(full, acc);
    } else {
      acc.push(full);
    }
  }
  return acc;
}

describe("Phase 4 mobile offline export", () => {
  it("configures static export with trailingSlash and unoptimized images, without server SW", () => {
    const config = readFileSync(path.join(root, "mobile/next.config.ts"), "utf8");
    expect(config).toContain('output: "export"');
    expect(config).toContain("trailingSlash: true");
    expect(config).toContain("unoptimized: true");

    expect(existsSync(path.join(root, "mobile/public/sw.js"))).toBe(false);
    expect(existsSync(path.join(root, "mobile/public/icons/icon-192.png"))).toBe(true);
    expect(existsSync(path.join(root, "mobile/public/icons/icon-512.png"))).toBe(true);
  });

  it("produces self-contained static HTML & local fonts without Web API or server dependencies", () => {
    const outDir = path.join(root, "mobile/out");
    if (!existsSync(outDir)) return;

    const expectedRoutes = [
      "index.html",
      "dashboard/index.html",
      "transactions/index.html",
      "payments/index.html",
      "goals/index.html",
      "budgets/index.html",
      "investments/index.html",
      "wallets/index.html",
      "wallets/detail/index.html",
      "debts/index.html",
      "debts/detail/index.html",
      "reconciliation/index.html",
      "documents/index.html",
      "net-worth/index.html",
      "reports/index.html",
      "reports/pro/index.html",
      "activity/index.html",
      "tasks/index.html",
      "settings/index.html",
      "settings/features/index.html",
      "billing/index.html",
      "account/index.html",
    ];
    for (const rel of expectedRoutes) {
      expect(existsSync(path.join(outDir, rel)), `missing ${rel}`).toBe(true);
    }

    const allFiles = walkFiles(outDir);
    const hasLocalFonts = allFiles.some((f) => f.endsWith(".woff2"));
    expect(hasLocalFonts).toBe(true);

    for (const file of allFiles) {
      if (!/\.(html|css|js)$/.test(file)) continue;
      const content = readFileSync(file, "utf8");
      expect(content, file).not.toContain("fonts.googleapis.com");
      expect(content, file).not.toContain("fonts.gstatic.com");
      expect(content, file).not.toContain("/api/backup");
      expect(content, file).not.toContain("/api/export");
      expect(content, file).not.toContain("/api/auth/");
      expect(content, file).not.toContain("navigator.serviceWorker");
    }
  });
});
