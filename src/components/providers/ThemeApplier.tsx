"use client";

import { useEffect } from "react";
import type { ThemeMode, ThemeName } from "@/lib/themes";

/**
 * Applies the persisted Pro theme (and light/dark mode) to the document.
 * Runs before paint via an effect on mount and whenever preferences change.
 */
export function ThemeApplier({
  theme,
  mode,
}: {
  theme: ThemeName;
  mode: ThemeMode;
}) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.mode = mode;
  }, [theme, mode]);

  useEffect(() => {
    return () => {
      const root = document.documentElement;
      if (root.dataset.theme === "ocean" && root.dataset.mode === "light") {
        delete root.dataset.theme;
        delete root.dataset.mode;
      }
    };
  }, []);

  return null;
}
