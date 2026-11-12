"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { jalaliMonthDays, toGregorian, toJalali } from "@/lib/jalali";
import {
  fa,
  formatJalaliLong,
  jalaliMonthName,
  parseDateInput,
  todayInput,
} from "@/lib/format";

const WEEKDAYS = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

function isoFromParts(year: number, month: number, day: number): string {
  return toGregorian(year, month, day).toISOString().slice(0, 10);
}

function partsOf(iso: string | null) {
  const parsed = iso ? parseDateInput(iso) : null;
  const fallback = parseDateInput(todayInput()) ?? new Date();
  return toJalali(parsed ?? fallback);
}

/**
 * Jalali date picker. The UI and every label are Solar Hijri, while the value
 * passed to the server stays an ISO `yyyy-mm-dd` Gregorian date so existing
 * storage and validation keep working.
 */
export function JalaliDateInput({
  id,
  value,
  onChange,
  allowClear = false,
  placeholder = "انتخاب تاریخ",
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  allowClear?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const initial = partsOf(value || null);
  const [view, setView] = useState({ year: initial.year, month: initial.month });
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = value ? partsOf(value) : null;
  const today = partsOf(todayInput());

  useEffect(() => {
    if (!open) return;
    const current = partsOf(value || null);
    setView({ year: current.year, month: current.month });
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function shiftMonth(delta: number) {
    let month = view.month + delta;
    let year = view.year;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    if (month > 12) {
      month = 1;
      year += 1;
    }
    setView({ year, month });
  }

  function pick(day: number) {
    onChange(isoFromParts(view.year, view.month, day));
    setOpen(false);
  }

  function pickToday() {
    const iso = todayInput();
    const parts = partsOf(iso);
    setView({ year: parts.year, month: parts.month });
    onChange(iso);
    setOpen(false);
  }

  const offset = (toGregorian(view.year, view.month, 1).getUTCDay() + 1) % 7;
  const daysInMonth = jalaliMonthDays(view.year, view.month);
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const years = Array.from({ length: 11 }, (_, index) => view.year - 5 + index);

  return (
    <div className="datefield" ref={rootRef}>
      <button
        id={id}
        type="button"
        className="datebtn"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="انتخاب تاریخ شمسی"
      >
        <span className={value ? undefined : "muted"}>
          {value ? formatJalaliLong(value) : placeholder}
        </span>
        <CalendarDays />
      </button>

      {open ? (
        <div className="cal" role="dialog" aria-label="تقویم شمسی">
          <div className="cal-head">
            <button
              type="button"
              className="cal-nav"
              onClick={() => shiftMonth(-1)}
              aria-label="ماه قبل"
            >
              <ChevronRight />
            </button>

            <div className="cal-title">
              <select
                className="cal-sel"
                value={view.month}
                onChange={(event) =>
                  setView({ year: view.year, month: Number(event.target.value) })
                }
                aria-label="ماه"
              >
                {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
                  <option key={month} value={month}>
                    {jalaliMonthName(month)}
                  </option>
                ))}
              </select>
              <select
                className="cal-sel"
                value={view.year}
                onChange={(event) =>
                  setView({ year: Number(event.target.value), month: view.month })
                }
                aria-label="سال"
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {fa(year)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="cal-nav"
              onClick={() => shiftMonth(1)}
              aria-label="ماه بعد"
            >
              <ChevronLeft />
            </button>
          </div>

          <div className="cal-week">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className="cal-grid">
            {cells.map((day, index) =>
              day === null ? (
                <span key={`empty-${index}`} />
              ) : (
                <button
                  key={day}
                  type="button"
                  className={`cal-day${
                    selected &&
                    selected.year === view.year &&
                    selected.month === view.month &&
                    selected.day === day
                      ? " sel"
                      : ""
                  }${
                    today.year === view.year &&
                    today.month === view.month &&
                    today.day === day
                      ? " today"
                      : ""
                  }`}
                  onClick={() => pick(day)}
                  aria-label={`${fa(day)} ${jalaliMonthName(view.month)} ${fa(view.year)}`}
                  aria-pressed={
                    Boolean(selected) &&
                    selected?.year === view.year &&
                    selected?.month === view.month &&
                    selected?.day === day
                  }
                >
                  {fa(day)}
                </button>
              ),
            )}
          </div>

          <div className="cal-foot">
            <button type="button" className="cal-link" onClick={pickToday}>
              امروز
            </button>
            {allowClear && value ? (
              <button
                type="button"
                className="cal-link"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                پاک کردن
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
