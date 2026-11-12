"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import type { MonthSeriesPoint } from "@/lib/finance";
import { fa } from "@/lib/format";
import { currencyLabel, type Currency } from "@/lib/currency";

const RANGES = [3, 6, 12] as const;
type RangeValue = (typeof RANGES)[number];

export function TrendChart({
  series,
  currency,
}: {
  series: MonthSeriesPoint[];
  currency: Currency;
}) {
  const [range, setRange] = useState<RangeValue>(6);
  const data = series.slice(-range);
  const hasData = data.some((point) => point.income > 0 || point.expense > 0);

  return (
    <article className="card dark trend-card">
      <div className="ch-h">
        <h3>روند مالی {fa(range)} ماه اخیر</h3>
        <div className="tabs">
          {RANGES.map((value) => (
            <button
              key={value}
              type="button"
              className={range === value ? "on" : undefined}
              onClick={() => setRange(value)}
            >
              {fa(value)} ماه
            </button>
          ))}
        </div>
      </div>

      <div className="cv">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="trend-income" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34D399" stopOpacity={0.45} />
                  <stop offset="100%" stopColor="#34D399" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="trend-expense" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F05270" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#F05270" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#22305a" strokeDasharray="4 6" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "#8fa0d4", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fill: "#8fa0d4", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={44}
                tickFormatter={(value: number) => fa(value / 1_000_000, 1)}
              />
              <Tooltip
                formatter={(value, name) => [
                  `${fa(Number(value))} ${currencyLabel(currency)}`,
                  name,
                ]}
                contentStyle={{
                  background: "#0f1938",
                  border: "1px solid #26335f",
                  borderRadius: 12,
                  color: "#fff",
                  fontSize: 12,
                  direction: "rtl",
                }}
                itemStyle={{ color: "#dbe4ff" }}
                cursor={{ stroke: "#3b82f6", strokeOpacity: 0.35 }}
              />
              <Legend
                wrapperStyle={{ fontSize: 12, color: "#b9c6f0", paddingTop: 6 }}
                iconType="circle"
                iconSize={8}
              />
              <Area
                type="monotone"
                dataKey="income"
                name="درآمد"
                stroke="#34D399"
                strokeWidth={2.4}
                fill="url(#trend-income)"
              />
              <Area
                type="monotone"
                dataKey="expense"
                name="هزینه"
                stroke="#F05270"
                strokeWidth={2.4}
                fill="url(#trend-expense)"
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="chart-empty">
            <BarChart3 />
            <b>هنوز داده‌ای برای نمودار نیست</b>
            <p>با ثبت اولین درآمد یا هزینه، روند مالی اینجا ساخته می‌شود.</p>
          </div>
        )}
      </div>
      <p style={{ fontSize: 11, color: "#8fa0d4", marginTop: 6 }}>
        مبالغ محور عمودی به میلیون {currencyLabel(currency)} است.
      </p>
    </article>
  );
}
