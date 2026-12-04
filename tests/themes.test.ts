import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, THEMES, effectiveTheme, effectiveThemeMode, getTheme, getThemeTokens } from "@/lib/themes";

describe("pro curated themes", () => {
  it("ships five complete themes with light and dark variants", () => {
    expect(THEMES).toHaveLength(5);
    for (const theme of THEMES) {
      expect(Object.keys(theme.modes)).toEqual(["light", "dark"]);
      for (const mode of ["light", "dark"] as const) {
        const tokens = getThemeTokens(theme.id, mode);
        expect(tokens.primary).toBeTruthy();
        expect(tokens.background).toBeTruthy();
        expect(tokens.surface).toBeTruthy();
        expect(tokens.text).toBeTruthy();
        expect(tokens.muted).toBeTruthy();
        expect(tokens.border).toBeTruthy();
      }
    }
  });

  it("keeps Ocean Blue as the default theme", () => {
    expect(DEFAULT_THEME).toBe("ocean");
    expect(getTheme("ocean").modes.light.primary).toBe("#2563eb");
  });

  it("maps effective themes per plan", () => {
    expect(effectiveTheme("FREE", "emerald")).toBe("ocean");
    expect(effectiveTheme("FREE", null)).toBe("ocean");
    expect(effectiveTheme("PRO", "emerald")).toBe("emerald");
    expect(effectiveTheme("PRO", "ruby")).toBe("ruby");
    expect(effectiveTheme("PRO", null)).toBe("ocean");
  });

  it("resolves effective modes per plan", () => {
    expect(effectiveThemeMode("FREE", "dark")).toBe("dark");
    expect(effectiveThemeMode("PRO", "dark")).toBe("dark");
    expect(effectiveThemeMode("PRO", null)).toBe("light");
    expect(effectiveThemeMode("FREE", null)).toBe("light");
  });
});
