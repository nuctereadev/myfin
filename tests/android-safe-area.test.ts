import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("Android status bar / top safe-area integration", () => {
  it("configures Capacitor SystemBars and EdgeToEdge ordering in a single inset pipeline", () => {
    const capConfig = read("capacitor.config.ts");
    expect(capConfig).toContain('insetsHandling: "css"');
    expect(capConfig).toContain('initialViewportFitValueHint: "cover"');

    const mainActivity = read("android/app/src/main/java/ir/myfin/app/MainActivity.java");
    const edgeIdx = mainActivity.indexOf("EdgeToEdge.enable(this)");
    const superIdx = mainActivity.indexOf("super.onCreate(savedInstanceState)");
    expect(edgeIdx).toBeGreaterThan(-1);
    expect(superIdx).toBeGreaterThan(-1);
    expect(edgeIdx).toBeLessThan(superIdx);
    expect(mainActivity).toContain("View.LAYOUT_DIRECTION_RTL");

    const mobileLayout = read("mobile/src/app/layout.tsx");
    expect(mobileLayout).toContain('viewportFit: "cover"');
  });

  it("applies non-standalone safe-area-inset-top to main content and drawer without doubling", () => {
    const css = read("src/app/globals.css");
    // Unconditional safe-area-inset-top on .main and mobile drawer .side (not gated solely behind display-mode: standalone)
    expect(css).not.toMatch(/@media\s*\(display-mode:\s*standalone\)\s*and\s*\(max-width:\s*900px\)\s*\{\s*\.main/);
    const mainAndSideMatches =
      css.match(/max\(env\(safe-area-inset-top,\s*0px\),\s*var\(--safe-area-inset-top,\s*0px\)\)/g) ?? [];
    // .side desktop/tablet, .main desktop/tablet, .side mobile drawer, .main mobile
    expect(mainAndSideMatches.length).toBe(4);
    const modalMatches =
      css.match(/max\(16px,\s*env\(safe-area-inset-top,\s*0px\),\s*var\(--safe-area-inset-top,\s*0px\)\)/g) ?? [];
    // .modal, .wmodal, .month-overlay
    expect(modalMatches.length).toBe(3);
  });

  it("syncs Android SystemBars icon contrast with MyFin light/dark theme only on native platform", () => {
    const themeApplier = read("src/components/providers/ThemeApplier.tsx");
    expect(themeApplier).toContain("Capacitor.isNativePlatform()");
    expect(themeApplier).toContain("SystemBars.setStyle");
    expect(themeApplier).toContain("SystemBarsStyle.Dark");
    expect(themeApplier).toContain("SystemBarsStyle.Light");

    const styles = read("android/app/src/main/res/values/styles.xml");
    const nightStyles = read("android/app/src/main/res/values-night/styles.xml");
    expect(styles).toContain("@color/windowBgLight");
    expect(nightStyles).toContain("@color/colorPrimary");
  });
});
