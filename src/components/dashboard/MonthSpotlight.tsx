"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Sparkles, TrendingDown, TrendingUp, X } from "lucide-react";

const STORAGE_KEY = "myfin:seen-month:v1";

/**
 * A different short message for each Jalali month so the new-month popup
 * feels fresh instead of repeating the same line every month.
 */
const MONTH_MESSAGES: Record<number, string> = {
  1: "بهار آمد و دفتر حسابت هم ورق خورد. بیا سال تازه را با یک بودجه روشن شروع کنیم.",
  2: "اردیبهشت آرام رسید؛ یک نگاه به حساب‌ها بینداز و ببین کدام هزینه‌ها را می‌شود لاغرتر کرد.",
  3: "خرداد، وقت جمع‌بندی بهار است. ببین در این سه ماه چقدر به هدف‌هایت نزدیک‌تر شدی.",
  4: "تیر داغ است؛ یک لیوان خنک بردار و نگاهی به درآمد و خرج ماه بینداز.",
  5: "مرداد، ماه سفر و مهمانی؛ از حالا معلوم کن چقدر می‌خواهی خرج کنی تا آخر ماه غافلگیر نشوی.",
  6: "شهریور، آخرین قدم تابستان؛ یک ماه تازه برای تنظیم دوباره بودجه و برگشت به ریتم.",
  7: "مهر، ماه شروع دوباره است؛ هدف‌های مالی پاییز را بنویس و از همین امروز شروع کن.",
  8: "آبان، وقت جمع‌کردن دستاوردهای بهار و تابستان است؛ ببین چه بخشی از درآمدت را نگه داشتی.",
  9: "آذر، شب‌های بلند و چای داغ؛ وقت خوبی است برای مرور سال و بستن هزینه‌های اضافه.",
  10: "دی، ماه برنامه‌ریزی برای سال نو؛ یک بودجه واقع‌بینانه بساز تا سال بعد راحت‌تر باشد.",
  11: "بهمن، ماه شمردن روزها؛ پیش از شروع اسفند ببین کدام هدف مالی هنوز جای کار دارد.",
  12: "اسفند، ماه جمع‌بندی سال؛ حالا وقتشه ببینی چقدر به هدف‌های امسالت رسیده‌ای.",
};

export function MonthSpotlight({
  month,
  monthLabel,
  monthKeyValue,
  weekday,
  dayLabel,
  yearLabel,
  prevMonthLabel,
  prevIncomeLabel,
  prevExpenseLabel,
}: {
  month: number;
  monthLabel: string;
  monthKeyValue: string;
  weekday: string;
  dayLabel: string;
  yearLabel: string;
  prevMonthLabel: string;
  prevIncomeLabel: string | null;
  prevExpenseLabel: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const seen = window.localStorage.getItem(STORAGE_KEY);
      if (seen !== monthKeyValue) setOpen(true);
    } catch {
      // Private mode or blocked storage: only show the compact chip.
    }
  }, [monthKeyValue]);

  function dismiss() {
    setOpen(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, monthKeyValue);
    } catch {
      // Ignore storage errors; the popup should still close.
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const message = MONTH_MESSAGES[month] ?? MONTH_MESSAGES[1];
  const hasPrev = prevIncomeLabel !== null && prevExpenseLabel !== null;

  return (
    <>
      <div className="month-chip" title="امروز چندم و چه ماهی است؟">
        <CalendarDays size={13} />
        <span>
          {weekday}، {dayLabel} {monthLabel}
        </span>
        <i aria-hidden="true" />
        <b>{yearLabel}</b>
      </div>

      {mounted && open ? (
        <div
          className="month-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) dismiss();
          }}
        >
          <div
            className="month-pop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="month-pop-title"
          >
            <div className="month-pop-deco" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <button
              type="button"
              className="month-pop-x"
              onClick={dismiss}
              aria-label="بستن"
            >
              <X />
            </button>

            <span className="month-pop-badge">
              <Sparkles size={14} />
              ماه جدید شروع شد
            </span>

            <h2 id="month-pop-title">سلام {monthLabel}!</h2>
            <p className="month-pop-line">{message}</p>
            <p className="month-pop-today">
              امروز {weekday}، {dayLabel} {monthLabel} {yearLabel} است؛ یک شروع تازه
              پیش روی توست.
            </p>

            {hasPrev ? (
              <div className="month-pop-prev">
                <small>خلاصه {prevMonthLabel}</small>
                <div>
                  <span>
                    <TrendingUp size={13} />
                    درآمد: <b>{prevIncomeLabel}</b>
                  </span>
                  <span>
                    <TrendingDown size={13} />
                    هزینه: <b>{prevExpenseLabel}</b>
                  </span>
                </div>
              </div>
            ) : (
              <div className="month-pop-prev empty">
                <small>{prevMonthLabel} هنوز تراکنشی نداشت؛ این ماه را روشن شروع کن.</small>
              </div>
            )}

            <div className="month-pop-actions">
              <button type="button" className="month-pop-btn" onClick={dismiss}>
                بزن بریم
              </button>
              <Link className="month-pop-link" href="/reports" onClick={dismiss}>
                دیدن گزارش‌ها
                <ArrowLeft size={14} />
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
