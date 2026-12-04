import type { PlanName } from "./plans";

/**
 * MiAD — Pro curated color themes ("سیستم تم‌های اختصاصی حرفه‌ای").
 * Five complete design systems, each with an independent Light and Dark
 * variant (10 combinations). No custom color picker is offered.
 */

export type ThemeMode = "light" | "dark";
export type ThemeName = "ocean" | "emerald" | "graphite" | "teal" | "ruby";

export interface ThemeTokens {
  primary: string;
  primaryDark: string;
  navy: string;
  background: string;
  surface: string;
  surface2: string;
  text: string;
  muted: string;
  ok: string;
  bad: string;
  warn: string;
  border: string;
}

export interface ThemeDefinition {
  id: ThemeName;
  name: string;
  /** Persian display name. */
  persianName: string;
  /** English display name. */
  englishName: string;
  modes: Record<ThemeMode, ThemeTokens>;
}

const OCEAN_LIGHT: ThemeTokens = {
  primary: "#2563eb",
  primaryDark: "#172554",
  navy: "#101a36",
  background: "#f4f6ff",
  surface: "#ffffff",
  surface2: "#eef1ff",
  text: "#17233d",
  muted: "#78839b",
  ok: "#10b981",
  bad: "#f05270",
  warn: "#f59e0b",
  border: "#e5e9f5",
};

const OCEAN_DARK: ThemeTokens = {
  primary: "#3b82f6",
  primaryDark: "#1e3a8a",
  navy: "#0b1226",
  background: "#0b1026",
  surface: "#101736",
  surface2: "#18224a",
  text: "#e8edf9",
  muted: "#93a0bd",
  ok: "#34d399",
  bad: "#fb7185",
  warn: "#fbbf24",
  border: "#1e2a52",
};

const EMERALD_LIGHT: ThemeTokens = {
  primary: "#059669",
  primaryDark: "#064e3b",
  navy: "#0b2b21",
  background: "#f2faf6",
  surface: "#ffffff",
  surface2: "#e6f6ef",
  text: "#10291f",
  muted: "#5b7a6b",
  ok: "#10b981",
  bad: "#f05270",
  warn: "#d97706",
  border: "#d9ece3",
};

const EMERALD_DARK: ThemeTokens = {
  primary: "#10b981",
  primaryDark: "#064e3b",
  navy: "#062019",
  background: "#061f18",
  surface: "#08241c",
  surface2: "#0b3125",
  text: "#e3f5ec",
  muted: "#8fb5a3",
  ok: "#34d399",
  bad: "#fb7185",
  warn: "#fbbf24",
  border: "#123528",
};

const GRAPHITE_LIGHT: ThemeTokens = {
  primary: "#475569",
  primaryDark: "#1e293b",
  navy: "#141a24",
  background: "#f6f7f9",
  surface: "#ffffff",
  surface2: "#eef1f5",
  text: "#1c2330",
  muted: "#667085",
  ok: "#10b981",
  bad: "#f05270",
  warn: "#d97706",
  border: "#e4e7ec",
};

const GRAPHITE_DARK: ThemeTokens = {
  primary: "#64748b",
  primaryDark: "#334155",
  navy: "#0f141b",
  background: "#11151b",
  surface: "#161b22",
  surface2: "#1d2430",
  text: "#e8ebf0",
  muted: "#98a2b3",
  ok: "#34d399",
  bad: "#fb7185",
  warn: "#fbbf24",
  border: "#232c38",
};

const TEAL_LIGHT: ThemeTokens = {
  primary: "#0d9488",
  primaryDark: "#115e59",
  navy: "#0a2624",
  background: "#f0faf9",
  surface: "#ffffff",
  surface2: "#dff5f3",
  text: "#0b2f2c",
  muted: "#4f7a75",
  ok: "#10b981",
  bad: "#f05270",
  warn: "#d97706",
  border: "#cfeeea",
};

const TEAL_DARK: ThemeTokens = {
  primary: "#14b8a6",
  primaryDark: "#115e59",
  navy: "#07211f",
  background: "#07211f",
  surface: "#0a2a28",
  surface2: "#0d3835",
  text: "#dcf2ef",
  muted: "#8fb8b2",
  ok: "#2dd4bf",
  bad: "#fb7185",
  warn: "#fbbf24",
  border: "#123430",
};

const RUBY_LIGHT: ThemeTokens = {
  primary: "#dc2626",
  primaryDark: "#7f1d1d",
  navy: "#2a0d12",
  background: "#fdf3f4",
  surface: "#ffffff",
  surface2: "#fbe9ec",
  text: "#3d1016",
  muted: "#8a5a63",
  ok: "#10b981",
  bad: "#b91c1c",
  warn: "#d97706",
  border: "#f3d7dd",
};

const RUBY_DARK: ThemeTokens = {
  primary: "#ef4444",
  primaryDark: "#7f1d1d",
  navy: "#1f0a0e",
  background: "#26090d",
  surface: "#311016",
  surface2: "#3d141b",
  text: "#fbe9ec",
  muted: "#c08b97",
  ok: "#34d399",
  bad: "#f87171",
  warn: "#fbbf24",
  border: "#471c26",
};

export const THEMES: ThemeDefinition[] = [
  {
    id: "ocean",
    name: "Ocean Blue",
    persianName: "آبی اقیانوس",
    englishName: "Ocean Blue",
    modes: { light: OCEAN_LIGHT, dark: OCEAN_DARK },
  },
  {
    id: "emerald",
    name: "Emerald",
    persianName: "سبز دریایی",
    englishName: "Emerald",
    modes: { light: EMERALD_LIGHT, dark: EMERALD_DARK },
  },
  {
    id: "graphite",
    name: "Graphite",
    persianName: "گرافیت",
    englishName: "Graphite",
    modes: { light: GRAPHITE_LIGHT, dark: GRAPHITE_DARK },
  },
  {
    id: "teal",
    name: "Teal",
    persianName: "فیروزه‌ای",
    englishName: "Teal",
    modes: { light: TEAL_LIGHT, dark: TEAL_DARK },
  },
  {
    id: "ruby",
    name: "Ruby",
    persianName: "عناب",
    englishName: "Ruby",
    modes: { light: RUBY_LIGHT, dark: RUBY_DARK },
  },
];

export const DEFAULT_THEME: ThemeName = "ocean";
export const DEFAULT_THEME_MODE: ThemeMode = "light";

export const PRO_THEMES: ThemeName[] = ["ocean", "emerald", "graphite", "teal", "ruby"];

export function isProTheme(theme: ThemeName): boolean {
  // Ocean Blue is the default theme available to everyone.
  return theme !== "ocean";
}

export function getTheme(theme: ThemeName): ThemeDefinition {
  const found = THEMES.find((row) => row.id === theme);
  return found ?? (THEMES[0] as ThemeDefinition);
}

export function getThemeTokens(theme: ThemeName, mode: ThemeMode): ThemeTokens {
  const definition = getTheme(theme);
  return definition.modes[mode] ?? definition.modes.light;
}

/** Effective theme for a user: Pro picks their curated theme, Free keeps Ocean. */
export function effectiveTheme(plan: PlanName, requested: ThemeName | null): ThemeName {
  if (plan === "PRO") return requested && isProTheme(requested) ? requested : DEFAULT_THEME;
  return DEFAULT_THEME;
}

export function effectiveThemeMode(_plan: PlanName, requested: ThemeMode | null): ThemeMode {
  // Light/Dark switching is available on every plan; only curated palettes are
  // Pro-exclusive. The stored mode is preserved if Pro access lapses.
  return requested ?? DEFAULT_THEME_MODE;
}
