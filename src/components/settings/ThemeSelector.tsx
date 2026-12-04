"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { updateThemePreference } from "@/lib/actions";
import { useToast } from "@/components/providers/ToastProvider";
import { THEMES, type ThemeMode, type ThemeName } from "@/lib/themes";

interface ThemeSelectorProps {
  initialThemeName: string;
  initialThemeMode: "light" | "dark";
  /** When false, curated themes beyond the default are locked (Free plan). */
  pro: boolean;
}

export function ThemeSelector({ initialThemeName, initialThemeMode, pro }: ThemeSelectorProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [themeName, setThemeName] = useState<ThemeName>(
    (THEMES.some((theme) => theme.id === initialThemeName) ? initialThemeName : "ocean") as ThemeName,
  );
  const [mode, setMode] = useState<ThemeMode>(
    initialThemeMode === "dark" ? "dark" : "light",
  );
  const [upgradeHint, setUpgradeHint] = useState(false);

  /**
   * Apply the chosen palette immediately so the whole page responds without a
   * manual reload. The server action remains the source of truth; on failure we
   * roll the document back to the previously saved values.
   */
  function applyToDocument(nextTheme: ThemeName, nextMode: ThemeMode) {
    const root = document.documentElement;
    root.dataset.theme = nextTheme;
    root.dataset.mode = nextMode;
  }

  function chooseTheme(next: ThemeName) {
    // Free users keep Ocean Blue; the other palettes are Pro-exclusive.
    if (!pro && next !== "ocean") {
      setUpgradeHint(true);
      return;
    }
    const previous = themeName;
    setUpgradeHint(false);
    setThemeName(next);
    applyToDocument(next, mode);
    startTransition(async () => {
      const result = await updateThemePreference({ themeName: next, themeMode: mode });
      if (result.ok) {
        toast("تم اعمال شد");
        router.refresh();
      } else {
        setThemeName(previous);
        applyToDocument(previous, mode);
        toast(result.error ?? "ذخیره تم انجام نشد", "error");
      }
    });
  }

  function chooseMode(next: ThemeMode) {
    const previous = mode;
    setMode(next);
    applyToDocument(themeName, next);
    startTransition(async () => {
      const result = await updateThemePreference({ themeName, themeMode: next });
      if (result.ok) {
        toast("حالت ظاهری اعمال شد");
        router.refresh();
      } else {
        setMode(previous);
        applyToDocument(themeName, previous);
        toast(result.error ?? "ذخیره حالت انجام نشد", "error");
      }
    });
  }

  return (
    <div className="theme-selector">
      <div className="theme-grid">
        {THEMES.map((theme) => {
          const locked = !pro && theme.id !== "ocean";
          const selected = themeName === theme.id && !locked;
          return (
            <button
              key={theme.id}
              type="button"
              className={`theme-card${selected ? " selected" : ""}${locked ? " locked" : ""}`}
              onClick={() => chooseTheme(theme.id)}
              disabled={pending}
              aria-pressed={selected}
            >
              <span className="theme-swatches">
                <i style={{ background: theme.modes[mode].primary }} />
                <i style={{ background: theme.modes[mode].surface }} />
                <i style={{ background: theme.modes[mode].surface2 }} />
                <i style={{ background: theme.modes[mode].border }} />
              </span>
              <b>
                {theme.persianName}
                {locked ? <Lock size={11} aria-label="ویژه نسخه حرفه‌ای" /> : null}
              </b>
              <small>{theme.englishName}</small>
              {selected ? <span className="theme-current">فعال</span> : null}
            </button>
          );
        })}
      </div>

      {!pro ? (
        <p className="theme-upgrade">
          {upgradeHint
            ? "این تم ویژه نسخه حرفه‌ای است. "
            : "تم‌های بیشتر ویژه نسخه حرفه‌ای هستند. "}
          <Link href="/billing">ارتقا به حرفه‌ای</Link>
        </p>
      ) : null}

      <div className="theme-mode-row">
        <span>حالت</span>
        <span className="theme-mode-toggle">
          {(["light", "dark"] as ThemeMode[]).map((option) => (
            <button
              key={option}
              type="button"
              className={mode === option ? "on" : ""}
              onClick={() => chooseMode(option)}
              disabled={pending}
            >
              {option === "light" ? "روشن" : "تاریک"}
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}
