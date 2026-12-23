"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, TrendingDown, TrendingUp } from "lucide-react";
import { setDashboardBalanceMode } from "@/lib/actions";
import { WalletArt } from "@/components/brand/Brand";
import { fa, faPercent } from "@/lib/format";
import { currencyLabel, displayAmount, type Currency } from "@/lib/currency";

function sparkPoints(values: number[]): string {
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 200;
      const y = 47 - ((value - min) / span) * 40;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function BalanceCard({
  label,
  balance,
  changePercent,
  sparkline,
  currency,
  initialHidden,
  mode,
}: {
  label: string;
  balance: number;
  changePercent: number | null;
  sparkline: number[] | null;
  currency: Currency;
  initialHidden: boolean;
  mode: "PRIMARY" | "TOTAL";
}) {
  const router = useRouter();
  const [hidden, setHidden] = useState(initialHidden);
  const [pending, startTransition] = useTransition();
  const points = sparkline ? sparkPoints(sparkline) : "";
  const isUp = (changePercent ?? 0) >= 0;

  function switchMode(next: "PRIMARY" | "TOTAL") {
    if (next === mode || pending) return;
    startTransition(async () => {
      const result = await setDashboardBalanceMode(next);
      if (result.ok) router.refresh();
    });
  }

  return (
    <article className="hero">
      <WalletArt className="wallet" />
      <div className="hero-in">
        <div className="lbl">
          {label}
          <button
            type="button"
            onClick={() => setHidden((value) => !value)}
            aria-label={hidden ? "نمایش موجودی" : "پنهان‌سازی موجودی"}
          >
            {hidden ? <EyeOff /> : <Eye />}
          </button>
        </div>
        <div className="bal">
          <b>{hidden ? "••••••" : fa(displayAmount(balance, currency))}</b>
          <small>{currencyLabel(currency)}</small>
        </div>
        {changePercent === null ? null : (
          <span className={`trend${isUp ? "" : " down"}`}>
            {isUp ? <TrendingUp /> : <TrendingDown />}
            {isUp ? "+" : ""}
            {faPercent(changePercent)}
            {" "}نسبت به ماه قبل
          </span>
        )}
        <div className="hero-mode" role="group" aria-label="مبنای موجودی داشبورد">
          <button
            type="button"
            className={mode === "PRIMARY" ? "on" : ""}
            disabled={pending}
            onClick={() => switchMode("PRIMARY")}
          >
            کیف پول اصلی
          </button>
          <button
            type="button"
            className={mode === "TOTAL" ? "on" : ""}
            disabled={pending}
            onClick={() => switchMode("TOTAL")}
          >
            جمع کل
          </button>
        </div>
      </div>
      {points ? (
        <svg
          className="hero-line"
          viewBox="0 0 200 50"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points={`${points} 200,50 0,50`}
            fill="rgba(52, 211, 153, 0.14)"
          />
          <polyline
            points={points}
            fill="none"
            stroke="#34D399"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
    </article>
  );
}
